import type { RoutingRoute } from "./model-routing.js";
import { taskClassKey, type TaskClass } from "./task-capability.js";
import type { ThinkingLevel } from "./thinking-budget.js";

// Expected cost per accepted task completion (MR05; Astra Round 5 delta §3.4
// T2c, §5.4). The decision key is the settled cost of getting one accepted
// completion of a task class from a model at an effort, including retries,
// failed completions and cache traffic, not one call's list-price sum.
// Every number comes from BK04 settled receipts: a receipt's accountedUSD is
// the provider's authoritative settlement (for BAZE, the gateway's own
// deducted credits converted by BK11 settlement code), consumed as is and
// never re-derived here. Unsettled or uncertain receipts are not cost
// evidence. This module estimates; BK04 still reserves and settles.

// One settled paid call made for a task-stage completion attempt.
export interface TaskCostObservation extends TaskClass {
  reservationId: string; // the BK04 receipt key: one observation per receipt (idempotent)
  completionId: string; // the task-stage completion this attempt served
  attempt: number; // 1-based within the completion
  modelId: string;
  route: RoutingRoute;
  effort: ThinkingLevel | "none"; // the delivered level (EffortReceipt.effective)
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  settledUSD: number;
  native: { amount: number; unit: string } | null; // e.g. BAZE credits, as settled
  // accepted: this attempt produced the accepted completion; retried: superseded
  // by a later attempt; failed: the completion ended without acceptance.
  outcome: "accepted" | "retried" | "failed";
  priceRevision: string; // the price profile the call was admitted under
  settledDay: string; // YYYY-MM-DD
}

export interface CostEstimateKey extends TaskClass { modelId: string; route: RoutingRoute; effort: ThinkingLevel | "none" }

// The versioned estimator policy (delta §3.4: a rolling upper quantile with
// a minimum evidence count). These values are this revision's choices, not
// measurements; the class-specific minimums the delta leaves open are set
// by the benchmark protocol and land as a new revision.
export interface CostEstimatorPolicy {
  revision: string;
  upperQuantile: number; // in (0, 1]
  minAcceptedCompletions: number;
  window: number; // most recent closed completions considered
  underestimationTolerance: number; // allowed share of completions settling above their prediction
}
export const COST_ESTIMATOR_POLICY: CostEstimatorPolicy = {
  revision: "mr05-v1", upperQuantile: 0.9, minAcceptedCompletions: 20, window: 100, underestimationTolerance: 0.1,
};

export interface CostPrediction { completionId: string; predictedUSD: number; policyRevision: string }
export interface CostPredictionErrors {
  compared: number;
  meanAbsoluteErrorUSD: number | null;
  underestimated: number; // completions that settled above their prediction
  underestimationRate: number | null;
  stale: boolean; // underestimation beyond the policy's tolerance, on enough comparisons
}

export type TaskCostEstimate =
  | { status: "estimated"; key: CostEstimateKey; policyRevision: string; acceptedCompletions: number; closedCompletions: number;
      meanUSD: number; upperBoundUSD: number; meanAttempts: number;
      meanTokens: { input: number; output: number; cacheRead: number; cacheWrite: number }; errors: CostPredictionErrors }
  | { status: "insufficient"; key: CostEstimateKey; policyRevision: string; acceptedCompletions: number; required: number }
  | { status: "stale"; key: CostEstimateKey; policyRevision: string; errors: CostPredictionErrors };

const round = (usd: number) => Math.round(usd * 1e9) / 1e9;
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

interface Completion { id: string; costUSD: number; attempts: number; accepted: boolean; lastDay: string;
  tokens: TaskCostObservation["tokens"] }

