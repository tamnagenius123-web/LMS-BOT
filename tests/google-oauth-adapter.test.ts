import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, type WorkspaceScope } from "../packages/contracts/src/workspace-connection.js";
import { GoogleApiError, type GoogleFetch } from "../packages/providers/src/google-http.js";
import { GOOGLE_REVOKE_URL, GOOGLE_TOKEN_URL, GoogleOAuthHttp, googleAuthorizationUrl } from "../packages/providers/src/google-oauth.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";

const config = { clientId: "synthetic-client.apps.googleusercontent.com", clientSecret: "synthetic-client-secret",
  redirectUri: "https://gateway.fixture.invalid/api/student/workspace/oauth/callback" };
const uris = (scopes: WorkspaceScope[]) => scopes.map(s => WORKSPACE_SCOPE_URIS[s]).join(" ");

// A fake Google token endpoint: records every request, answers from a queue.
function fakeGoogle() {
  const requests: { url: string; form: URLSearchParams }[] = [];
  const answers: (() => Response | Promise<Response>)[] = [];
  const fetch: GoogleFetch = async (url, init) => {
    requests.push({ url, form: new URLSearchParams(String(init.body)) });
    const next = answers.shift();
    if (!next) throw new Error("unexpected Google call");
    return next();
  };
  const answer = (body: unknown, status = 200) => answers.push(() => Response.json(body, { status }));
  return { fetch, requests, answers, answer };
}

function setup() {
  const db = nodeSqlitePort(), google = fakeGoogle();
  const credentials = new ProviderCredentialVault(db.sql, masterKeyFromBase64(Buffer.alloc(32, 5).toString("base64"), "test-v1"));
  let clock = 1_700_000_000_000;
  const oauth = new GoogleOAuthHttp(config, google.fetch);
  const service = (owner = "app:owner") => new WorkspaceConnectionService(owner, owner, db.sql, { credentials, oauth, now: () => clock });
  return { db, google, service, tick: (ms: number) => { clock += ms; } };
}

test("the authorization URL asks for offline, incremental, granular consent with a PKCE S256 challenge", () => {
  const s = setup();
  try {
    const begun = s.service().beginConnect(["drive", "gmail-read", "gmail-drafts", "calendar"]);
    const url = new URL(googleAuthorizationUrl(config, { state: begun.consent.state, scopeUris: begun.scopeUris, codeChallenge: begun.codeChallenge }));
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    const p = Object.fromEntries(url.searchParams);
    assert.deepEqual(p, { client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
      scope: "openid " + uris(["drive", "gmail-read", "gmail-drafts", "calendar"]), state: begun.consent.state,
      code_challenge: begun.codeChallenge, code_challenge_method: "S256",
      access_type: "offline", include_granted_scopes: "true", prompt: "consent" });
    assert.equal(url.toString().includes(config.clientSecret), false);
    assert.match(begun.codeChallenge, /^[A-Za-z0-9_-]{43}$/);
  } finally { s.db.close(); }
});

test("the code exchange sends the consent's PKCE verifier, and the verifier matches the challenge", async () => {
  const s = setup();
  try {
    const { consent, codeChallenge } = s.service().beginConnect(["drive", "calendar"]);
    s.google.answer({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 3599,
      scope: uris(["drive", "calendar"]), token_type: "Bearer" });
    const record = await s.service().completeConnect(consent.consentId, consent.state, "synthetic-code");
    assert.deepEqual(record.grantedScopes, ["drive", "calendar"]);
    const [exchange] = s.google.requests;
    assert.equal(exchange!.url, GOOGLE_TOKEN_URL);
    const form = Object.fromEntries(exchange!.form);
    assert.equal(form.grant_type, "authorization_code");
    assert.equal(form.code, "synthetic-code");
    assert.equal(form.redirect_uri, config.redirectUri);
    assert.equal(form.client_id, config.clientId);
    assert.equal(createHash("sha256").update(form.code_verifier!).digest("base64url"), codeChallenge);
    assert.equal((await s.service().leaseAccessToken("drive")).accessToken, "synthetic-access");
  } finally { s.db.close(); }
});

