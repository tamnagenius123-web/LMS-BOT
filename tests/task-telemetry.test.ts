import assert from "node:assert/strict";
import test from "node:test";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { TaskTelemetry, type TaskRunInput } from "../packages/vault/src/task-telemetry.js";

const success: TaskRunInput = {
  attemptId: "a1", taskType: "study-unit", outcome: "success", failureCause: null,
  route: "generation", model: "terra", settledUSD: 0.02, durationMs: 400, day: "2026-11-30",
};
const unknown: TaskRunInput = {
  attemptId: "a2", taskType: "study-unit", outcome: "failure", failureCause: "unknown_outcome",
  route: "speech", model: "mai-transcribe-2", settledUSD: 0.018, durationMs: 30000, day: "2026-11-30",
};

function open() {
  return new TaskTelemetry(nodeSqlitePort().sql);
}

test("a repeated attempt is stored once, and another tenant cannot read it", () => {
  const store = open();
  assert.equal(store.record("tenant-a", success), "recorded");
  assert.equal(store.record("tenant-a", success), "already-recorded");
  assert.throws(() => store.record("tenant-a", { ...success, settledUSD: 1 }), /conflicting/);
  store.record("tenant-b", { ...unknown, attemptId: "b1" });
  assert.deepEqual(store.history("tenant-a").map(run => run.attemptId), ["a1"]);
  assert.equal(store.history("tenant-a")[0]?.reason, null);
});

test("an unknown outcome keeps its settled cost and the student sees a reason", () => {
  const store = open();
  store.record("tenant-a", success);
  store.record("tenant-a", unknown);
  const row = store.history("tenant-a").find(run => run.attemptId === "a2");
  assert.equal(row?.reason, "결과를 확인하지 못했습니다");
  assert.equal(row?.settledUSD, 0.018);
  const rollup = store.dailyRollup("tenant-a", "2026-11-30");
  assert.equal(rollup.runs, 2);
  assert.equal(rollup.failures, 1);
  assert.equal(rollup.byCause.unknown_outcome, 1);
  assert.equal(Number(rollup.settledUSD.toFixed(3)), 0.038);
});

test("a success cannot carry a failure cause, and the operator rollup has no tenant id", () => {
  const store = open();
  assert.throws(() => store.record("tenant-a", { ...success, failureCause: "timeout" }), /no failure cause/);
  store.record("tenant-a", unknown);
  store.record("tenant-b", { ...unknown, attemptId: "b2", failureCause: "timeout" });
  const operator = store.operatorRollup("2026-11-30");
  assert.equal(operator.failures, 2);
  assert.equal(operator.byCause.timeout, 1);
  assert.equal(operator.byCause.unknown_outcome, 1);
  assert.equal(JSON.stringify(operator).includes("tenant"), false);
});
