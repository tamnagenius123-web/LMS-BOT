import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type GoogleTokenGrant, type WorkspaceScope } from "../packages/contracts/src/workspace-connection.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const ref = { tenantId: "synthetic-tenant", userId: "synthetic-student", connectionId: "google-workspace" };
const grant = (accessToken = "synthetic-current", scopes: WorkspaceScope[] = ["drive"], expiresInSec = 3600): GoogleTokenGrant => ({
  accessToken, refreshToken: "synthetic-refresh", expiresInSec,
  grantedScopeUris: scopes.map(scope => WORKSPACE_SCOPE_URIS[scope]),
});
const stale = (error: unknown) => error instanceof WorkspaceConnectionRefusal;

function setup() {
  const db = nodeSqlitePort();
  const credentials = new ProviderCredentialVault(db.sql, masterKeyFromBase64(Buffer.alloc(32, 9).toString("base64"), "test-v1"));
  const oauth: GoogleOAuthPort = {
    exchangeCode: async () => grant(), refresh: async () => grant("synthetic-refreshed"), revoke: async () => {},
  };
  const service = (userId = ref.userId) => new WorkspaceConnectionService(ref.tenantId, userId, db.sql,
    { credentials, oauth, now: () => 1_700_000_000_000 });
  const connect = async (scopes: WorkspaceScope[] = ["drive"], owner = service()) => {
    const { consent } = owner.beginConnect(scopes);
    return owner.completeConnect(consent.consentId, consent.state, "synthetic-code");
  };
  return { ...db, credentials, oauth, service, connect };
}

test("revocation blocks another service before remote revoke settles and cannot erase a fresh reconnect", async () => {
  const s = setup(), remote = deferred<void>();
  let revoking: Promise<unknown> | undefined;
  try {
    await s.connect();
    s.oauth.revoke = () => remote.promise;
    revoking = s.service().revoke();
    assert.equal(s.service().readback().connection?.status, "disabled");
    assert.equal(s.credentials.retrieve(ref), null);
    await assert.rejects(s.service().leaseAccessToken("drive"), stale);
    s.oauth.exchangeCode = async () => grant("synthetic-new-consent");
    const fresh = await s.connect();
    assert.equal(fresh.credentialVersion, 1);
    remote.resolve();
    assert.deepEqual(await revoking, { status: "revoked" });
    assert.deepEqual(s.service().readback().connection, fresh);
    assert.equal((await s.service().leaseAccessToken("drive")).accessToken, "synthetic-new-consent");
  } finally { remote.resolve(); await revoking; s.close(); }
});

for (const disabled of [false, true]) test(`revoking an ${disabled ? "already disabled" : "absent"} connection invalidates pending consent`, async () => {
  const s = setup();
  try {
    if (disabled) { await s.connect(); await s.service().revoke(); }
    const { consent } = s.service().beginConnect(["drive"]);
    assert.deepEqual(await s.service().revoke(), { status: "absent" });
    await assert.rejects(s.service().completeConnect(consent.consentId, consent.state, "synthetic-old-code"), stale);
    assert.equal(s.credentials.retrieve(ref), null);
    assert.equal((await s.connect()).status, "active");
  } finally { s.close(); }
});

test("an in-flight initial consent cannot overwrite revoke and same-clock version-one reconnect", async () => {
  const s = setup(), exchange = deferred<GoogleTokenGrant>();
  try {
    s.oauth.exchangeCode = () => exchange.promise;
    const connecting = s.connect();
    await s.service().revoke();
    s.oauth.exchangeCode = async () => grant("synthetic-new-consent");
    const fresh = await s.connect();
    exchange.resolve(grant("synthetic-stale-consent"));
    await assert.rejects(connecting, stale);
    assert.equal(fresh.credentialVersion, 1);
    assert.deepEqual(s.service().readback().connection, fresh);
    assert.equal((await s.service().leaseAccessToken("drive")).accessToken, "synthetic-new-consent");
  } finally { s.close(); }
});

