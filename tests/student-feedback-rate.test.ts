import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.js";
import { doSqlPort, type DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";
import { handleStudentFeedback } from "../workers/gateway/src/student-feedback.js";

// TF02 end to end through the student route and the user runtime DO:
// rate and bug submissions attach the recorded run's context, refuse any
// raw-input field, replay safely, and stay erasable by the FB02 reset.
const owner = { tenantId: "fixture-campus", userId: "fixture-student" };
const peer = { ...owner, userId: "fixture-peer" };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function storage(): DoStorageLike {
  const db = new DatabaseSync(":memory:");
  return {
    sql: { exec(query: string, ...params: (string | number | null)[]) {
      const stmt = db.prepare(query);
      if (stmt.columns().length > 0) { const rows = (stmt.all(...params) as Record<string, unknown>[]).map(r => ({ ...r })); return { toArray: () => rows }; }
      stmt.run(...params); return { toArray: () => [] };
    } },
    transactionSync<T>(operation: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try { const value = operation(); db.exec("COMMIT"); return value; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
}

function harness() {
  const state = { storage: storage() };
  const runtime = new UserRuntimeDO(state);
  new TaskTelemetry(doSqlPort(state.storage)).record(taskRunTenant(owner), { attemptId: "run-1", taskType: "study-page",
    outcome: "success", failureCause: null, route: "ssu-baze", model: "gpt-6.1-terra", settledUSD: 0.01, durationMs: 900, day: "2026-12-13" });
  let actor = owner;
  const sessions = { async readSession() {
    return { ...actor, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } };
  const call = async (body: unknown) => {
    const response = await handleStudentFeedback(new Request("https://fixture.invalid/feedback", {
      method: "POST", body: JSON.stringify(body),
      headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) },
    }), sessions, (who, command) => runtime.studentFeedback(who, command));
    return { status: response.status, value: await response.json() as Record<string, unknown> | null };
  };
  return { call, as: (who: typeof owner) => { actor = who; }, state };
}

const rating = { requestId: id(1), runId: "run-1", rating: "down", reasons: ["length"], freeText: "너무 길어요",
  purposeContext: "presentation", inputFormat: "pptx" };

test("a student rates a recorded run through the route, and a replay is idempotent", async () => {
  const { call } = harness();
  assert.deepEqual(await call({ kind: "rate", submission: rating }), { status: 200, value: { result: "stored" } });
  assert.deepEqual(await call({ kind: "rate", submission: rating }), { status: 200, value: { result: "duplicate" } });
  assert.equal((await call({ kind: "rate", submission: { ...rating, rating: "up" } })).status, 409);
  const bug = { requestId: id(2), runId: "run-1", description: "슬라이드가 비어요", inputFormat: "pptx" };
  assert.deepEqual(await call({ kind: "bug", submission: bug }), { status: 200, value: { result: "stored" } });
  const listed = await call({ kind: "list" });
  assert.equal(listed.status, 200);
  const records = (listed.value as { records: { runContext: unknown }[] }).records;
  assert.equal(records.length, 2);
  assert.deepEqual(records[0]!.runContext, { runId: "run-1", taskType: "study-page", route: "ssu-baze", model: "gpt-6.1-terra", inputFormat: "pptx" });
});

test("the route refuses raw input, transcripts and notice bodies", async () => {
  const { call, state } = harness();
  for (const extra of [{ rawInput: "원문" }, { transcript: "전사" }, { noticeBody: "공지" }]) {
    assert.equal((await call({ kind: "bug", submission: { requestId: id(3), runId: "run-1", description: "x", inputFormat: "text", ...extra } })).status, 400);
    assert.equal((await call({ kind: "rate", submission: rating, ...extra })).status, 400);
  }
  const dump = JSON.stringify(doSqlPort(state.storage).rows("SELECT * FROM user_feedback"));
  for (const word of ["원문", "전사", "공지"]) assert.ok(!dump.includes(word));
});

test("another student's run id is refused and its context is not readable", async () => {
  const { call, as } = harness();
  as(peer);
  const refused = await call({ kind: "rate", submission: { ...rating, requestId: id(4) } });
  assert.equal(refused.status, 403);
  assert.ok(!JSON.stringify(refused.value).includes("study-page"));
  assert.deepEqual((await call({ kind: "list" })).value, { records: [] });
});

test("FB02 reset through the route erases the explicit feedback", async () => {
  const { call } = harness();
  await call({ kind: "rate", submission: rating });
  const status = (await call({ kind: "status" })).value as { binding: string; generation: number };
  const reset = await call({ kind: "reset", binding: status.binding, generation: status.generation });
  assert.equal(reset.status, 200);
  assert.equal((reset.value as { deleted: number }).deleted, 1);
  assert.deepEqual((await call({ kind: "list" })).value, { records: [] });
  assert.equal((await call({ kind: "rate", submission: rating })).status, 403);
});
