import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, WORKSPACE_SCOPES, type WorkspaceScope } from "../packages/contracts/src/workspace-connection.js";
import type { GoogleFetch } from "../packages/providers/src/google-http.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { UserSecretAuthority, type UserSecretNamespace } from "../workers/gateway/src/durable/user-secret.js";
import gateway from "../workers/gateway/src/index.js";

const origin = "https://gateway.fixture.invalid";
const callback = origin + "/api/student/workspace/oauth/callback";
const clientSecret = "synthetic-client-secret-value";
const tokenA = "a".repeat(32) + "_" + "b".repeat(64), tokenB = "c".repeat(32) + "_" + "d".repeat(64);
const ownerOf = (token: string) => "app:" + token.slice(0, 32);
const session = (owner: string) => ({ tenantId: owner, userId: owner, enabledCapabilities: ["read-source"],
  revokedAt: null, expiresAt: "2099-11-01T00:00:00Z" });

// The owner's real secret authority on SQLite, reached through a fake
// USER_SECRET namespace, and a fake Google token/revoke endpoint.
async function setup(opts: { configured?: boolean; granted?: (requested: string) => string } = {}) {
  const configured = opts.configured ?? true;
  const google: { url: string; form: Record<string, string> }[] = [];
  const fetch: GoogleFetch = async (url, init) => {
    const form = Object.fromEntries(new URLSearchParams(String(init.body)));
    google.push({ url, form });
    if (url.endsWith("/revoke")) return new Response(null, { status: 200 });
    return Response.json({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 3600,
      scope: (opts.granted ?? (all => all))(WORKSPACE_SCOPES.map(s => WORKSPACE_SCOPE_URIS[s]).join(" ")) });
  };
  const secretEnv = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 3).toString("base64"),
    ...(configured ? { GOOGLE_OAUTH_CLIENT_ID: "synthetic-client.apps.googleusercontent.com", GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } : {}) };
  const dbs: { close(): void }[] = [];
  const stores = new Map<string, UserSecretAuthority>();
  const USER_SECRET: UserSecretNamespace = {
    idFromName: name => ({ toString: () => name }),
    get(id) {
      const name = id.toString();
      if (!stores.has(name)) {
        const db = nodeSqlitePort(); dbs.push(db);
        stores.set(name, new UserSecretAuthority(db.sql, secretEnv, async tenant => await authorityName("secret", tenant) === name,
          undefined, undefined, fetch));
      }
      return stores.get(name)!;
    },
  };
  const byDigest = new Map([[await sessionDigest(tokenA), session(ownerOf(tokenA))], [await sessionDigest(tokenB), session(ownerOf(tokenB))]]);
  const env = { APP_SESSIONS: { async readSession(digest: string) { return byDigest.get(digest) ?? null; } }, USER_SECRET,
    ...(configured ? { GOOGLE_OAUTH_CLIENT_ID: secretEnv.GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } : {}) };
  const call = (path: string, token = tokenA, init: RequestInit = {}) => gateway.fetch(new Request(origin + path,
    { ...init, headers: { cookie: "__Host-lms-session=" + token, ...(init.headers as Record<string, string> ?? {}) } }), env as never);
  const connect = async (token = tokenA) => new URL((await call("/api/student/workspace/connect", token)).headers.get("location")!);
  const statuses = async (token = tokenA) => Object.fromEntries(((await (await call("/api/student/workspace-proof", token)).json())
    .operations as { operation: string; status: string; reason: string }[]).map(o => [o.operation, `${o.status}/${o.reason}`]));
  return { google, call, connect, statuses, close: () => dbs.forEach(db => db.close()) };
}
const location = (response: Response) => response.headers.get("location");

test("without a Google OAuth client every route answers unavailable, and disconnect still works locally", async () => {
  const s = await setup({ configured: false });
  try {
    assert.equal(location(await s.call("/api/student/workspace/connect")), origin + "/#workspace-unavailable");
    assert.equal(location(await s.call("/api/student/workspace/oauth/callback?state=x&code=y")), origin + "/#workspace-unavailable");
    assert.deepEqual(new Set(Object.values(await s.statuses())), new Set(["unavailable/oauth_app_not_configured"]));
    const off = await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST", headers: { origin } });
    assert.deepEqual(await off.json(), { status: "absent" });
    assert.equal(s.google.length, 0);
  } finally { s.close(); }
});

