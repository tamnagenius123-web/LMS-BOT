import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import { ExplicitFeedback } from "../packages/vault/src/explicit-feedback.js";
import { FeedbackInbox } from "../packages/vault/src/feedback-inbox.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { linkPaidRequests, paidReceiptRow, paidRequestStates } from "../packages/vault/src/paid-request-links.js";
import { buildRunHistory } from "../packages/vault/src/run-history.js";
import { TaskTelemetry, taskRunTenant, type TaskRunInput } from "../packages/vault/src/task-telemetry.js";

// TF01.2 RunAccountingGate regression sequences. The student ledger (secret DO) and the run recorder (runtime DO)
// are separate stores joined only through the model request id; settlement reaches runs as append-only events.
const DAY = "2099-01-06";
const owner = { tenantId: "app:fixture", userId: "app:fixture" };
const tenant = taskRunTenant(owner);

function world() {
  const ledgerDb = nodeSqlitePort(), runsDb = nodeSqlitePort();
  const counter = new SqlitePaidCounter(ledgerDb.sql, owner.tenantId, () => DAY, { capUSD: 1, subBudgetsUSD: { generation: 1 },
    now: () => Date.parse(DAY + "T01:00:00Z") }); // frozen: every receipt opens in the same millisecond
  const runs = new TaskTelemetry(runsDb.sql);
  /** One paid model call under `requestId`, linked in the ledger to the receipt it opened (fakes; no provider). */
  async function paid(requestId: string, outcome: { settle: number } | "unknown" | "unsent", bound = 0.05) {
    const before = paidReceiptRow(ledgerDb.sql, owner.tenantId);
    try {
      if (outcome === "unsent") {
        await counter.runAuthorizedRoutedAttempt({ route: "generation", attemptId: "a:" + requestId, requestDigest: "d:" + requestId },
          bound, async () => false, async () => { throw new Error("never sent"); });
      } else {
        await counter.run(bound, async () => {
          if (outcome === "unknown") throw new ModelFault("provider_failed", "transport outcome unknown");
          return { value: null, accountedUSD: outcome.settle };
        });
      }
    } catch { /* the route records the failed attempt */ }
    finally { linkPaidRequests(ledgerDb.sql, owner.tenantId, requestId, before); }
  }
  const record = (attemptId: string, o: Partial<TaskRunInput>) => runs.record(tenant, { attemptId, taskType: "assignment-draft",
    outcome: "success", failureCause: null, route: "generation", model: "fixture/model", settledUSD: null, durationMs: 10, day: DAY, ...o });
  /** The read-time reconciliation: the ledger's state for every unsettled linked request, appended as events. */
  const reconcile = () => paidRequestStates(ledgerDb.sql, owner.tenantId, runs.pendingRequests(tenant, DAY))
    .map(state => runs.recordSettlement(tenant, state));
  const view = () => {
    const usage = counter.receipts(DAY);
    const held = usage.filter(r => r.status === "reserved" || r.status === "unknown").reduce((n, r) => n + r.boundUSD, 0);
    const spent = usage.filter(r => r.status === "settled" || r.status === "overrun").reduce((n, r) => n + (r.accountedUSD ?? 0), 0);
    return buildRunHistory(DAY, runs.recent(tenant, DAY, 100), runs.dailyRollup(tenant, DAY), { metered: true, spentUSD: spent, heldUSD: held });
  };
  // Receipts share a millisecond under a frozen (or fast) clock, so pick the open one by state, never by position.
  const held = () => { const open = counter.receipts(DAY).filter(r => r.status === "unknown"); assert.equal(open.length, 1); return open[0]!; };
  return { counter, runs, paid, record, reconcile, view, runsDb, held };
}

test("success: the settled receipt joins its attempt and the day reconciles", async () => {
  const w = world();
  await w.paid("q1", { settle: 0.02 });
  w.record("assignment-draft:d1", { settledUSD: 0.02, logicalRun: "draft-request:r1", paidRequests: ["q1"] });
  assert.deepEqual(w.reconcile(), ["recorded"]);
  const v = w.view();
  assert.deepEqual(v.runs[0]!.attempts.map(a => [a.outcome, a.settledUSD, a.heldUSD]), [["success", 0.02, 0]]);
  assert.deepEqual([v.today.reconciliation, v.today.totalUSD], ["reconciled", 0.02]);
});

test("retry-success: one logical run keeps the failed attempt, its held reserve and later its settled cost", async () => {
  const w = world();
  await w.paid("q1", "unknown");
  w.record("draft-attempt:r1", { outcome: "failure", failureCause: "timeout", logicalRun: "draft-request:r1", paidRequests: ["q1"] });
  await w.paid("q2", { settle: 0.02 });
  w.record("assignment-draft:d1", { settledUSD: 0.02, logicalRun: "draft-request:r1", paidRequests: ["q2"] });
  w.reconcile();
  let v = w.view();
  assert.equal(v.runs.length, 1, "two attempt ids, one logical run");
  assert.equal(v.runs[0]!.outcome, "success");
  assert.deepEqual(v.runs[0]!.attempts.map(a => [a.outcome, a.settledUSD, a.heldUSD]), [["failure", null, 0.05], ["success", 0.02, 0]]);
  assert.deepEqual([v.today.settledUSD, v.today.heldUSD, v.today.totalUSD], [0.02, 0.05, 0.07]);
  w.counter.settleReceipt(w.held().reservationId, 0.01); // the still-unknown q1, by state (see held())
  w.reconcile();
  v = w.view();
  assert.deepEqual(v.runs[0]!.attempts.map(a => [a.settledUSD, a.heldUSD]), [[0.01, 0], [0.02, 0]]);
  assert.deepEqual([v.today.reconciliation, v.today.settledUSD, v.today.heldUSD, v.today.totalUSD], ["reconciled", 0.03, 0, 0.03]);
});

