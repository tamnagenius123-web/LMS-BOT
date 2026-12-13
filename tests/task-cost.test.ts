import assert from "node:assert/strict";
import test from "node:test";
import {
  COST_ESTIMATOR_POLICY, costPredictionErrors, estimateTaskCost,
  type CostEstimateKey, type CostEstimatorPolicy, type TaskCostObservation,
} from "../packages/contracts/src/task-cost.js";
import { costObservationFromReceipt, type CostDispatchRecord } from "../packages/providers/src/task-cost-receipts.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

// MR05 — expected cost per accepted completion, fed by BK04 settled receipts. Synthetic observations.
const key: CostEstimateKey = { taskType: "essay-draft", subShape: null, modelId: "glm-5.3-flash", route: "ssu-baze", effort: "high" };
let n = 0;
const obs = (completionId: string, settledUSD: number, outcome: TaskCostObservation["outcome"], o: Partial<TaskCostObservation> = {}): TaskCostObservation => ({
  ...key, reservationId: `r${++n}`, completionId, attempt: 1, tokens: { input: 1000, output: 200, cacheRead: 100, cacheWrite: 0 },
  settledUSD, native: null, outcome, priceRevision: "p1", settledDay: "2026-12-13", ...o,
});
const small: CostEstimatorPolicy = { ...COST_ESTIMATOR_POLICY, revision: "t", minAcceptedCompletions: 3, upperQuantile: 0.9 };

test("cost is per accepted completion: retries and failed completions are charged to the accepted ones", () => {
  const history = [
    obs("a", 0.010, "accepted"),
    obs("b", 0.010, "retried"), obs("b", 0.012, "accepted", { attempt: 2 }),
    obs("c", 0.010, "accepted"),
    obs("d", 0.008, "failed"), // a completion that never got accepted still cost money
    obs("open", 0.5, "retried"), // still mid-retry: not closed, not evidence yet
  ];
  const e = estimateTaskCost(history, key, [], small);
  assert.equal(e.status, "estimated");
  if (e.status !== "estimated") return;
  assert.deepEqual([e.acceptedCompletions, e.closedCompletions], [3, 4]);
  assert.equal(e.meanUSD, Math.round((0.05 / 3) * 1e9) / 1e9); // 0.050 settled over 3 accepted completions
  // upper quantile of accepted completion cost (0.022) scaled by the failure overhead (0.050 / 0.042)
  assert.equal(e.upperBoundUSD, Math.round(0.022 * (0.05 / 0.042) * 1e9) / 1e9);
  assert.ok(e.upperBoundUSD >= e.meanUSD, "admission uses the conservative bound, not the mean");
  assert.equal(e.meanAttempts, Math.round(5 / 3 * 1e9) / 1e9);
  assert.deepEqual(e.meanTokens, { input: Math.round(5000 / 3 * 1e9) / 1e9, output: Math.round(1000 / 3 * 1e9) / 1e9,
    cacheRead: Math.round(500 / 3 * 1e9) / 1e9, cacheWrite: 0 });
});

test("too few accepted completions is no estimate; other keys and duplicate receipts are not counted", () => {
  const history = [obs("a", 0.01, "accepted"), obs("b", 0.01, "accepted"), obs("x", 9, "accepted", { effort: "medium" }),
    obs("y", 9, "accepted", { modelId: "deepseek-v4.1-flash" }), obs("z", 9, "accepted", { taskType: "study-page" })];
  const dup = { ...history[0]!, completionId: "a-again" }; // same BK04 receipt replayed
  assert.deepEqual(estimateTaskCost([...history, dup], key, [], small),
    { status: "insufficient", key, policyRevision: "t", acceptedCompletions: 2, required: 3 });
  assert.equal(estimateTaskCost([], key).status, "insufficient", "no receipt history, no estimate");
});

test("underestimation beyond tolerance marks the estimate stale; predictions from another policy revision are ignored", () => {
  const history = ["a", "b", "c", "d"].map(id => obs(id, 0.02, "accepted"));
  const low = history.map(o => ({ completionId: o.completionId, predictedUSD: 0.01, policyRevision: "t" }));
  const errors = costPredictionErrors(low, history, key, small);
  assert.deepEqual(errors, { compared: 4, meanAbsoluteErrorUSD: 0.01, underestimated: 4, underestimationRate: 1, stale: true });
  assert.equal(estimateTaskCost(history, key, low, small).status, "stale");
  const other = low.map(p => ({ ...p, policyRevision: "old" }));
  assert.equal(estimateTaskCost(history, key, other, small).status, "estimated");
  const good = history.map(o => ({ completionId: o.completionId, predictedUSD: 0.03, policyRevision: "t" }));
  assert.equal(costPredictionErrors(good, history, key, small).underestimated, 0);
});

test("the estimator window keeps only the most recent closed completions", () => {
  const history = [obs("old", 5, "accepted", { settledDay: "2026-12-01" }),
    ...["a", "b", "c"].map(id => obs(id, 0.01, "accepted"))];
  const e = estimateTaskCost(history, key, [], { ...small, window: 3 });
  assert.equal(e.status === "estimated" && e.upperBoundUSD, 0.01);
});

// Receipt feed against the real BK04 counter (in-memory SQLite).
const dispatch = (reservationId: string): CostDispatchRecord => ({ ...key, reservationId, completionId: "c1", attempt: 1,
  tokens: { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0 }, outcome: "accepted", priceRevision: "p1" });

test("a settled BK04 receipt becomes one observation with the settled USD and native credits exactly as recorded", async () => {
  const meter = new SqlitePaidCounter(nodeSqlitePort().sql, "tenant-a", () => "2026-12-13", { subBudgetsUSD: { generation: 3 } });
  await meter.runRouted({ route: "generation", connectionId: "c-baze", credentialVersion: 1 }, 0.05,
    async () => ({ value: "draft", accountedUSD: 0.00531, native: { amount: 5.31, unit: "credits" } }));
  const [receipt] = meter.receipts("2026-12-13");
  assert.ok(receipt);
  const r = costObservationFromReceipt(receipt, dispatch(receipt.reservationId));
  assert.equal(r.status, "observed");
  if (r.status !== "observed") return;
  assert.deepEqual([r.observation.settledUSD, r.observation.native, r.observation.settledDay], [0.00531, { amount: 5.31, unit: "credits" }, "2026-12-13"]);

  await assert.rejects(meter.runRouted({ route: "generation", connectionId: "c-baze", credentialVersion: 1 }, 0.05,
    async () => { throw new Error("connection reset"); }));
  const unknown = meter.receipts("2026-12-13").find(x => x.status === "unknown")!;
  assert.deepEqual(costObservationFromReceipt(unknown, dispatch(unknown.reservationId)),
    { status: "not-settled", reservationId: unknown.reservationId, reason: "receipt is unknown, not settled" });
  assert.equal(costObservationFromReceipt(receipt, dispatch("other")).status, "not-settled");
});
