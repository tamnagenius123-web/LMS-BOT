import assert from "node:assert/strict";
import test from "node:test";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { parseStudentCollectionResult } from "../packages/contracts/src/student-collection-result.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { StudentConnectionStore } from "../workers/gateway/src/durable/student-connection.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

const owner = "app:" + "c".repeat(32);
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 19).toString("base64") };
const material = { loginId: "synthetic-student", password: "synthetic-password" };
const result = (tenantId = owner): StudentCollectionResult => ({
  roundId: "synthetic-round", snapshotRef: { tenantId, artifactId: "collection-round", revisionId: "revision-1" },
  status: "partial", courses: [{ courseKey: "synthetic-math", status: "collected" },
    { courseKey: "synthetic-art", status: "awaiting-auth", fault: "reauth_required" }],
});

test("the shared result parser refuses contradictory, empty, duplicate and malformed course outcomes", () => {
  const partial = result();
  assert.deepEqual(parseStudentCollectionResult(partial), partial);
  const failedCourse = { courseKey: "synthetic-art", status: "failed", fault: "source_unavailable" };
  assert.ok(parseStudentCollectionResult({ ...partial, status: "partial", courses: [failedCourse] }),
    "a failed course may retain artifacts, which makes its stored round partial");
  for (const invalid of [null, [], { ...partial, roundId: " " }, { ...partial, courses: [] },
    { ...partial, courses: [partial.courses[0], partial.courses[0]] },
    { ...partial, status: "collected" }, { ...partial, status: "awaiting-auth" }, { ...partial, status: "failed" },
    { ...partial, courses: [{ ...failedCourse, status: "collected" }] },
    { ...partial, courses: [{ ...failedCourse, fault: "reauth_required" }] },
    { ...partial, courses: [{ ...failedCourse, fault: "unknown" }] },
    { ...partial, courses: [partial.courses[0]] }, { ...partial, courses: [partial.courses[1]] },
  ]) assert.equal(parseStudentCollectionResult(invalid), null);
  assert.deepEqual(parseStudentCollectionResult({ ...partial, ignored: "not part of the projection" }), partial);
});

test("result sequence is preserved when positive and safe, while old receipts may omit it", () => {
  const receipt = { ...result(), sequence: 2 };
  assert.deepEqual(parseStudentCollectionResult(receipt), receipt);
  assert.deepEqual(parseStudentCollectionResult(result()), result());
  for (const sequence of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, null, "2"])
    assert.equal(parseStudentCollectionResult({ ...result(), sequence }), null);
});

test("a delayed or sequence-less result cannot replace a newer round within the same connection", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.sealCredential(owner, owner, material);
  store.recordCollection(owner, owner, "blocked", null, result());
  const newer = { ...result(), roundId: "newer-round", sequence: 2 };
  store.recordCollection(owner, owner, "blocked", null, newer);
  const restored = new StudentConnectionStore(sql, env);
  const before = restored.connectionState(owner, owner);
  for (const late of [{ ...result(), sequence: 1 }, { ...result(), sequence: 2 }, result()]) {
    assert.throws(() => restored.recordCollection(owner, owner, "blocked", null, late), /sequence/);
    assert.deepEqual(restored.connectionState(owner, owner), before);
  }
  const latest = { ...result(), roundId: "latest-round", sequence: 3 };
  restored.recordCollection(owner, owner, "blocked", null, latest);
  assert.deepEqual(restored.connectionState(owner, owner).record?.collectionResult, latest);
});

test("an exact result replay is a no-op, and resealing permits a new sequence history", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  const receipt = { ...result(), sequence: 2 };
  store.recordCollection(owner, owner, "blocked", null, receipt);
  sql.run("UPDATE student_connections SET updated_at = '2026-11-30T00:00:00Z'");
  const before = store.connectionState(owner, owner);
  store.recordCollection(owner, owner, "blocked", null, JSON.parse(JSON.stringify(receipt)));
  assert.deepEqual(store.connectionState(owner, owner), before);
  store.sealCredential(owner, owner, material);
  const reset = { ...result(), sequence: 1 };
  store.recordCollection(owner, owner, "blocked", null, reset);
  assert.deepEqual(store.connectionState(owner, owner).record?.collectionResult, reset);
});