test("unfenced legacy consent cannot reactivate a revoked connection; fresh consent is required", async () => {
  const s = setup();
  try {
    const { consent } = s.service().beginConnect(["drive"]);
    // Before epoch fencing, revocation left pending consent in this exact format.
    s.sql.run("UPDATE workspace_consents SET metadata = ? WHERE tenant_id = ? AND user_id = ? AND consent_id = ?",
      JSON.stringify(consent), ref.tenantId, ref.userId, consent.consentId);
    const disabled = { ...ref, status: "disabled", grantedScopes: [], credentialVersion: 0,
      accessTokenExpiresAt: null, consentedAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 };
    s.sql.run("INSERT INTO workspace_connections VALUES (?, ?, ?, ?)",
      ref.tenantId, ref.userId, ref.connectionId, JSON.stringify(disabled));
    let exchanges = 0;
    s.oauth.exchangeCode = async () => { exchanges++; return grant(); };
    await assert.rejects(s.service().completeConnect(consent.consentId, consent.state, "synthetic-old-code"), stale);
    assert.equal(exchanges, 0);
    assert.deepEqual(s.service().readback().connection, disabled);
    assert.equal(s.credentials.retrieve(ref), null);
    assert.equal((await s.connect()).status, "active");
    assert.equal(exchanges, 1);
  } finally { s.close(); }
});

for (const outcome of ["success", "failure"] as const) test(`late refresh ${outcome} cannot overwrite revoke and same-clock reconnect`, async () => {
  const s = setup(), refresh = deferred<Omit<GoogleTokenGrant, "grantedScopeUris">>();
  try {
    s.oauth.exchangeCode = async () => grant("synthetic-expired", ["drive"], 0);
    await s.connect();
    s.oauth.refresh = () => refresh.promise;
    const leasing = s.service().leaseAccessToken("drive");
    await s.service().revoke();
    s.oauth.exchangeCode = async () => grant("synthetic-new-consent");
    const fresh = await s.connect();
    if (outcome === "success") refresh.resolve(grant("synthetic-stale-refresh"));
    else refresh.reject(new Error("synthetic rejected refresh"));
    await assert.rejects(leasing, stale);
    assert.equal(fresh.credentialVersion, 1);
    assert.deepEqual(s.service().readback().connection, fresh);
    assert.equal((await s.service().leaseAccessToken("drive")).accessToken, "synthetic-new-consent");
  } finally { s.close(); }
});

test("refresh completion after revoke leaves the connection disabled and the vault empty", async () => {
  const s = setup(), refresh = deferred<Omit<GoogleTokenGrant, "grantedScopeUris">>();
  try {
    s.oauth.exchangeCode = async () => grant("synthetic-expired", ["drive"], 0);
    await s.connect();
    s.oauth.refresh = () => refresh.promise;
    const leasing = s.service().leaseAccessToken("drive");
    await s.service().revoke();
    refresh.resolve(grant("synthetic-stale-refresh"));
    await assert.rejects(leasing, stale);
    assert.equal(s.service().readback().connection?.status, "disabled");
    assert.equal(s.credentials.retrieve(ref), null);
  } finally { s.close(); }
});

test("fresh consent narrowing scopes fences an older refresh without an intervening revoke", async () => {
  const s = setup(), refresh = deferred<Omit<GoogleTokenGrant, "grantedScopeUris">>();
  try {
    s.oauth.exchangeCode = async () => grant("synthetic-expired", ["drive", "calendar"], 0);
    await s.connect(["drive", "calendar"]);
    s.oauth.refresh = () => refresh.promise;
    const leasing = s.service().leaseAccessToken("calendar");
    s.oauth.exchangeCode = async () => grant("synthetic-narrowed");
    const fresh = await s.connect();
    refresh.resolve(grant("synthetic-stale-refresh"));
    await assert.rejects(leasing, stale);
    assert.deepEqual(s.service().readback().connection, fresh);
    await assert.rejects(s.service().leaseAccessToken("calendar"), stale);
    assert.equal((await s.service().leaseAccessToken("drive")).accessToken, "synthetic-narrowed");
  } finally { s.close(); }
});

test("an older failed refresh cannot mark a newer successful refresh as requiring reauthentication", async () => {
  const s = setup(), first = deferred<Omit<GoogleTokenGrant, "grantedScopeUris">>();
  try {
    s.oauth.exchangeCode = async () => grant("synthetic-expired", ["drive"], 0);
    await s.connect();
    s.oauth.refresh = () => first.promise;
    const older = s.service().leaseAccessToken("drive");
    s.oauth.refresh = async () => grant("synthetic-new-refresh");
    await s.service().leaseAccessToken("drive");
    const fresh = s.service().readback();
    first.reject(new Error("synthetic rejected refresh"));
    await assert.rejects(older, stale);
    assert.deepEqual(s.service().readback(), fresh);
    assert.equal((await s.service().leaseAccessToken("drive")).accessToken, "synthetic-new-refresh");
  } finally { s.close(); }
});
