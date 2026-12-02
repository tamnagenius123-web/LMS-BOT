import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// PCM bytes are generated silence, not a microphone or student recording.
function wav(seconds = 1, rate = 8000, channels = 1): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + seconds * rate * channels * 2), view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => bytes.set(new TextEncoder().encode(value), at);
  text(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true); view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, bytes.length - 44, true);
  return bytes;
}

function fixture(t: test.TestContext) {
  const db = nodeSqlitePort(); t.after(db.close);
  const origin = "https://fixture.invalid", token = "r".repeat(43);
  let owner = "synthetic-recording-owner", tenant = "ssu", verified = true, revoked = false;
  const VAULT = fakeR2Bucket(), AUDIT = new SqliteAudit(db.sql);
  const env = { VAULT, AUDIT, APP_SESSIONS: { async readSession() {
    return revoked ? null : { tenantId: tenant, userId: owner, studentMemoryVerified: verified || undefined,
      enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" };
  } } };
  const request = (body: BodyInit = wav(), headers: Record<string, string> = {}, suffix = "") => new Request(origin + "/api/student/recordings" + suffix, {
    method: "POST", headers: { origin, cookie: "__Host-lms-session=" + token, "content-type": "audio/wav", ...headers }, body,
  });
  return { env, request, db, token, vault: new VaultStore(r2ObjectStore(VAULT)),
    owner(value: string) { owner = value; }, tenant(value: string) { tenant = value; },
    revoke() { revoked = true; }, unverify() { verified = false; },
    send: (body: BodyInit = wav(), headers: Record<string, string> = {}, suffix = "") => gateway.fetch(request(body, headers, suffix), env),
  };
}

test("normal gateway upload commits original audio once per owner and computes duration from PCM", async t => {
  const f = fixture(t), bytes = wav();
  bytes.set(new TextEncoder().encode("synthetic-audio-content-canary"), 44);
  const [first, concurrent] = await Promise.all([f.send(bytes), f.send(bytes)]);
  assert.equal(first.status, 200); assert.equal(concurrent.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, no-store");
  assert.equal(first.headers.get("vary"), "Cookie");
  const result = await first.json(); assert.equal(result.totalSeconds, 1);
  assert.deepEqual(await concurrent.json(), result);
  const [a, b] = await Promise.all([f.send(bytes), f.send(bytes)]);
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.deepEqual(await a.json(), result); assert.deepEqual(await b.json(), result);
  const stored = await f.vault.readRevision(result.recording); assert.ok(stored);
  assert.equal(stored.kind, "Recording"); assert.equal(stored.provenance.state, "original");
  const data = stored.data as { objectKey: string; totalSeconds: number; byteSize: number };
  assert.equal(data.totalSeconds, 1); assert.equal(data.byteSize, bytes.length);
  assert.deepEqual(new Uint8Array(await (await f.env.VAULT.get(data.objectKey))!.arrayBuffer()), bytes);
  assert.equal((await f.vault.listHeads("ssu")).length, 1);
  f.owner("second-synthetic-owner");
  const other = await (await f.send(bytes, { "x-user-id": "synthetic-recording-owner" })).json();
  assert.notDeepEqual(other.recording, result.recording);
  f.tenant("app:" + "a".repeat(32));
  const otherTenant = await (await f.send(bytes)).json();
  assert.notEqual(otherTenant.recording.tenantId, result.recording.tenantId);
  const rows = JSON.stringify(f.db.sql.rows("SELECT * FROM action_audit"));
  for (const privateValue of [f.token, "synthetic-recording-owner", "second-synthetic-owner", data.objectKey, result.recording.artifactId, "synthetic-audio-content-canary"])
    assert.equal(rows.includes(privateValue), false);
  assert.equal(JSON.stringify(result).includes("synthetic-audio-content-canary"), false);
});

test("untrusted identity, cross origin, invalid sessions and missing audit never store audio", async t => {
  const f = fixture(t);
  assert.equal((await f.send(wav(), { origin: "https://other.invalid" })).status, 403);
  assert.equal((await f.send(wav(), { cookie: "" })).status, 401);
  assert.equal((await f.send(wav(), {}, "?tenantId=other")).status, 400);
  assert.equal((await f.send('{"tenantId":"other"}', { "content-type": "application/json" })).status, 415);
  assert.equal((await gateway.fetch(f.request(), { ...f.env, AUDIT: undefined })).status, 503);
  f.unverify(); assert.equal((await f.send()).status, 401);
  assert.equal((await f.vault.listHeads("ssu")).length, 0);
  assert.equal((await f.env.VAULT.list()).objects.length, 0);
});

test("wire, format and actual duration bounds reject before publication", async t => {
  const f = fixture(t);
  assert.equal((await f.send(new Uint8Array(8 * 1024 * 1024 + 1))).status, 413);
  assert.equal((await f.send(wav(), { "content-length": "9000000" })).status, 413);
  assert.equal((await f.send(wav(121))).status, 413);
  for (const corrupt of [wav().subarray(0, 43), new Uint8Array(44), wav(0)])
    assert.equal((await f.send(corrupt)).status, 415);
  for (const [offset, value] of [[4, 999], [20, 3], [28, 1], [32, 1], [34, 8], [40, 3]]) {
    const corrupt = wav(); new DataView(corrupt.buffer).setUint32(offset!, value!, true);
    assert.equal((await f.send(corrupt)).status, 415);
  }
  assert.equal((await f.env.VAULT.list()).objects.length, 0);
});

test("revocation during audit prevents writes; revocation after commit withholds the response", async t => {
  const first = fixture(t), record = first.env.AUDIT.record.bind(first.env.AUDIT);
  first.env.AUDIT.record = async entry => { const value = await record(entry); first.revoke(); return value; };
  assert.equal((await first.send()).status, 403);
  assert.equal((await first.env.VAULT.list()).objects.length, 0);
  const second = fixture(t), complete = second.env.AUDIT.complete.bind(second.env.AUDIT);
  second.env.AUDIT.complete = async (...args) => { await complete(...args); second.revoke(); };
  const response = await second.send();
  assert.equal(response.status, 403); assert.deepEqual(await response.json(), {});
});

test("an interrupted immutable write retries without a duplicate recording or leaked fault", async t => {
  const f = fixture(t), put = f.env.VAULT.put.bind(f.env.VAULT);
  let fail = true;
  f.env.VAULT.put = async (...args) => {
    if (fail && args[0].startsWith("head/")) { fail = false; throw new Error("synthetic-private-storage-canary"); }
    return put(...args);
  };
  const response = await f.send(); assert.equal(response.status, 503);
  assert.equal((await response.text()).includes("synthetic-private-storage-canary"), false);
  assert.equal((await f.vault.listHeads("ssu")).length, 0);
  assert.equal((await f.send()).status, 200);
  assert.equal((await f.vault.listHeads("ssu")).length, 1);
  const rows = JSON.stringify(f.db.sql.rows("SELECT * FROM action_audit"));
  assert.equal(rows.includes("synthetic-private-storage-canary"), false);
  assert.ok(rows.includes("execution_failed"));
  assert.ok(rows.includes("succeeded"));
});
