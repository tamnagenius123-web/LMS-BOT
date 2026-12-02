import assert from "node:assert/strict";
import test from "node:test";
import type { CollectionFault } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { StudentConnectionStore } from "../workers/gateway/src/durable/student-connection.js";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

const owner = "app:" + "d".repeat(32);
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 23).toString("base64") };
const material = { loginId: "synthetic-student", password: "synthetic-password" };
const saved = (sequence: number): StudentCollectionResult => ({
  roundId: `synthetic-round-${sequence}`, sequence, status: "collected",
  snapshotRef: { tenantId: owner, artifactId: "collection-round", revisionId: `revision-${sequence}` },
  courses: [{ courseKey: "synthetic-math", status: "collected" }],
});

test("a typed current failure survives reconstruction and verification beside the previous receipt", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.recordCollection(owner, owner, "committed", null, saved(2));
  for (const fault of ["reauth_required", "source_unavailable", "request_budget_exhausted", "invalid_output",
    "conflicting_target", "page_limit_reached"] satisfies CollectionFault[]) {
    store.recordCollection(owner, owner, "blocked", "이번 수집을 완료하지 못했어요.", undefined, fault);
    const restored = new StudentConnectionStore(sql, env);
    restored.recordVerification(owner, owner, "verified", null);
    const record = new StudentConnectionStore(sql, env).connectionState(owner, owner).record!;
    assert.equal(record.collectionFault, fault);
    assert.equal(record.collectionStatus, "blocked");
    assert.equal(record.collectionReason, "이번 수집을 완료하지 못했어요.");
    assert.deepEqual(record.collectionResult, saved(2));
  }
});

test("late receipts cannot erase a current fault, while a new successful round clears it", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.recordCollection(owner, owner, "committed", null, saved(2));
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required");
  const before = store.connectionState(owner, owner);
  assert.equal(before.record?.collectionFault, "reauth_required");
  assert.throws(() => store.recordCollection(owner, owner, "committed", null, saved(1)), /sequence/);
  store.recordCollection(owner, owner, "committed", null, saved(2));
  assert.deepEqual(store.connectionState(owner, owner), before);
  store.recordCollection(owner, owner, "committed", null, saved(3));
  const restored = new StudentConnectionStore(sql, env).connectionState(owner, owner).record!;
  assert.equal(restored.collectionFault, undefined);
  assert.equal(restored.collectionReason, null);
  assert.equal(restored.collectionStatus, "committed");
  assert.deepEqual(restored.collectionResult, saved(3));
});

test("new credentials and disconnect clear the previous collection fault", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required");
  assert.equal(store.connectionState(owner, owner).record?.collectionFault, "reauth_required");
  store.sealCredential(owner, owner, material);
  assert.equal(store.connectionState(owner, owner).record?.collectionFault, undefined);
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required");
  assert.equal(store.disconnect(owner, owner), true);
  assert.equal(new StudentConnectionStore(sql, env).connectionState(owner, owner).record, null);
});

test("a failure may only annotate the receipt sequence observed when its attempt started", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required", null);
  assert.equal(store.connectionState(owner, owner).record?.collectionFault, "reauth_required");
  store.recordCollection(owner, owner, "committed", null, saved(1));
  let before = store.connectionState(owner, owner);
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required", null);
  assert.deepEqual(store.connectionState(owner, owner), before);
  store.recordCollection(owner, owner, "committed", null, saved(2));
  before = store.connectionState(owner, owner);
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required", 1);
  assert.deepEqual(store.connectionState(owner, owner), before);
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required", 2);
  assert.equal(store.connectionState(owner, owner).record?.collectionFault, "reauth_required");
  assert.deepEqual(store.connectionState(owner, owner).record?.collectionResult, saved(2));
});

test("malformed or nonfailure receipt expectations are rejected without changing state", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.recordCollection(owner, owner, "committed", null, saved(1));
  const before = store.connectionState(owner, owner);
  for (const expected of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "1"]) {
    assert.throws(() => store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required",
      expected as number), /sequence expectation/);
    assert.deepEqual(store.connectionState(owner, owner), before);
  }
  for (const status of ["committed", "not_started"] as const) {
    assert.throws(() => store.recordCollection(owner, owner, status, null, undefined, undefined, 1), /sequence expectation/);
    assert.deepEqual(store.connectionState(owner, owner), before);
  }
});