test("connect redirects to Google with PKCE; the callback exchanges once and the status stays honest", async () => {
  const s = await setup();
  try {
    const google = await s.connect();
    assert.equal(google.origin + google.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(google.searchParams.get("redirect_uri"), callback);
    assert.equal(google.searchParams.get("code_challenge_method"), "S256");
    assert.equal(google.searchParams.get("access_type"), "offline");
    assert.equal(google.toString().includes(clientSecret), false);
    const state = google.searchParams.get("state")!;
    const done = await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=synthetic-code`, tokenA,
      { headers: { "sec-fetch-site": "cross-site" } });
    assert.equal(done.status, 303);
    assert.equal(location(done), origin + "/#workspace-connected");
    assert.equal(done.headers.get("referrer-policy"), "no-referrer");
    const [exchange] = s.google;
    assert.equal(exchange!.form.redirect_uri, callback);
    assert.equal(exchange!.form.client_secret, clientSecret);
    assert.equal(createHash("sha256").update(exchange!.form.code_verifier!).digest("base64url"), google.searchParams.get("code_challenge"));
    // Connected is not verified: nothing has run yet.
    assert.deepEqual(new Set(Object.values(await s.statuses())), new Set(["missing/no_receipt"]));
    const replay = await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=synthetic-code`);
    assert.equal(location(replay), origin + "/#workspace-refused");
    assert.equal(s.google.length, 1);
  } finally { s.close(); }
});

test("a forged state, a denied consent and another owner's state never reach Google", async () => {
  const s = await setup();
  try {
    const state = (await s.connect(tokenA)).searchParams.get("state")!;
    assert.equal(location(await s.call(`/api/student/workspace/oauth/callback?state=${"0".repeat(32)}.${"1".repeat(32)}&code=c`)), origin + "/#workspace-refused");
    assert.equal(location(await s.call("/api/student/workspace/oauth/callback?state=not-a-state&code=c")), origin + "/#workspace-refused");
    assert.equal(location(await s.call(`/api/student/workspace/oauth/callback?state=${state}&error=access_denied`)), origin + "/#workspace-denied");
    const crossTenant = await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`, tokenB);
    assert.equal(location(crossTenant), origin + "/#workspace-refused");
    assert.equal(s.google.length, 0);
    assert.equal((await s.statuses(tokenB)).driveUpload, "missing/not_connected");
    assert.equal(location(await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`)), origin + "/#workspace-connected");
    assert.equal((await s.statuses(tokenB)).driveUpload, "missing/not_connected");
  } finally { s.close(); }
});

test("a partial grant records only what Google granted; an unrequested scope refuses the grant", async () => {
  const partial = await setup({ granted: () => WORKSPACE_SCOPE_URIS.drive });
  try {
    const state = (await partial.connect()).searchParams.get("state")!;
    assert.equal(location(await partial.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`)), origin + "/#workspace-connected");
    assert.deepEqual(await partial.statuses(), { driveUpload: "missing/no_receipt", gmailRead: "missing/scope_not_granted",
      professorDraft: "missing/scope_not_granted", calendarCreate: "missing/scope_not_granted" });
  } finally { partial.close(); }
  const wider = await setup({ granted: all => all + " openid" });
  try {
    const state = (await wider.connect()).searchParams.get("state")!;
    assert.equal(location(await wider.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`)), origin + "/#workspace-refused");
    assert.equal((await wider.statuses()).driveUpload, "missing/not_connected");
  } finally { wider.close(); }
});

test("disconnect revokes at Google and every operation reads revoked; methods, origin and session are enforced", async () => {
  const s = await setup();
  try {
    const state = (await s.connect()).searchParams.get("state")!;
    await s.call(`/api/student/workspace/oauth/callback?state=${state}&code=c`);
    assert.equal((await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST" })).status, 403);
    assert.equal((await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST", headers: { origin: "https://evil.test" } })).status, 403);
    assert.equal((await s.call("/api/student/workspace/disconnect", "", { method: "POST", headers: { origin, cookie: "" } })).status, 401);
    const off = await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST", headers: { origin } });
    assert.deepEqual(await off.json(), { status: "revoked" });
    assert.deepEqual(s.google.at(-1), { url: "https://oauth2.googleapis.com/revoke", form: { token: "synthetic-access" } });
    assert.deepEqual(new Set(Object.values(await s.statuses())), new Set(["revoked/revoked"]));
    assert.equal((await s.call("/api/student/workspace/connect", tokenA, { method: "POST" })).status, 405);
    assert.equal((await s.call("/api/student/workspace/oauth/callback", tokenA, { method: "POST" })).status, 405);
    assert.equal((await s.call("/api/student/workspace/disconnect")).status, 405);
    assert.equal(location(await s.call("/api/student/workspace/connect", "", { headers: { cookie: "" } })), origin + "/#workspace-sign_in_required");
    assert.equal(location(await s.call("/api/student/workspace/connect", tokenA, { headers: { "sec-fetch-site": "cross-site" } })), origin + "/#workspace-forbidden");
    assert.equal((await s.call("/api/student/workspace/elsewhere")).status, 404);
  } finally { s.close(); }
});
