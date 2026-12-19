import assert from "node:assert/strict";
import test from "node:test";
import { GoogleApiError } from "../packages/providers/src/google-http.js";
import { WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type GoogleTokenGrant, type WorkspaceScope } from "../packages/contracts/src/workspace-connection.js";
import type { WorkspaceProofReceipt, WorkspaceProofRecordPort } from "../packages/contracts/src/workspace-proof-status.js";
import { WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import gateway from "../workers/gateway/src/index.js";

const tokenA = "a".repeat(32) + "_" + "b".repeat(64), tokenB = "c".repeat(32) + "_" + "d".repeat(64);
const ownerOf = (token: string) => "app:" + token.slice(0, 32);
const A = ownerOf(tokenA), B = ownerOf(tokenB);
const session = (owner: string, capabilities = ["read-source"]) => ({ tenantId: owner, userId: owner,
  enabledCapabilities: capabilities, revokedAt: null, expiresAt: "2099-11-01T00:00:00Z" });
const url = "https://gateway.fixture.invalid/api/student/workspace-proof";
const request = (token = tokenA, init: RequestInit & { query?: string } = {}) => new Request(url + (init.query ?? ""),
  { ...init, headers: { cookie: "__Host-lms-session=" + token, ...(init.headers as Record<string, string> ?? {}) } });

async function sessions(overrides: Record<string, unknown> = {}) {
  const byDigest = new Map<string, unknown>([
    [await sessionDigest(tokenA), overrides[A] ?? session(A)], [await sessionDigest(tokenB), overrides[B] ?? session(B)]]);
  return { async readSession(digest: string) { return byDigest.get(digest) ?? null; } };
}

const T0 = 1_700_000_000_000;
const grant = (token: string, scopes: WorkspaceScope[], expiresInSec = 3600): GoogleTokenGrant => ({
  accessToken: token, refreshToken: "synthetic-refresh", expiresInSec,
  grantedScopeUris: scopes.map(scope => WORKSPACE_SCOPE_URIS[scope]),
});

// A real GW01 connection store on SQLite behind the route's port. The
// receipt list is per owner, the way a durable store partitions it.
function store() {
  const db = nodeSqlitePort();
  const credentials = new ProviderCredentialVault(db.sql, masterKeyFromBase64(Buffer.alloc(32, 7).toString("base64"), "test-v1"));
  let clock = T0;
  const oauth: GoogleOAuthPort = { exchangeCode: async () => grant("synthetic-access", ["drive", "calendar"]),
    refresh: async () => grant("synthetic-refreshed", []), revoke: async () => {} };
  const service = (owner: string) => new WorkspaceConnectionService(owner, owner, db.sql, { credentials, oauth, now: () => clock });
  const receipts: WorkspaceProofReceipt[] = [];
  const reads: string[] = [];
  const port: WorkspaceProofRecordPort = { async read(owner) {
    reads.push(owner.tenantId);
    return { readback: service(owner.tenantId).readback(),
      receipts: receipts.filter(r => r.tenantId === owner.tenantId && r.userId === owner.userId) };
  } };
  const connect = async (owner: string) => {
    const { consent } = service(owner).beginConnect(["drive", "calendar"]);
    return service(owner).completeConnect(consent.consentId, consent.state, "synthetic-code");
  };
  const receipt = (owner: string, operation: WorkspaceProofReceipt["operation"], kind: "real" | "synthetic", recordedAt: number) =>
    receipts.push({ tenantId: owner, userId: owner, operation, kind, recordedAt, remoteId: `${kind}-${operation}-${recordedAt}` });
  return { db, oauth, service, port, reads, connect, receipt, tick: (ms: number) => { clock += ms; }, close: db.close };
}

const statuses = async (response: Response) =>
  Object.fromEntries(((await response.json()).operations as { operation: string; status: string; reason: string }[])
    .map(o => [o.operation, `${o.status}/${o.reason}`]));

test("signed-out, expired and unreadable sessions disclose nothing", async () => {
  const s = store();
  try {
    const noCookie = await gateway.fetch(request("", { headers: { cookie: "" } }), { WORKSPACE_PROOF: s.port } as never);
    assert.equal(noCookie.status, 401);
    const expired = await gateway.fetch(request(), { APP_SESSIONS: { async readSession() { return null; } }, WORKSPACE_PROOF: s.port } as never);
    assert.equal(expired.status, 401);
    assert.equal(expired.headers.get("cache-control"), "private, no-store");
    const noStore = await gateway.fetch(request(), {});
    assert.equal(noStore.status, 503);
    const noCapability = await gateway.fetch(request(), { APP_SESSIONS: await sessions({ [A]: session(A, ["write-internal"]) }), WORKSPACE_PROOF: s.port } as never);
    assert.equal(noCapability.status, 403);
    assert.deepEqual(s.reads, []);
  } finally { s.close(); }
});

test("without a configured Google OAuth app every operation is unavailable, never verified", async () => {
  const response = await gateway.fetch(request(), { APP_SESSIONS: await sessions() });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await statuses(response), {
    driveUpload: "unavailable/oauth_app_not_configured", gmailRead: "unavailable/oauth_app_not_configured",
    professorDraft: "unavailable/oauth_app_not_configured", calendarCreate: "unavailable/oauth_app_not_configured" });
});

