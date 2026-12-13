import assert from "node:assert/strict";
import test from "node:test";
import {
  CONNECTION_CAPABILITIES, connectionKindOf, resolveRoute,
  type ProviderConnection,
} from "../packages/contracts/src/provider-connection.js";
import {
  WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type GoogleTokenGrant,
} from "../packages/contracts/src/workspace-connection.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import {
  ProviderCredentialVault, isProviderCredentialPayload,
} from "../packages/vault/src/provider-credentials.js";
import {
  WorkspaceConnectionRefusal, WorkspaceConnectionService,
} from "../packages/providers/src/workspace-connection.js";

// GW01 — Google Workspace connection. Synthetic fixtures only: the fake
// OAuth port below is the only Google surface, its tokens are synthetic
// strings, and no real Google app, sign-in, or token exists in this file.

const KEY = Buffer.alloc(32, 9).toString("base64");
const TENANT = "tenant-a";
const USER = "user-a";
const ACCESS_1 = "synthetic-google-access-0001";
const REFRESH_1 = "synthetic-google-refresh-0002";
const ACCESS_2 = "synthetic-google-access-0003";

class FakeOAuth implements GoogleOAuthPort {
  readonly exchanged: string[] = [];
  readonly refreshed: string[] = [];
  readonly revoked: string[] = [];
  grant: GoogleTokenGrant = {
    accessToken: ACCESS_1, refreshToken: REFRESH_1, expiresInSec: 3600,
    grantedScopeUris: [WORKSPACE_SCOPE_URIS.drive],
  };
  refreshGrant: Omit<GoogleTokenGrant, "grantedScopeUris"> = {
    accessToken: ACCESS_2, expiresInSec: 3600,
  };
  failRefresh = false;
  async exchangeCode(code: string): Promise<GoogleTokenGrant> {
    this.exchanged.push(code);
    return this.grant;
  }
  async refresh(refreshToken: string): Promise<Omit<GoogleTokenGrant, "grantedScopeUris">> {
    this.refreshed.push(refreshToken);
    if (this.failRefresh) throw new Error("synthetic refresh failure");
    return this.refreshGrant;
  }
  async revoke(accessToken: string): Promise<void> { this.revoked.push(accessToken); }
}

function setup() {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const oauth = new FakeOAuth();
  let clock = 1_700_000_000_000;
  const service = new WorkspaceConnectionService(TENANT, USER, sql, {
    credentials: vault, oauth, now: () => clock,
  });
  return {
    sql, close, vault, oauth, service,
    setClock: (ms: number) => { clock = ms; }, now: () => clock,
  };
}

const ref = { tenantId: TENANT, userId: USER, connectionId: "google-workspace" };

async function connect(s: ReturnType<typeof setup>, scopes: ("drive" | "calendar")[] = ["drive"]) {
  const { consent } = s.service.beginConnect(scopes);
  return s.service.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
}

test("beginConnect issues a consent with a state nonce and the requested scope URIs; no connection exists yet", () => {
  const s = setup();
  try {
    const { consent, scopeUris } = s.service.beginConnect(["drive", "calendar"]);
    assert.deepEqual(consent.requestedScopes, ["drive", "calendar"]);
    assert.ok(consent.state.length >= 16);
    assert.deepEqual(scopeUris, [WORKSPACE_SCOPE_URIS.drive, WORKSPACE_SCOPE_URIS.calendar]);
    assert.equal(s.service.readback().connection, null);
    assert.ok(s.service.readback().scopes.every(x => !x.granted));
  } finally { s.close(); }
});