test("a resultless failed attempt preserves the saved round and its ordering fence while recording the failure", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  const saved: StudentCollectionResult = { ...result(), sequence: 2, status: "collected", courses: [result().courses[0]!] };
  store.recordCollection(owner, owner, "committed", null, saved);
  store.recordCollection(owner, owner, "blocked", "source_unavailable");
  const restored = new StudentConnectionStore(sql, env);
  const failed = restored.connectionState(owner, owner).record!;
  assert.equal(failed.collectionStatus, "blocked");
  assert.equal(failed.collectionReason, "source_unavailable");
  assert.deepEqual(failed.collectionResult, saved);
  assert.throws(() => restored.recordCollection(owner, owner, "blocked", null, { ...result(), sequence: 1 }), /sequence/);
  assert.throws(() => restored.recordCollection(owner, owner, "committed", null), /result/);
  restored.recordCollection(owner, owner, "committed", null, saved);
  assert.deepEqual(restored.connectionState(owner, owner).record, failed, "an old receipt replay must not erase the newer failure");
  const recovered = { ...saved, sequence: 3, roundId: "recovered-round" };
  restored.recordCollection(owner, owner, "committed", null, recovered);
  assert.equal(restored.connectionState(owner, owner).record?.collectionReason, null);
  assert.deepEqual(restored.connectionState(owner, owner).record?.collectionResult, recovered);
});

test("old connection tables migrate without changing legacy rows and restore stored results after restart", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  sql.run(`CREATE TABLE student_connections (tenant_id TEXT NOT NULL, user_id TEXT NOT NULL,
    verification_status TEXT NOT NULL, verification_reason TEXT, collection_status TEXT NOT NULL,
    collection_reason TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id)) STRICT`);
  sql.run("INSERT INTO student_connections VALUES (?, ?, 'verified', NULL, 'committed', NULL, '2026-11-30T00:00:00Z')", owner, owner);
  const store = new StudentConnectionStore(sql, env);
  const legacy = store.connectionState(owner, owner).record!;
  assert.equal(legacy.collectionStatus, "committed");
  assert.equal(Object.hasOwn(legacy, "collectionResult"), false);
  store.recordCollection(owner, owner, "blocked", null, result());
  const restored = new StudentConnectionStore(sql, env);
  assert.deepEqual(restored.connectionState(owner, owner).record?.collectionResult, result());
  assert.equal(restored.connectionState(owner, "another-user").record, null);
});

test("verification preserves a stored round, while resealing or a new resultless collection clears its summary", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.sealCredential(owner, owner, material);
  store.recordCollection(owner, owner, "blocked", null, result());
  store.recordVerification(owner, owner, "verified", null);
  assert.deepEqual(store.connectionState(owner, owner).record?.collectionResult, result());
  store.sealCredential(owner, owner, material);
  assert.equal(Object.hasOwn(store.connectionState(owner, owner).record!, "collectionResult"), false);
  store.recordCollection(owner, owner, "blocked", null, result());
  store.recordCollection(owner, owner, "blocked", "collector_unavailable");
  assert.equal(Object.hasOwn(store.connectionState(owner, owner).record!, "collectionResult"), false);
});

test("foreign, malformed and falsely committed results cannot overwrite the saved summary", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.sealCredential(owner, owner, material);
  store.recordCollection(owner, owner, "blocked", null, result());
  const before = store.connectionState(owner, owner);
  for (const invalid of [result("foreign-tenant"), { ...result(), status: "ok" },
    { ...result(), courses: [{ courseKey: "synthetic-math", status: "empty-is-success" }] },
    { ...result(), snapshotRef: { tenantId: owner, artifactId: "missing-revision" } }]) {
    assert.throws(() => store.recordCollection(owner, owner, "blocked", null, invalid as StudentCollectionResult));
    assert.deepEqual(store.connectionState(owner, owner), before);
  }
  assert.throws(() => store.recordCollection(owner, owner, "committed", null, result()));
  assert.deepEqual(store.connectionState(owner, owner), before);
});

