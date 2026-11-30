import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";
import type { DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";

// BE07, store slice: the student connection inside the user's runtime
// object. The LMS credential is sealed through the U18 vault under a
// synthetic master key; the record beside it carries only nonsecret
// outcomes. The fixture password is synthetic, and the suite asserts it
// never rests in plaintext anywhere in the object's database.

const MASTER_KEY = Buffer.from(new Uint8Array(32).fill(11)).toString("base64");
const PASSWORD = "fixture-password-not-a-real-one";
const TENANT = "ssu";
const USER = "fixture-student";

function fakeStorage(): { storage: DoStorageLike; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  const storage: DoStorageLike = {
    sql: {
      exec(query: string, ...params: (string | number | null)[]) {
        const stmt = db.prepare(query);
        if (stmt.columns().length > 0) {
          const rows = (stmt.all(...params) as Record<string, unknown>[]).map((row) => ({ ...row }));
          return { toArray: () => rows };
        }
        stmt.run(...params);
        return { toArray: () => [] as Record<string, unknown>[] };
      },
    },
    transactionSync<T>(operation: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = operation();
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { storage, db };
}

function runtime(env: Record<string, string | undefined> = { LMS_BOT_MASTER_KEY: MASTER_KEY }) {
  const { storage, db } = fakeStorage();
  return { runtime: new UserRuntimeDO({ storage }, env), db };
}

test("seal then status: sealed, the submitted loginId, and a fresh record", async () => {
  const { runtime: rt } = runtime();
  await rt.studentSealCredential(TENANT, USER, { loginId: USER, password: PASSWORD });
  const state = await rt.studentConnectionStatus(TENANT, USER);
  assert.equal(state.sealed, true);
  assert.equal(state.loginId, USER);
  assert.equal(state.record?.verificationStatus, "unavailable");
  assert.equal(state.record?.verificationReason, null);
  assert.equal(state.record?.collectionStatus, "not_started");
});

test("the password never rests in plaintext in the object's database", async () => {
  const { runtime: rt, db } = runtime();
  await rt.studentSealCredential(TENANT, USER, { loginId: USER, password: PASSWORD });
  const envelopes = db.prepare("SELECT envelope FROM credential_secrets").all() as { envelope: string }[];
  assert.equal(envelopes.length, 1);
  assert.ok(!envelopes[0]!.envelope.includes(PASSWORD));
  const records = db.prepare("SELECT * FROM student_connections").all() as Record<string, unknown>[];
  assert.equal(records.length, 1);
  assert.ok(!JSON.stringify(records[0]).includes(PASSWORD));
});

test("sealing without a deployment master key fails closed", async () => {
  const { runtime: rt } = runtime({});
  await assert.rejects(
    () => rt.studentSealCredential(TENANT, USER, { loginId: USER, password: PASSWORD }),
    /master key variable is not set/);
  const state = await rt.studentConnectionStatus(TENANT, USER).catch(() => null);
  assert.equal(state, null, "status read also fails closed without the key");
});

test("verification and collection outcomes record independently, with reasons bounded", async () => {
  const { runtime: rt } = runtime();
  await rt.studentSealCredential(TENANT, USER, { loginId: USER, password: PASSWORD });
  await rt.studentRecordVerification(TENANT, USER, "needs_user_action", "학교 페이지에서 멈췄어요.");
  let state = await rt.studentConnectionStatus(TENANT, USER);
  assert.equal(state.record?.verificationStatus, "needs_user_action");
  assert.equal(state.record?.collectionStatus, "not_started");
  const longReason = "x".repeat(600);
  await rt.studentRecordCollection(TENANT, USER, "blocked", longReason);
  state = await rt.studentConnectionStatus(TENANT, USER);
  assert.equal(state.record?.collectionStatus, "blocked");
  assert.equal(state.record?.collectionReason?.length, 500);
  assert.equal(state.record?.verificationStatus, "needs_user_action", "collection writes keep the verification outcome");
});

test("revoke drops the material but keeps the record; disconnect drops both", async () => {
  const { runtime: rt } = runtime();
  await rt.studentSealCredential(TENANT, USER, { loginId: USER, password: PASSWORD });
  await rt.studentRecordVerification(TENANT, USER, "rejected", "비밀번호가 올바르지 않습니다.");
  assert.equal(await rt.studentRevokeCredential(TENANT, USER), true);
  let state = await rt.studentConnectionStatus(TENANT, USER);
  assert.equal(state.sealed, false);
  assert.equal(state.loginId, null);
  assert.equal(state.record?.verificationStatus, "rejected");
  assert.equal(await rt.studentDisconnect(TENANT, USER), true);
  state = await rt.studentConnectionStatus(TENANT, USER);
  assert.equal(state.record, null);
  assert.equal(await rt.studentDisconnect(TENANT, USER), false);
});

test("re-sealing replaces the credential and resets the outcomes", async () => {
  const { runtime: rt } = runtime();
  await rt.studentSealCredential(TENANT, USER, { loginId: USER, password: PASSWORD });
  await rt.studentRecordVerification(TENANT, USER, "rejected", "이전 자격증명 거절");
  await rt.studentSealCredential(TENANT, USER, { loginId: USER, password: "second-fixture-password" });
  const state = await rt.studentConnectionStatus(TENANT, USER);
  assert.equal(state.sealed, true);
  assert.equal(state.record?.verificationStatus, "unavailable");
  assert.equal(state.record?.verificationReason, null);
});

test("deleteSession ends a stored app session", async () => {
  const { runtime: rt } = runtime();
  const digest = "a".repeat(64);
  await rt.putSession(digest, { tenantId: TENANT, userId: USER });
  assert.deepEqual(await rt.readSession(digest), { tenantId: TENANT, userId: USER });
  await rt.deleteSession(digest);
  assert.equal(await rt.readSession(digest), null);
});
