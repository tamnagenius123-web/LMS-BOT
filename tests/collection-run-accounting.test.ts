import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { linkPaidRequests, linkPaidRun, paidReceiptRow, paidRequestStates } from "../packages/vault/src/paid-request-links.js";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.js";

// TF01.3: a collection study run reuses the same model request ids across its attempts (they are the paid counter's
// replay key, so a retry replays rather than pays twice) and they are never re-keyed. The ledger joins a run's receipts
// through a run link beside them, per Korean day: the attempt on day D claims every receipt of that run's requests
// opened on day D ("<runKey>/*@D"), and no attempt guesses a share of another day's receipts.
const owner = { tenantId: "app:fixture", userId: "app:fixture" }, tenant = taskRunTenant(owner);
const RUN = "study-round:" + "a".repeat(64);

function world() {
  const ledger = nodeSqlitePort(), runsDb = nodeSqlitePort();
  let day = "2099-01-06";
  const counter = new SqlitePaidCounter(ledger.sql, owner.tenantId, () => day, { capUSD: 5, subBudgetsUSD: { generation: 5 } });
  const runs = new TaskTelemetry(runsDb.sql);
  let sent = 0;
  /** One model call as the secret DO makes it: the model request id is a plain hash (unchanged) and the call is a
   * keyed paid attempt, so the same id replays instead of paying again. */
  async function call(requestId: string, outcome: "unknown" | number) {
    const before = paidReceiptRow(ledger.sql, owner.tenantId);
    await counter.runRoutedAttempt({ route: "generation", attemptId: "generation:" + requestId, requestDigest: "d:" + requestId }, 0.05,
      async () => {
        sent += 1;
        if (outcome === "unknown") throw new ModelFault("provider_failed", "transport outcome unknown");
        return { value: null, accountedUSD: outcome };
      }).catch(() => undefined);
    linkPaidRequests(ledger.sql, owner.tenantId, requestId, before);
    linkPaidRun(ledger.sql, owner.tenantId, RUN, requestId);
  }
  const record = (attemptId: string, o: { outcome: "success" | "failure"; settledUSD: number | null }) => runs.record(tenant, {
    attemptId, taskType: "study-page", outcome: o.outcome, failureCause: o.outcome === "failure" ? "unknown_outcome" : null,
    route: null, model: null, settledUSD: o.settledUSD, durationMs: 5, day, logicalRun: RUN, paidRequests: [RUN + "/*@" + day] });
  const reconcile = () => paidRequestStates(ledger.sql, owner.tenantId, runs.pendingRequests(tenant, "2099-01-01"))
    .map(s => runs.recordSettlement(tenant, s));
  const costs = () => runs.recent(tenant, "2099-01-01", 10).map(a => [a.attemptId, a.settledUSD, a.heldUSD]);
  return { ledgerSql: ledger.sql, counter, runs, call, record, reconcile, costs, setDay: (d: string) => { day = d; }, sent: () => sent };
}

test("an unknown study attempt holds its day's receipts, then reconciles; a next-day success claims only its own day", async () => {
  const w = world();
  await w.call("a".repeat(64), 0.01);
  await w.call("b".repeat(64), "unknown");
  w.record(RUN + "#unknown/2099-01-06", { outcome: "failure", settledUSD: null });
  w.reconcile();
  assert.deepEqual(w.costs(), [[RUN + "#unknown/2099-01-06", null, 0.05]], "held at the open receipt's full bound, never zero");
  w.counter.settleReceipt(w.counter.receipts().find(r => r.status === "unknown")!.reservationId, 0.03);
  w.reconcile();
  assert.deepEqual(w.costs(), [[RUN + "#unknown/2099-01-06", 0.04, 0]], "both of that day's receipts: 0.01 + 0.03");
  w.setDay("2099-01-07");
  await w.call("c".repeat(64), 0.02);
  w.record(RUN, { outcome: "success", settledUSD: 0.02 });
  w.reconcile();
  assert.deepEqual(w.costs(), [[RUN + "#unknown/2099-01-06", 0.04, 0], [RUN, 0.02, 0]], "no receipt is counted twice");
  assert.deepEqual(w.runs.dailyRollup(tenant, "2099-01-07").settledUSD, 0.02);
});

test("a second attempt of the same run on the same day shares the day's claim instead of failing to record", async () => {
  const w = world();
  await w.call("a".repeat(64), "unknown");
  w.record(RUN + "#unknown/2099-01-06", { outcome: "failure", settledUSD: null });
  assert.equal(w.record(RUN + "#wait/2099-01-06", { outcome: "failure", settledUSD: 0 }), "recorded");
  assert.throws(() => w.runs.record(tenant, { attemptId: "other", taskType: "study-page", outcome: "success", failureCause: null,
    route: null, model: null, settledUSD: 0, durationMs: 1, day: "2099-01-06", logicalRun: "study-round:other",
    paidRequests: [RUN + "/*@2099-01-06"] }), /request already belongs to another attempt/, "another run can never claim it");
});

test("a run resumed on a later day replays its earlier model request ids: one model call, one charge", async () => {
  const w = world();
  await w.call("a".repeat(64), 0.02);
  w.record(RUN + "#unknown/2099-01-06", { outcome: "failure", settledUSD: null });
  w.setDay("2099-01-07");
  await w.call("a".repeat(64), 0.02); // the same request id, resumed: the counter replays it
  assert.equal(w.sent(), 1, "the model is called once");
  assert.equal(w.counter.receipts().length, 1, "and charged once");
  w.reconcile();
  assert.deepEqual(w.costs(), [[RUN + "#unknown/2099-01-06", 0.02, 0]], "the one receipt belongs to the attempt that opened it");
  assert.deepEqual(paidRequestStates(w.ledgerSql, owner.tenantId, [RUN + "/*@2099-01-07"]), [], "day two opened no receipt of this run");
});