// Closed completions (ended accepted or failed) for one key, oldest first.
// A completion still mid-retry is not closed and is not evidence yet.
function closedCompletions(observations: readonly TaskCostObservation[], key: CostEstimateKey): Completion[] {
  const byId = new Map<string, TaskCostObservation[]>();
  const seen = new Set<string>();
  for (const o of observations) {
    if (seen.has(o.reservationId)) continue; // one observation per BK04 receipt
    seen.add(o.reservationId);
    if (taskClassKey(o) !== taskClassKey(key) || o.modelId !== key.modelId || o.route !== key.route || o.effort !== key.effort) continue;
    byId.set(o.completionId, [...(byId.get(o.completionId) ?? []), o]);
  }
  const out: Completion[] = [];
  for (const [id, attempts] of byId) {
    if (!attempts.some(a => a.outcome !== "retried")) continue;
    out.push({ id, costUSD: sum(attempts.map(a => a.settledUSD)), attempts: attempts.length,
      accepted: attempts.some(a => a.outcome === "accepted"), lastDay: attempts.map(a => a.settledDay).sort().at(-1)!,
      tokens: { input: sum(attempts.map(a => a.tokens.input)), output: sum(attempts.map(a => a.tokens.output)),
        cacheRead: sum(attempts.map(a => a.tokens.cacheRead)), cacheWrite: sum(attempts.map(a => a.tokens.cacheWrite)) } });
  }
  return out.sort((a, b) => a.lastDay.localeCompare(b.lastDay) || a.id.localeCompare(b.id));
}

// Predicted vs settled per completion (delta §3.4 error correction). Only
// predictions made under the current policy revision are compared.
export function costPredictionErrors(predictions: readonly CostPrediction[], observations: readonly TaskCostObservation[],
  key: CostEstimateKey, policy: CostEstimatorPolicy = COST_ESTIMATOR_POLICY): CostPredictionErrors {
  const actual = new Map(closedCompletions(observations, key).map(c => [c.id, c.costUSD]));
  const pairs = predictions.filter(p => p.policyRevision === policy.revision && actual.has(p.completionId))
    .map(p => ({ predicted: p.predictedUSD, settled: actual.get(p.completionId)! }));
  const underestimated = pairs.filter(p => p.settled > p.predicted).length;
  const rate = pairs.length ? underestimated / pairs.length : null;
  return { compared: pairs.length, meanAbsoluteErrorUSD: pairs.length ? round(sum(pairs.map(p => Math.abs(p.settled - p.predicted))) / pairs.length) : null,
    underestimated, underestimationRate: rate,
    stale: pairs.length >= policy.minAcceptedCompletions && rate !== null && rate > policy.underestimationTolerance };
}

// Cost per accepted completion over the policy window. The mean spreads the
// cost of failed completions over the accepted ones; the conservative bound
// is the nearest-rank upper quantile of accepted completions' own cost
// (retries included) scaled by that same failure overhead. Too few accepted
// completions, or a stale prediction record, yields no estimate: the caller
// falls back to a conservative sourced bound or excludes the model.
export function estimateTaskCost(observations: readonly TaskCostObservation[], key: CostEstimateKey,
  predictions: readonly CostPrediction[] = [], policy: CostEstimatorPolicy = COST_ESTIMATOR_POLICY): TaskCostEstimate {
  const errors = costPredictionErrors(predictions, observations, key, policy);
  if (errors.stale) return { status: "stale", key, policyRevision: policy.revision, errors };
  const closed = closedCompletions(observations, key).slice(-policy.window);
  const accepted = closed.filter(c => c.accepted);
  if (accepted.length < policy.minAcceptedCompletions)
    return { status: "insufficient", key, policyRevision: policy.revision, acceptedCompletions: accepted.length, required: policy.minAcceptedCompletions };
  const total = sum(closed.map(c => c.costUSD)), acceptedTotal = sum(accepted.map(c => c.costUSD));
  const overhead = acceptedTotal > 0 ? total / acceptedTotal : 1;
  const costs = accepted.map(c => c.costUSD).sort((a, b) => a - b);
  const quantile = costs[Math.min(costs.length, Math.ceil(policy.upperQuantile * costs.length)) - 1]!;
  const per = (f: (c: Completion) => number) => round(sum(closed.map(f)) / accepted.length);
  return { status: "estimated", key, policyRevision: policy.revision, acceptedCompletions: accepted.length, closedCompletions: closed.length,
    meanUSD: round(total / accepted.length), upperBoundUSD: round(quantile * overhead), meanAttempts: per(c => c.attempts),
    meanTokens: { input: per(c => c.tokens.input), output: per(c => c.tokens.output),
      cacheRead: per(c => c.tokens.cacheRead), cacheWrite: per(c => c.tokens.cacheWrite) }, errors };
}
