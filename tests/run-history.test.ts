import assert from "node:assert/strict";
import test from "node:test";
import { TaskTelemetry, type TaskRunInput } from "../packages/vault/src/task-telemetry.js";
import { buildRunHistory, parseRunHistory } from "../packages/vault/src/run-history.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

const DAY = "2099-01-06";
const owner = JSON.stringify(["app:t", "app:t"]);
const attempt = (attemptId: string, extra: Partial<TaskRunInput> = {}): TaskRunInput => ({
  attemptId, taskType: "study-page", outcome: "success", failureCause: null, route: "generation",
  model: "fixture/model", settledUSD: 0.02, durationMs: 1200, day: DAY, ...extra,
});
const fail = (attemptId: string, failureCause: TaskRunInput["failureCause"], settledUSD: number | null) =>
  attempt(attemptId, { outcome: "failure", failureCause, settledUSD });

function history(runs: TaskRunInput[], counter: { metered: boolean; spentUSD: number; heldUSD: number }) {
  const store = new TaskTelemetry(nodeSqlitePort().sql);
  for (const run of runs) store.record(owner, run);
  const view = buildRunHistory(DAY, store.recent(owner, "2099-01-01", 100), store.dailyRollup(owner, DAY), counter);
  assert.deepEqual(parseRunHistory(JSON.parse(JSON.stringify(view))), view, "the view passes its own wire schema");
  return view;
}

test("a retry that succeeded keeps the failed attempt and its cost in the same logical run", () => {
  const view = history([fail("r1#timeout/2099-01-06", "timeout", 0.01), attempt("r1")], { metered: true, spentUSD: 0.03, heldUSD: 0 });
  assert.equal(view.runs.length, 1);
  const [run] = view.runs;
  assert.equal(run!.outcome, "success");
  assert.deepEqual(run!.attempts.map(a => [a.outcome, a.failureCause, a.reason, a.settledUSD]),
    [["failure", "timeout", "시간 초과", 0.01], ["success", null, null, 0.02]]);
  assert.deepEqual(view.today, { day: DAY, settledUSD: 0.03, heldUSD: 0, unknownCostAttempts: 0, totalUSD: 0.03,
    reconciliation: "reconciled", issues: [] });
});

test("a timeout with no retry is a failed run whose settled cost still counts", () => {
  const view = history([fail("r2", "timeout", 0.004)], { metered: true, spentUSD: 0.004, heldUSD: 0 });
  assert.equal(view.runs[0]!.outcome, "failure");
  assert.equal(view.today.totalUSD, 0.004);
  assert.equal(view.today.reconciliation, "reconciled");
});

test("an unknown outcome shows its held reserve, never zero, and is exposed once the reserve leaves the ledger unattributed", () => {
  const held = history([fail("r3#unknown/2099-01-06", "unknown_outcome", null)], { metered: true, spentUSD: 0, heldUSD: 0.05 });
  assert.equal(held.runs[0]!.attempts[0]!.settledUSD, null);
  assert.equal(held.runs[0]!.attempts[0]!.reason, "결과를 확인하지 못했습니다");
  assert.deepEqual(held.today, { day: DAY, settledUSD: 0, heldUSD: 0.05, unknownCostAttempts: 1, totalUSD: 0.05,
    reconciliation: "reconciled", issues: [] });
  // The counter settled the reservation, but no attempt carries that settlement: shown as unreconciled, not tidied.
  const settled = history([fail("r3#unknown/2099-01-06", "unknown_outcome", null), attempt("r3")],
    { metered: true, spentUSD: 0.06, heldUSD: 0 });
  assert.equal(settled.runs.length, 1);
  assert.deepEqual(settled.runs[0]!.attempts.map(a => a.outcome), ["failure", "success"]);
  assert.deepEqual(settled.today, { day: DAY, settledUSD: 0.02, heldUSD: 0, unknownCostAttempts: 1, totalUSD: null,
    reconciliation: "unreconciled", issues: ["settled_mismatch", "unknown_cost_not_held"] });
});

test("an unmetered day reconciles on recorded costs alone and an empty day is reconciled at zero", () => {
  assert.deepEqual(history([], { metered: false, spentUSD: 0, heldUSD: 0 }).today,
    { day: DAY, settledUSD: 0, heldUSD: 0, unknownCostAttempts: 0, totalUSD: 0, reconciliation: "reconciled", issues: [] });
  const unknown = history([fail("r4", "unknown_outcome", null)], { metered: false, spentUSD: 0, heldUSD: 0 });
  assert.deepEqual(unknown.today.issues, ["unknown_cost_not_held"]);
  assert.equal(unknown.today.totalUSD, null);
});

test("logical runs list newest first and older days stay out of today's total", () => {
  const view = history([attempt("old", { day: "2099-01-05", settledUSD: 0.5 }), attempt("a"), attempt("b")],
    { metered: true, spentUSD: 0.04, heldUSD: 0 });
  assert.deepEqual(view.runs.map(r => r.attempts[0]!.day + "/" + r.attempts.length), [DAY + "/1", DAY + "/1", "2099-01-05/1"]);
  assert.equal(view.today.settledUSD, 0.04);
  assert.equal(view.today.reconciliation, "reconciled");
});

test("the wire schema rejects attempt identifiers and a reconciled day without a total", () => {
  const view = history([attempt("r5")], { metered: true, spentUSD: 0.02, heldUSD: 0 });
  const leaked = JSON.parse(JSON.stringify(view));
  leaked.runs[0].attempts[0].attemptId = "r5";
  assert.equal(parseRunHistory(leaked), null);
  assert.equal(parseRunHistory({ ...view, today: { ...view.today, totalUSD: null } }), null);
});

test("TF01.3: each logical run says what started it: the student, or a collection round", () => {
  const view = history([attempt("draft-1", { taskType: "assignment-draft" }), attempt("study-1", { taskType: "study-page" }),
    attempt("media-1", { taskType: "lecture-media" })], { metered: true, spentUSD: 0.06, heldUSD: 0 });
  assert.deepEqual(view.runs.map(r => [r.taskType, r.trigger]),
    [["lecture-media", "collection"], ["study-page", "collection"], ["assignment-draft", "student"]]);
});