test("a mismatched state or a replayed consent never reaches Google", async () => {
  const s = setup();
  try {
    const { consent } = s.service().beginConnect(["drive"]);
    await assert.rejects(s.service().completeConnect(consent.consentId, "forged-state", "synthetic-code"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "consent_state_mismatch");
    assert.equal(s.google.requests.length, 0);
    s.google.answer({ access_token: "synthetic-access", expires_in: 3600, scope: uris(["drive"]) });
    await s.service().completeConnect(consent.consentId, consent.state, "synthetic-code");
    await assert.rejects(s.service().completeConnect(consent.consentId, consent.state, "synthetic-code"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "consent_not_found");
    assert.equal(s.google.requests.length, 1);
    const other = s.service("app:other");
    await assert.rejects(other.completeConnect(s.service().beginConnect(["drive"]).consent.consentId, consent.state, "x"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "consent_not_found");
    assert.equal(s.google.requests.length, 1);
  } finally { s.db.close(); }
});

test("a granted subset is recorded as granted; an unrequested scope refuses the whole grant", async () => {
  const s = setup();
  try {
    const first = s.service().beginConnect(["drive", "gmail-read"]);
    s.google.answer({ access_token: "synthetic-access", expires_in: 3600, scope: uris(["drive"]) });
    await s.service().completeConnect(first.consent.consentId, first.consent.state, "c1");
    await assert.rejects(s.service().leaseAccessToken("gmail-read"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_not_granted");
    const wider = s.service("app:wider").beginConnect(["drive"]);
    s.google.answer({ access_token: "synthetic-wider", expires_in: 3600, scope: uris(["drive", "calendar"]) });
    await assert.rejects(s.service("app:wider").completeConnect(wider.consent.consentId, wider.consent.state, "c2"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_grant_mismatch");
    assert.equal(s.service("app:wider").readback().connection, null);
  } finally { s.db.close(); }
});

test("refresh and revoke use the token and revoke endpoints; errors carry no secret", async () => {
  const s = setup();
  try {
    const { consent } = s.service().beginConnect(["drive"]);
    s.google.answer({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 60, scope: uris(["drive"]) });
    await s.service().completeConnect(consent.consentId, consent.state, "c");
    s.tick(61_000);
    s.google.answer({ access_token: "synthetic-refreshed", expires_in: 3600 });
    assert.equal((await s.service().leaseAccessToken("drive")).accessToken, "synthetic-refreshed");
    const refresh = Object.fromEntries(s.google.requests[1]!.form);
    assert.deepEqual(Object.keys(refresh).sort(), ["client_id", "client_secret", "grant_type", "refresh_token"]);
    assert.equal(refresh.refresh_token, "synthetic-refresh");
    s.google.answer({}, 200);
    assert.deepEqual(await s.service().revoke(), { status: "revoked" });
    assert.equal(s.google.requests[2]!.url, GOOGLE_REVOKE_URL);
    assert.equal(s.google.requests[2]!.form.get("token"), "synthetic-refreshed");
    const failing = new GoogleOAuthHttp(config, async () => Response.json({ error: "invalid_grant",
      error_description: "token synthetic-refresh is bad" }, { status: 400 }));
    const error = await failing.refresh("synthetic-refresh").catch((e: unknown) => e);
    assert.ok(error instanceof GoogleApiError);
    assert.equal(error.code, "invalid_grant");
    for (const secret of ["synthetic-refresh", config.clientSecret]) assert.equal(error.message.includes(secret), false);
    const malformed = new GoogleOAuthHttp(config, async () => Response.json({ access_token: "x", expires_in: 3600 }));
    await assert.rejects(malformed.exchangeCode("c", "v"), (e: unknown) => e instanceof GoogleApiError && e.code === "malformed_token_response");
  } finally { s.db.close(); }
});

test("a refresh answered by Google after a local revoke cannot restore the grant", async () => {
  const s = setup();
  try {
    const { consent } = s.service().beginConnect(["drive"]);
    s.google.answer({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 60, scope: uris(["drive"]) });
    await s.service().completeConnect(consent.consentId, consent.state, "c");
    s.tick(61_000);
    let release!: () => void;
    s.google.answers.push(() => new Promise(resolve => { release = () => resolve(Response.json({ access_token: "synthetic-late", expires_in: 3600 })); }));
    const leasing = s.service().leaseAccessToken("drive");
    await new Promise(resolve => setImmediate(resolve));
    s.google.answer({});
    await s.service().revoke();
    release();
    await assert.rejects(leasing, (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "connection_not_active");
    assert.equal(s.service().readback().connection?.status, "disabled");
  } finally { s.db.close(); }
});

// U133: the connection learns which Google account it is from the ID token of the code exchange (the openid scope).
// The token comes straight from Google's token endpoint over TLS, so iss and aud are checked and no signature is.
const idToken = (claims: Record<string, unknown>) => [{ alg: "RS256", typ: "JWT" }, claims]
  .map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".synthetic-signature";
const exchangeWith = async (body: Record<string, unknown>) => {
  const s = setup();
  try {
    s.google.answer({ access_token: "synthetic-access", expires_in: 3600, ...body });
    return await new GoogleOAuthHttp(config, s.google.fetch).exchangeCode("synthetic-code", "v".repeat(43));
  } finally { s.db.close(); }
};

test("red: the code exchange reads the Google account's subject from the ID token and keeps no token", async () => {
  const grant = await exchangeWith({ scope: "openid " + uris(["drive"]),
    id_token: idToken({ iss: "https://accounts.google.com", aud: config.clientId, sub: "test-google-subject-1", email: "x@example.edu" }) });
  assert.equal(grant.subject, "test-google-subject-1");
  assert.deepEqual(grant.grantedScopeUris, ["openid", WORKSPACE_SCOPE_URIS.drive]);
  assert.doesNotMatch(JSON.stringify(grant), /eyJ|example\.edu|synthetic-signature/, "neither the ID token nor the email is kept");
  assert.equal((await exchangeWith({ scope: uris(["drive"]) })).subject, undefined, "no ID token: no subject");
});

test("red: an ID token for another client or issuer, or without a subject, is refused", async () => {
  for (const claims of [{ iss: "https://accounts.google.com", aud: "other-client", sub: "s" },
    { iss: "https://evil.example", aud: config.clientId, sub: "s" },
    { iss: "accounts.google.com", aud: config.clientId, sub: "" }]) {
    await assert.rejects(exchangeWith({ scope: "openid " + uris(["drive"]), id_token: idToken(claims) }),
      (e: unknown) => e instanceof GoogleApiError && e.status === 502 && e.code === "malformed_id_token", JSON.stringify(claims));
  }
  await assert.rejects(exchangeWith({ scope: uris(["drive"]), id_token: "not-a-jwt" }), (e: unknown) => e instanceof GoogleApiError);
});