test("corrupt persisted result JSON fails closed instead of being read as a completed collection", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.recordCollection(owner, owner, "committed", null);
  sql.run("UPDATE student_connections SET collection_result = ?", JSON.stringify({ ...result(), status: "collected" }));
  assert.throws(() => store.connectionState(owner, owner), /invalid student collection result/);
  sql.run("UPDATE student_connections SET collection_result = ?", "{");
  assert.throws(() => store.connectionState(owner, owner), SyntaxError);
});

test("secret generation fencing rejects late stored results after reconnect and disconnect", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  let secret = new UserSecretAuthority(sql, env, async tenant => tenant === owner);
  await secret.studentBeginConnection(owner, owner, 1);
  await secret.studentSealCredential(owner, owner, material, 1);
  await secret.studentRecordCollection(owner, owner, "blocked", null, 1, result());
  secret = new UserSecretAuthority(sql, env, async tenant => tenant === owner);
  assert.deepEqual((await secret.studentConnectionStatus(owner, owner)).record?.collectionResult, result());
  await secret.studentBeginConnection(owner, owner, 2);
  await secret.studentSealCredential(owner, owner, material, 2);
  await assert.rejects(secret.studentRecordCollection(owner, owner, "blocked", null, 1, result()), /epoch/);
  assert.equal((await secret.studentConnectionStatus(owner, owner)).record?.collectionResult, undefined);
  await secret.studentDisconnect(owner, owner, 3);
  await assert.rejects(secret.studentRecordCollection(owner, owner, "blocked", null, 2, result()), /epoch/);
  assert.equal((await secret.studentConnectionStatus(owner, owner)).record, null);
});

test("authority adapters forward stored results for opaque and legacy owners without losing epoch fences", async t => {
  const fixture = authorityFixture(env); t.after(() => fixture.close());
  const ports = authorityStudentConnectionEnv(fixture.env)!;
  await ports.prepareIdentity!(owner, owner);
  await ports.sealCredential(owner, owner, material);
  const epoch = (await ports.connectionStatus(owner, owner)).generation!;
  await ports.recordCollection(owner, owner, "blocked", null, epoch, result());
  await ports.sealCredential("ssu", "legacy-student", material);
  await ports.recordCollection("ssu", "legacy-student", "blocked", null, 0, result("ssu"));
  fixture.restart();
  const restored = authorityStudentConnectionEnv(fixture.env)!;
  assert.deepEqual((await restored.connectionStatus(owner, owner)).record?.collectionResult, result());
  assert.deepEqual((await restored.connectionStatus("ssu", "legacy-student")).record?.collectionResult, result("ssu"));
  await restored.disconnect("ssu", "legacy-student");
  await assert.rejects(restored.recordCollection("ssu", "legacy-student", "blocked", null, 0, result("ssu")), /epoch/);
  assert.equal((await restored.connectionStatus("ssu", "legacy-student")).record, null);
});

test("round timing, baseline and measured changes survive parsing and malformed measurements fail closed", () => {
  const receipt = { ...result(), startedAt: "2026-11-30T03:00:00.321Z", finishedAt: "2026-11-30T03:00:01.322Z",
    baselineRoundId: "previous", courses: result().courses.map((course, i) => ({ ...course, added: i ? null : 0, changed: i ? null : 2 })) };
  assert.deepEqual(parseStudentCollectionResult(receipt), receipt);
  for (const fields of [{ startedAt: "yesterday" }, { finishedAt: "2026-02-31T12:00:00Z" }, { finishedAt: "2026-11-30T03:00:00Z" },
    { baselineRoundId: " " }]) assert.equal(parseStudentCollectionResult({ ...receipt, ...fields }), null);
  for (const n of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "2"]) {
    for (const key of ["added", "changed"]) assert.equal(parseStudentCollectionResult({ ...receipt,
      courses: receipt.courses.map(course => ({ ...course, [key]: n })) }), null);
  }
});