test("timeout: an unknown paid outcome stays held at its full bound, never zero and never settled", async () => {
  const w = world();
  await w.paid("q1", "unknown", 0.08);
  w.record("draft-attempt:r2", { outcome: "failure", failureCause: "timeout", logicalRun: "draft-request:r2", paidRequests: ["q1"] });
  w.reconcile();
  const v = w.view();
  assert.deepEqual(v.runs[0]!.attempts.map(a => [a.settledUSD, a.heldUSD, a.reason]), [[null, 0.08, "시간 초과"]]);
  assert.deepEqual(v.today, { day: DAY, settledUSD: 0, heldUSD: 0.08, unknownCostAttempts: 1, totalUSD: 0.08,
    reconciliation: "reconciled", issues: [] });
});

test("unknown then reconciled: settlement appends an event, is idempotent and refuses a conflicting duplicate", async () => {
  const w = world();
  await w.paid("q1", "unknown");
  w.record("draft-attempt:r3", { outcome: "failure", failureCause: "unknown_outcome", logicalRun: "draft-request:r3", paidRequests: ["q1"] });
  assert.deepEqual(w.reconcile(), ["recorded"]);
  assert.deepEqual(w.reconcile(), ["already-recorded"], "an unchanged hold is not appended twice");
  w.counter.settleReceipt(w.held().reservationId, 0.04);
  assert.deepEqual(w.reconcile(), ["recorded"]);
  assert.deepEqual(w.reconcile(), [], "a settled request is no longer pending");
  const v = w.view();
  assert.deepEqual(v.runs[0]!.attempts.map(a => [a.outcome, a.failureCause, a.settledUSD, a.heldUSD]),
    [["failure", "unknown_outcome", 0.04, 0]], "the outcome stays honest; only its cost is now known");
  assert.deepEqual([v.today.reconciliation, v.today.unknownCostAttempts, v.today.totalUSD], ["reconciled", 0, 0.04]);
  // Append-only: the earlier hold is still on record beside the settlement.
  assert.deepEqual(w.runsDb.sql.rows("SELECT state, usd FROM task_run_settlements ORDER BY rowid").map(r => [r.state, r.usd]),
    [["held", 0.05], ["settled", 0.04]]);
  assert.throws(() => w.runs.recordSettlement(tenant, { requestId: "q1", state: "settled", usd: 0.03 }), /duplicate settlement/);
});

test("user abort: an attempt the counter proved unsent settles at zero and is shown as a known zero cost", async () => {
  const w = world();
  await w.paid("q1", "unsent");
  w.record("draft-attempt:r4", { outcome: "failure", failureCause: "user_abort", logicalRun: "draft-request:r4", paidRequests: ["q1"] });
  w.reconcile();
  const v = w.view();
  assert.deepEqual(v.runs[0]!.attempts.map(a => [a.reason, a.settledUSD, a.heldUSD]), [["사용자가 멈췄습니다", 0, 0]]);
  assert.deepEqual([v.today.reconciliation, v.today.totalUSD], ["reconciled", 0]);
});

test("technically successful with negative feedback: the rating never turns the run into a failure", async () => {
  const w = world();
  await w.paid("q1", { settle: 0.02 });
  w.record("assignment-draft:d5", { settledUSD: 0.02, logicalRun: "draft-request:r5", paidRequests: ["q1"] });
  const now = () => Date.parse(DAY + "T01:00:00Z");
  new FeedbackInbox(w.runsDb.sql, now);
  const feedback = new ExplicitFeedback(w.runsDb.sql, (who, runId) => w.runs.run(taskRunTenant(who), runId), now);
  assert.equal(feedback.submitRating(owner, { requestId: "00000000-0000-4000-8000-000000000001", runId: "assignment-draft:d5",
    rating: "down", reasons: ["inaccurate"], freeText: null, purposeContext: null, inputFormat: "none" }), "stored");
  w.reconcile();
  const v = w.view();
  assert.deepEqual([v.runs[0]!.outcome, v.runs[0]!.attempts[0]!.failureCause], ["success", null]);
  assert.deepEqual([w.runs.dailyRollup(tenant, DAY).failures, v.today.totalUSD], [0, 0.02]);
});

test("a request id links to exactly one attempt, and a ledger link is never rewritten", async () => {
  const w = world();
  w.record("a1", { paidRequests: ["q1"] });
  assert.throws(() => w.record("a2", { paidRequests: ["q1"] }), /request already belongs to another attempt/);
  await w.paid("q9", { settle: 0.01 });
  const { sql } = nodeSqlitePort();
  assert.deepEqual(paidRequestStates(sql, owner.tenantId, ["q9"]), [], "an empty ledger knows no request");
});
