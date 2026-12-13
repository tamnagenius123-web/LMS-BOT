import assert from "node:assert/strict";
import test from "node:test";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { TaskScheduleStore } from "../workers/gateway/src/durable/task-schedule-store.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { handleStudentTasks, trackStudentProposal } from "../workers/gateway/src/student-tasks.js";
import type { ModelPort, ModelRequest } from "../packages/contracts/src/model.js";

const owner = { tenantId: "t", userId: "a" }, taskId = "a".repeat(64);
const model: ModelPort = { async generate(r) {
  return { provider: "openai", model: "synthetic", effort: r.effort, text: "private proposal sentence",
    receipt: { providerRequestId: r.requestId, inputTokens: 2, outputTokens: 3,
      accounting: "conservative-upper-bound", accountedUSD: 0.0125 } };
} };
const request = (task: ModelRequest["task"]): ModelRequest => ({
  tenantId: owner.tenantId, task, requestId: "fake", effort: "medium",
  instructions: "private instructions", input: "private source body", maxOutputTokens: 100,
});

test("two paid stages produce two durable receipts scoped to tenant and user, without proposal or original text", async () => {
  const { sql } = nodeSqlitePort(), store = new TaskScheduleStore(sql);
  await trackStudentProposal(store, owner, taskId, "board-quiz", model, async tracked => {
    await tracked.generate(request("summary-notes"));
    assert.equal(store.studentTasks(owner)[0]!.outcome, "incomplete");
    await tracked.generate(request("exam-prep"));
    assert.equal(store.studentTasks(owner)[0]!.completed, 1);
  });
  const restored = new TaskScheduleStore(sql).studentTasks(owner)[0]!;
  assert.equal(restored.outcome, "succeeded"); assert.equal(restored.completed, 2);
  assert.equal(restored.costUSD, 0.025);
  assert.deepEqual(restored.receipts.map(r => r.stageId), ["summary-notes","exam-prep"]);
  assert.deepEqual(store.studentTasks({ ...owner, userId: "b" }), []);
  assert.deepEqual(store.studentTasks({ ...owner, tenantId: "other" }), []);
  assert.doesNotMatch(JSON.stringify(sql.rows("SELECT * FROM student_proposal_tasks")), /private |instructions|source body/);
  await assert.rejects(trackStudentProposal(store, owner, taskId, "board-quiz", model, async () => {}));
});

test("unknown paid outcome is incomplete with an unknown cost, returned receipt followed by invalid output records actual cost", async () => {
  const { sql } = nodeSqlitePort(), store = new TaskScheduleStore(sql);
  await assert.rejects(trackStudentProposal(store, owner, taskId, "note-summary",
    { async generate() { throw Error("private provider error"); } }, tracked => tracked.generate(request("summary-notes"))));
  assert.equal(store.studentTasks(owner)[0]!.costUSD, null);
  assert.equal(store.studentTasks(owner)[0]!.outcome, "incomplete");
  await assert.rejects(trackStudentProposal(store, owner, "b".repeat(64), "note-summary", model, async tracked => {
    await tracked.generate(request("summary-notes")); throw Error("invalid output");
  }));
  const failed = store.studentTasks(owner)[0]!;
  assert.equal(failed.costUSD, 0.0125); assert.equal(failed.outcome, "failed");
});

test("tasks GET rejects missing or mismatched authority and rechecks the session after the durable read", async t => {
  const f = authorityFixture(); t.after(f.close);
  const origin = "https://gateway.fixture.invalid", cookie = "__Host-lms-session=" + "a".repeat(43);
  const req = (headers: Record<string, string>, query = "") => new Request(origin + "/api/student/tasks" + query, { headers });
  const tenant = "app:" + "a".repeat(32);
  let reads = 0, revokeAfterRead = false;
  const env = { ...f.env, APP_SESSIONS: { async readSession() {
    reads++;
    return revokeAfterRead && reads > 1 ? null : { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
      enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } } };
  assert.equal((await handleStudentTasks(req({}), env)).status, 401);
  assert.equal((await handleStudentTasks(req({cookie, origin: "https://other.invalid"}), env)).status, 403);
  assert.equal((await handleStudentTasks(req({cookie, "sec-fetch-site": "cross-site"}), env)).status, 403);
  assert.equal((await handleStudentTasks(req({cookie}, "?userId=other"), env)).status, 400);
  const result = await handleStudentTasks(req({cookie}), env);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await result.json(), {tasks: [], generationReady: false});
  reads = 0; revokeAfterRead = true;
  const revoked = await handleStudentTasks(req({cookie}), env);
  assert.equal(revoked.status, 403); assert.deepEqual(await revoked.json(), {});
});