test("each status comes only from the recorded connection and receipts", async () => {
  const s = store();
  const env = { APP_SESSIONS: await sessions(), WORKSPACE_PROOF: s.port } as never;
  try {
    assert.deepEqual(await statuses(await gateway.fetch(request(), env)), {
      driveUpload: "missing/not_connected", gmailRead: "missing/not_connected",
      professorDraft: "missing/not_connected", calendarCreate: "missing/not_connected" });
    s.receipt(A, "professorDraft", "synthetic", T0 - 5);
    s.receipt(A, "calendarCreate", "real", T0 - 1); // recorded under no grant: history, not proof
    await s.connect(A);
    s.receipt(A, "driveUpload", "real", T0 + 10);
    s.receipt(A, "gmailRead", "real", T0 + 10); // gmail-read was never granted
    const response = await gateway.fetch(request(), env);
    const body = await response.json();
    assert.deepEqual(body.operations, [
      { operation: "driveUpload", status: "verified", reason: "receipt", recordedAt: T0 + 10, remoteId: `real-driveUpload-${T0 + 10}` },
      { operation: "gmailRead", status: "missing", reason: "scope_not_granted", recordedAt: null, remoteId: null },
      { operation: "professorDraft", status: "synthetic", reason: "synthetic_run", recordedAt: T0 - 5, remoteId: `synthetic-professorDraft-${T0 - 5}` },
      { operation: "calendarCreate", status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null },
    ]);
    // An expired token with a failing refresh drops to reauth: the old receipt no longer verifies.
    s.tick(3600_000 + 1);
    s.oauth.refresh = async () => { throw new GoogleApiError(400, "invalid_grant"); }; // U130: a definite rejection
    await assert.rejects(s.service(A).leaseAccessToken("drive"));
    assert.equal((await statuses(await gateway.fetch(request(), env))).driveUpload, "missing/reauth_required");
    await s.service(A).revoke();
    assert.deepEqual(new Set(Object.values(await statuses(await gateway.fetch(request(), env)))), new Set(["revoked/revoked"]));
  } finally { s.close(); }
});

test("owners are isolated: the session picks the owner and foreign records are refused", async () => {
  const s = store();
  const env = { APP_SESSIONS: await sessions(), WORKSPACE_PROOF: s.port } as never;
  try {
    await s.connect(A);
    s.receipt(A, "driveUpload", "real", T0 + 1);
    const forged = await gateway.fetch(request(tokenB, { query: "?tenantId=" + encodeURIComponent(A) }), env);
    assert.equal(forged.status, 400);
    assert.deepEqual(s.reads, []);
    const viaHeaders = await gateway.fetch(request(tokenB, { headers: { "x-tenant-id": A, "x-user-id": A } }), env);
    assert.equal((await statuses(viaHeaders)).driveUpload, "missing/not_connected");
    assert.equal((await statuses(await gateway.fetch(request(tokenA), env))).driveUpload, "verified/receipt");
    assert.deepEqual(s.reads, [B, A]);
    const leakyConnection: WorkspaceProofRecordPort = { read: async () => ({ readback: s.service(A).readback(), receipts: [] }) };
    const refused = await gateway.fetch(request(tokenB), { APP_SESSIONS: await sessions(), WORKSPACE_PROOF: leakyConnection } as never);
    assert.equal(refused.status, 503);
    assert.equal((await refused.json()).operations, undefined);
    const leakyReceipt: WorkspaceProofRecordPort = { read: async () => ({ readback: s.service(B).readback(),
      receipts: [{ tenantId: A, userId: A, operation: "driveUpload", kind: "real", recordedAt: T0 + 1, remoteId: "file-a" }] }) };
    assert.equal((await gateway.fetch(request(tokenB), { APP_SESSIONS: await sessions(), WORKSPACE_PROOF: leakyReceipt } as never)).status, 503);
  } finally { s.close(); }
});

test("a late refresh that settles after revocation leaves every operation revoked", async () => {
  const s = store();
  const env = { APP_SESSIONS: await sessions(), WORKSPACE_PROOF: s.port } as never;
  try {
    await s.connect(A);
    s.receipt(A, "driveUpload", "real", T0 + 1);
    s.receipt(A, "calendarCreate", "real", T0 + 1);
    s.tick(3600_000 + 1);
    let settle!: (grant: GoogleTokenGrant) => void;
    s.oauth.refresh = () => new Promise(resolve => { settle = resolve; });
    const leasing = s.service(A).leaseAccessToken("drive");
    await s.service(A).revoke();
    settle(grant("synthetic-late", ["drive", "calendar"]));
    await assert.rejects(leasing);
    assert.equal(s.service(A).readback().connection?.status, "disabled");
    const body = await (await gateway.fetch(request(), env)).json();
    assert.deepEqual(body.operations.map((o: { status: string }) => o.status), ["revoked", "revoked", "revoked", "revoked"]);
  } finally { s.close(); }
});

test("only GET and HEAD are served; HEAD carries status without a body; the session is rechecked", async () => {
  const env = { APP_SESSIONS: await sessions() };
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const response = await gateway.fetch(request(tokenA, { method }), env);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get("allow"), "GET, HEAD");
  }
  const head = await gateway.fetch(request(tokenA, { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const headSignedOut = await gateway.fetch(request("", { method: "HEAD", headers: { cookie: "" } }), env);
  assert.equal(headSignedOut.status, 401);
  assert.equal(await headSignedOut.text(), "");
  assert.equal((await gateway.fetch(request(tokenA, { headers: { "sec-fetch-site": "cross-site" } }), env)).status, 403);
  assert.equal((await gateway.fetch(new Request(url.replace("https:", "http:"),
    { headers: { cookie: "__Host-lms-session=" + tokenA } }), env)).status, 403);
  let reads = 0;
  const flipping = { async readSession() { return ++reads === 1 ? session(A) : null; } };
  const rechecked = await gateway.fetch(request(), { APP_SESSIONS: flipping });
  assert.equal(reads, 2);
  assert.equal(rechecked.status, 401);
  assert.equal((await rechecked.json()).operations, undefined);
});