test("unknown faults and faults attached to nonblocked outcomes cannot mutate the record", t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const store = new StudentConnectionStore(sql, env);
  store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required");
  const before = store.connectionState(owner, owner);
  for (const fault of ["unknown", "", null, { status: "reauth_required" }]) {
    assert.throws(() => store.recordCollection(owner, owner, "blocked", null, undefined,
      fault as CollectionFault), /collection fault/);
    assert.deepEqual(store.connectionState(owner, owner), before);
  }
  for (const status of ["committed", "not_started"] as const) {
    assert.throws(() => store.recordCollection(owner, owner, status, null, undefined, "reauth_required"), /collection fault/);
    assert.deepEqual(store.connectionState(owner, owner), before);
  }
  sql.run("UPDATE student_connections SET collection_fault = 'unknown'");
  assert.throws(() => store.connectionState(owner, owner), /collection fault/);
  sql.run("UPDATE student_connections SET collection_fault = 'reauth_required', collection_status = 'committed'");
  assert.throws(() => store.connectionState(owner, owner), /collection fault/);
});

test("both old database layouts migrate without fabricating a fault or losing the existing record", t => {
  for (const hasResultColumn of [false, true]) {
    const { sql, close } = nodeSqlitePort(); t.after(close);
    sql.run(`CREATE TABLE student_connections (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, verification_status TEXT NOT NULL,
      verification_reason TEXT, collection_status TEXT NOT NULL, collection_reason TEXT,
      ${hasResultColumn ? "collection_result TEXT," : ""} updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, user_id)) STRICT`);
    sql.run(`INSERT INTO student_connections (tenant_id, user_id, verification_status, collection_status, updated_at)
      VALUES (?, ?, 'verified', 'committed', '2026-11-30T00:00:00Z')`, owner, owner);
    if (hasResultColumn) sql.run("UPDATE student_connections SET collection_result = ?", JSON.stringify(saved(2)));
    const store = new StudentConnectionStore(sql, env);
    const old = store.connectionState(owner, owner).record!;
    assert.equal(old.verificationStatus, "verified");
    assert.equal(old.collectionStatus, "committed");
    assert.equal(old.collectionFault, undefined);
    assert.deepEqual(old.collectionResult, hasResultColumn ? saved(2) : undefined);
    assert.equal(old.updatedAt, "2026-11-30T00:00:00Z");
    store.recordCollection(owner, owner, "blocked", null, undefined, "reauth_required");
    const restored = new StudentConnectionStore(sql, env).connectionState(owner, owner).record!;
    assert.equal(restored.collectionFault, "reauth_required");
    assert.deepEqual(restored.collectionResult, hasResultColumn ? saved(2) : undefined);
  }
});

test("opaque and legacy authority forwarding retain faults across restart and fence stale writes", async t => {
  const fixture = authorityFixture(env); t.after(() => fixture.close());
  const ports = authorityStudentConnectionEnv(fixture.env)!;
  await ports.prepareIdentity!(owner, owner);
  for (const [tenant, user] of [[owner, owner], ["ssu", "synthetic-legacy"]] as const) {
    await ports.sealCredential(tenant, user, material);
    const epoch = (await ports.connectionStatus(tenant, user)).generation!;
    await ports.recordCollection(tenant, user, "blocked", null, epoch, undefined, "reauth_required");
    fixture.restart();
    const restored = authorityStudentConnectionEnv(fixture.env)!;
    assert.equal((await restored.connectionStatus(tenant, user)).record?.collectionFault, "reauth_required");
    await restored.disconnect(tenant, user);
    await assert.rejects(restored.recordCollection(tenant, user, "blocked", null, epoch, undefined, "reauth_required"), /epoch/);
    assert.equal((await restored.connectionStatus(tenant, user)).record, null);
  }
});