test("completeConnect stores the tokens as BK02 ciphertext and records the granted scopes", async () => {
  const s = setup();
  try {
    const record = await connect(s);
    assert.equal(record.status, "active");
    assert.deepEqual(record.grantedScopes, ["drive"]);
    assert.equal(record.credentialVersion, 1);
    assert.deepEqual(s.oauth.exchanged, ["synthetic-auth-code"]);
    // Ciphertext at rest: the stored envelope never contains the token.
    const envelope = s.vault.storedEnvelope(ref);
    assert.ok(envelope);
    assert.equal(envelope.kind, "google-workspace");
    assert.ok(!JSON.stringify(envelope).includes(ACCESS_1));
    assert.ok(!JSON.stringify(envelope).includes(REFRESH_1));
    // The vault returns the typed OAuth payload, kind-bound.
    const payload = s.vault.retrieve(ref, 1);
    assert.deepEqual(payload, { kind: "google-workspace", accessToken: ACCESS_1, refreshToken: REFRESH_1 });
    // Consent is single-use.
    const { consent } = s.service.beginConnect(["drive"]);
    await s.service.completeConnect(consent.consentId, consent.state, "code-2");
    await assert.rejects(
      s.service.completeConnect(consent.consentId, consent.state, "code-2"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "consent_not_found");
  } finally { s.close(); }
});

test("completeConnect with a mismatched state refuses and stores nothing", async () => {
  const s = setup();
  try {
    const { consent } = s.service.beginConnect(["drive"]);
    await assert.rejects(
      s.service.completeConnect(consent.consentId, "forged-state", "synthetic-auth-code"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "consent_state_mismatch");
    assert.deepEqual(s.oauth.exchanged, []);
    assert.equal(s.vault.storedEnvelope(ref), null);
    assert.equal(s.service.readback().connection, null);
  } finally { s.close(); }
});

test("a grant wider than the requested consent is refused, not recorded", async () => {
  const s = setup();
  try {
    s.oauth.grant = {
      accessToken: ACCESS_1, refreshToken: REFRESH_1, expiresInSec: 3600,
      grantedScopeUris: [WORKSPACE_SCOPE_URIS.drive, WORKSPACE_SCOPE_URIS.calendar],
    };
    const { consent } = s.service.beginConnect(["drive"]);
    await assert.rejects(
      s.service.completeConnect(consent.consentId, consent.state, "synthetic-auth-code"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_grant_mismatch");
    assert.equal(s.vault.storedEnvelope(ref), null);
    assert.equal(s.service.readback().connection, null);
  } finally { s.close(); }
});

test("a partial grant is recorded as granted; leasing an ungranted scope refuses scope_not_granted", async () => {
  const s = setup();
  try {
    const record = await connect(s, ["drive", "calendar"]); // fake grants drive only
    assert.deepEqual(record.grantedScopes, ["drive"]);
    const lease = await s.service.leaseAccessToken("drive");
    assert.equal(lease.accessToken, ACCESS_1);
    assert.equal(lease.credentialVersion, 1);
    await assert.rejects(
      s.service.leaseAccessToken("calendar"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_not_granted");
  } finally { s.close(); }
});

test("leasing before any connection refuses no_connection", async () => {
  const s = setup();
  try {
    await assert.rejects(
      s.service.leaseAccessToken("drive"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "no_connection");
  } finally { s.close(); }
});

test("an expired access token is refreshed through the vault: rotation bumps the version and the new token is leased", async () => {
  const s = setup();
  try {
    await connect(s);
    s.setClock(s.now() + 3_600_000 + 1); // past the 3600s grant
    const lease = await s.service.leaseAccessToken("drive");
    assert.deepEqual(s.oauth.refreshed, [REFRESH_1]);
    assert.equal(lease.accessToken, ACCESS_2);
    assert.equal(lease.credentialVersion, 2);
    assert.equal(s.service.readback().connection?.credentialVersion, 2);
    // The refresh token survives rotation when Google does not re-issue one.
    assert.deepEqual(s.vault.retrieve(ref, 2),
      { kind: "google-workspace", accessToken: ACCESS_2, refreshToken: REFRESH_1 });
  } finally { s.close(); }
});

test("a failed refresh marks the connection reauth_required and leasing refuses", async () => {
  const s = setup();
  try {
    await connect(s);
    s.oauth.failRefresh = true;
    s.setClock(s.now() + 3_600_000 + 1);
    await assert.rejects(
      s.service.leaseAccessToken("drive"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "reauth_required");
    assert.equal(s.service.readback().connection?.status, "reauth_required");
  } finally { s.close(); }
});

test("revoke deletes the BK02 envelope, disables the record, and every later lease refuses", async () => {
  const s = setup();
  try {
    await connect(s);
    const out = await s.service.revoke();
    assert.deepEqual(out, { status: "revoked" });
    assert.deepEqual(s.oauth.revoked, [ACCESS_1]);
    assert.equal(s.vault.retrieve(ref), null);
    assert.equal(s.vault.currentVersion(ref), null);
    const readback = s.service.readback();
    assert.equal(readback.connection?.status, "disabled");
    assert.ok(readback.scopes.every(x => !x.granted));
    await assert.rejects(
      s.service.leaseAccessToken("drive"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "connection_not_active");
    assert.deepEqual(await s.service.revoke(), { status: "absent" });
  } finally { s.close(); }
});

test("reconnect after revoke runs the consent flow again and reactivates at version 1", async () => {
  const s = setup();
  try {
    await connect(s);
    await s.service.revoke();
    const record = await connect(s);
    assert.equal(record.status, "active");
    assert.equal(record.credentialVersion, 1);
    assert.equal((await s.service.leaseAccessToken("drive")).accessToken, ACCESS_1);
  } finally { s.close(); }
});

test("tenant and user binding come from construction: other tenants/users see no connection", async () => {
  const s = setup();
  try {
    await connect(s);
    const otherTenant = new WorkspaceConnectionService("tenant-b", USER, s.sql, {
      credentials: s.vault, oauth: s.oauth, now: s.now,
    });
    const otherUser = new WorkspaceConnectionService(TENANT, "user-b", s.sql, {
      credentials: s.vault, oauth: s.oauth, now: s.now,
    });
    assert.equal(otherTenant.readback().connection, null);
    assert.equal(otherUser.readback().connection, null);
    await assert.rejects(otherTenant.leaseAccessToken("drive"),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "no_connection");
    assert.deepEqual(await otherUser.revoke(), { status: "absent" });
    // The original connection is untouched by the foreign revoke attempt.
    assert.equal(s.service.readback().connection?.status, "active");
  } finally { s.close(); }
});

test("BK01 registry: google-workspace is a connection kind that serves no model route", () => {
  assert.equal(connectionKindOf("google", "google-oauth"), "google-workspace");
  assert.equal(connectionKindOf("openai", "google-oauth"), null);
  assert.equal(connectionKindOf("google", "api-key"), null);
  assert.deepEqual(CONNECTION_CAPABILITIES["google-workspace"],
    { generation: "unsupported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "unsupported", embedding: "unsupported" });
  const conn: ProviderConnection = {
    connectionId: "google-workspace", tenantId: TENANT, userId: USER, provider: "google",
    credentialKind: "google-oauth", secretRef: "google-workspace", credentialVersion: 1,
    status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 0,
  };
  for (const capability of ["generation", "decider", "lecture-stt", "transcription"] as const) {
    const r = resolveRoute(conn, capability);
    assert.equal(r.status, "refused");
    if (r.status === "refused") assert.equal(r.code, "missing_route");
  }
});

test("the BK02 vault accepts only the exact OAuth token shape for google-workspace payloads", () => {
  assert.equal(isProviderCredentialPayload(
    { kind: "google-workspace", accessToken: "tok", refreshToken: "ref" }), true);
  assert.equal(isProviderCredentialPayload({ kind: "google-workspace", accessToken: "tok" }), true);
  assert.equal(isProviderCredentialPayload({ kind: "google-workspace", apiKey: "tok" }), false);
  assert.equal(isProviderCredentialPayload(
    { kind: "google-workspace", accessToken: "tok", password: "x" }), false);
  assert.equal(isProviderCredentialPayload({ kind: "google-workspace", accessToken: "" }), false);
});

// U133: the connection records which Google account it is, as a salted hash of Google's subject (never the subject
// itself), and says when a different account was connected after a disconnect.
test("red: a connection keeps a hash of its Google account, never the subject, and notes a different account", async () => {
  const s = setup();
  try {
    s.oauth.grant = { ...s.oauth.grant, subject: "test-google-subject-A", grantedScopeUris: ["openid", WORKSPACE_SCOPE_URIS.drive] };
    const a = await connect(s);
    assert.match(a.accountKey ?? "", /^[0-9a-f]{64}$/);
    assert.equal(a.accountChangedAt, null);
    assert.doesNotMatch(JSON.stringify(s.sql.rows("SELECT metadata FROM workspace_connections")), /test-google-subject-A/);
    await s.service.revoke();
    s.setClock(1_700_000_100_000);
    s.oauth.grant = { ...s.oauth.grant, subject: "test-google-subject-B" };
    const b = await connect(s);
    assert.notEqual(b.accountKey, a.accountKey);
    assert.equal(b.accountChangedAt, 1_700_000_100_000, "a different account after a disconnect is noted");
    await s.service.revoke();
    s.oauth.grant = { ...s.oauth.grant, subject: "test-google-subject-B" };
    const again = await connect(s);
    assert.equal(again.accountKey, b.accountKey);
    assert.equal(again.accountChangedAt, null, "the same account again is not a change");
    s.oauth.grant = { ...s.oauth.grant, subject: undefined };
    assert.equal((await connect(s)).accountKey, null, "no subject: the account is unknown");
  } finally { s.close(); }
});

test("red: the account hash is per owner: the same Google account under another owner hashes differently", async () => {
  const s = setup();
  try {
    s.oauth.grant = { ...s.oauth.grant, subject: "test-google-subject-A" };
    const mine = await connect(s);
    const other = new WorkspaceConnectionService(TENANT, "user-b", s.sql, { credentials: s.vault, oauth: s.oauth, now: s.now });
    const { consent } = other.beginConnect(["drive"]);
    const theirs = await other.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
    assert.notEqual(theirs.accountKey, mine.accountKey);
  } finally { s.close(); }
});
