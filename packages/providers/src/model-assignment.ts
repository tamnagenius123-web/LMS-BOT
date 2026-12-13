import {
  expectedCostUsd, qualifiesFor, type BenchmarkEvidence, type TaskModelProfile,
} from "../../contracts/src/model-profile.js";
import {
  taskCapabilityEligibility, type EffortCompatibility, type TaskCapabilityEvidence, type TaskCapabilityRequirement,
} from "../../contracts/src/task-capability.js";
import { estimateTaskCost, type CostPrediction, type TaskCostEstimate, type TaskCostObservation } from "../../contracts/src/task-cost.js";
import { ROUTE_PREFERENCE, type RoutingRoute } from "../../contracts/src/model-routing.js";
import { connectionKindOf, resolveRoute, type ConnectionKind, type ProviderConnection } from "../../contracts/src/provider-connection.js";
import { resolveEffort, type EffortResolution } from "../../contracts/src/thinking-budget.js";
import { admitEffort, type EffortPlan } from "../../core/src/effort-policy.js";
import type { MeteredNative, SqlitePaidCounter } from "../../vault/src/paid-counter.js";

// Unit MR02, model assignment and budget admission (Round 4 delta §7.2).
// Over MR01 profiles and the user's own connections:
// - route availability: a route is offered only through a connection that
//   resolves the "generation" capability (BK01 resolveRoute; never a fallback);
// - qualification: the ER01 resolution of the ER02 plan must be admitted
//   (flash-tier Max rule, no under-delivery), and the task's benchmark
//   requirement must be met by evidence at the effort actually delivered;
// - task capability (MR03): the model must also hold measured or calibrated
//   evidence for the request's exact TX01 task class at that same effort.
//   The generic benchmark is a baseline only; a model with no evidence for
//   the class is excluded, never defaulted to eligible. An owner pin is not
//   this path: pinned routes are resolved explicitly (BK11), not assigned;
// - effort-variant compatibility (MR04): evidence counts at the delivered
//   level only, unless an approved paired calibration at the request's pinned
//   calibration revision licenses the crossing. This gate holds even when the
//   generic aggregate score clears its bar; a model with evidence only at
//   another level is excluded and the search moves on, never substituting a
//   lower effort (the ER02 flash-Max rule is applied before this check);
// - expected cost per accepted completion (MR05): with enough settled BK04
//   receipt history for the exact class, model, route and delivered effort,
//   the decision key is the receipt-fed mean cost per accepted completion and
//   the reservation is the larger of its conservative upper bound and the
//   card-price call bound. Without enough history the card-price call bound
//   is both the key and the reservation (a conservative sourced estimate). A
//   stale estimate (underestimation beyond tolerance) excludes the model;
// - conservative estimate: reasoning tokens bill as output, so the bound is
//   input + (max output + the full thinking budget) at the card prices;
// - cheapest-qualified selection, ties by BK10 ROUTE_PREFERENCE then model id;
// - reservation and settlement through the BK04 paid counter on the
//   assigned connection: a refused reservation dispatches nothing, and an
//   uncertain outcome stays accounted at its bound (the counter's rule).
// Assignment proposes; it holds no credential and makes no call itself.

const ROUTE_OF_KIND: Partial<Record<ConnectionKind, RoutingRoute>> = {
  "ssu-baze-api-key": "ssu-baze", "openai-api-key": "openai-api-key",
  "anthropic-api-key": "anthropic-api-key", "openrouter-api-key": "openrouter",
};

export interface AvailableRoute { route: RoutingRoute; connectionId: string; credentialVersion: number }

export function availableGenerationRoutes(connections: readonly ProviderConnection[]): AvailableRoute[] {
  const out: AvailableRoute[] = [];
  for (const c of connections) {
    const kind = connectionKindOf(c.provider, c.credentialKind);
    const route = kind ? ROUTE_OF_KIND[kind] : undefined;
    if (route && resolveRoute(c, "generation").status === "resolved" && !out.some(r => r.route === route))
      out.push({ route, connectionId: c.connectionId, credentialVersion: c.credentialVersion });
  }
  return out;
}

export interface AssignmentRequest {
  plan: EffortPlan;
  requirement: { suite: string; minScore: number }; // evaluated at the delivered effort level
  capability: TaskCapabilityRequirement; // the task class; evaluated at the delivered effort level
  calibrationRevision?: string; // the pinned paired-calibration revision; absent = same-variant evidence only
  shape: { inputTokens: number; maxOutputTokens: number };
  // MR05: settled receipt observations and earlier predictions for this tenant; absent = no history.
  costHistory?: { observations: readonly TaskCostObservation[]; predictions?: readonly CostPrediction[] };
}
// The delta's EffortCompatibilityRecord for one assignment: what evidence
// variant was used for which delivered level, through which calibration, and
// how the level was mapped onto the route's native control.
export interface EffortCompatibilityRecord {
  modelId: string; taskType: TaskCapabilityRequirement["taskType"]; subShape: TaskCapabilityRequirement["subShape"];
  measuredVariant: Extract<EffortCompatibility, { eligible: true }>["measuredVariant"];
  requestedLevel: Extract<EffortCompatibility, { eligible: true }>["requestedLevel"];
  providerEffortMapping: { parameter: string; value: string | number } | null;
  calibrationId: string | null; calibrationHash: string | null; observedDelta: number | null;
  uncertainty: { low: number; high: number; level: number } | null;
  status: "same-variant" | "calibrated";
}
export interface Rejection { route: RoutingRoute; modelId: string; reason: string }
export type ModelAssignment =
  | { status: "assigned"; route: RoutingRoute; modelId: string; connectionId: string; credentialVersion: number;
      resolution: Extract<EffortResolution, { status: "resolved" }>; evidence: BenchmarkEvidence; capabilityEvidence: TaskCapabilityEvidence; effortCompatibility: EffortCompatibilityRecord;
      // the BK04 reservation bound, and the cost the choice was ranked on
      estimateUSD: number; expectedCostUSD: number; costBasis: "receipts" | "card-bound"; costEstimate: TaskCostEstimate;
      rejections: readonly Rejection[] }
  | { status: "unassigned"; rejections: readonly Rejection[] };

export function assignModel(req: AssignmentRequest, profiles: readonly TaskModelProfile[], routes: readonly AvailableRoute[]): ModelAssignment {
  if (req.plan.level === "none") return { status: "unassigned", rejections: [] }; // a no-reasoning stage is not generation routing
  const rejections: Rejection[] = [];
  const qualified: (Extract<ModelAssignment, { status: "assigned" }>)[] = [];
  for (const p of profiles.filter(x => x.routable)) {
    const reject = (reason: string) => { rejections.push({ route: p.route, modelId: p.modelId, reason }); };
    const route = routes.find(r => r.route === p.route);
    if (!route || !p.reasoningControl) { reject("route not available: no resolved connection or no landed adapter"); continue; }
    const resolution = resolveEffort(req.plan.level, p.reasoningControl);
    const admission = admitEffort(req.plan, { modelTier: p.tier, resolution });
    if (!admission.admitted) { reject(admission.reason); continue; }
    if (resolution.status !== "resolved" || resolution.effective === "none") { reject("no reasoning level delivered"); continue; }
    const q = qualifiesFor(p, { suite: req.requirement.suite, level: resolution.effective, minScore: req.requirement.minScore });
    if (!q.qualified) { reject(q.reason); continue; }
    const capable = taskCapabilityEligibility(p.taskCapabilities, req.capability, resolution.effective,
      { revision: req.calibrationRevision ?? null, records: p.effortCalibrations });
    if (!capable.eligible) { reject(capable.reason); continue; }
    const cal = capable.compatibility.calibration;
    const effortCompatibility: EffortCompatibilityRecord = { modelId: p.modelId, taskType: req.capability.taskType,
      subShape: req.capability.subShape, measuredVariant: capable.compatibility.measuredVariant,
      requestedLevel: capable.compatibility.requestedLevel, providerEffortMapping: resolution.native,
      calibrationId: cal?.calibrationId ?? null, calibrationHash: cal?.calibrationHash ?? null,
      observedDelta: cal?.observedDelta ?? null, uncertainty: cal?.uncertainty ?? null, status: capable.compatibility.basis };
    const cardBound = expectedCostUsd(p, { inputTokens: req.shape.inputTokens,
      outputTokens: req.shape.maxOutputTokens + (resolution.budgetTokens ?? 0) });
    if (cardBound === null) { reject("unpriced"); continue; }
    const costEstimate = estimateTaskCost(req.costHistory?.observations ?? [], { taskType: req.capability.taskType,
      subShape: req.capability.subShape, modelId: p.modelId, route: p.route, effort: resolution.effective }, req.costHistory?.predictions);
    if (costEstimate.status === "stale") {
      reject(`cost estimate is stale: ${costEstimate.errors.underestimated} of ${costEstimate.errors.compared} completions settled above prediction`);
      continue;
    }
    const fromReceipts = costEstimate.status === "estimated";
    qualified.push({ status: "assigned", route: p.route, modelId: p.modelId, connectionId: route.connectionId,
      credentialVersion: route.credentialVersion, resolution, evidence: q.evidence, capabilityEvidence: capable.evidence, effortCompatibility,
      estimateUSD: fromReceipts ? Math.max(cardBound, costEstimate.upperBoundUSD) : cardBound,
      expectedCostUSD: fromReceipts ? costEstimate.meanUSD : cardBound, costBasis: fromReceipts ? "receipts" : "card-bound",
      costEstimate, rejections });
  }
  qualified.sort((a, b) => a.expectedCostUSD - b.expectedCostUSD
    || ROUTE_PREFERENCE.indexOf(a.route) - ROUTE_PREFERENCE.indexOf(b.route) || a.modelId.localeCompare(b.modelId));
  return qualified[0] ?? { status: "unassigned", rejections };
}

// Reserve the assignment's conservative bound on its own connection, then
// run the call; the counter settles the reported charge or keeps the bound
// when the outcome is unknown. Throws ModelFault("budget_wait") when the
// reservation is refused, before the call is made.
export function dispatchAssigned<T>(meter: Pick<SqlitePaidCounter, "runRouted">,
  assignment: Extract<ModelAssignment, { status: "assigned" }>, call: () => Promise<MeteredNative<T>>): Promise<T> {
  return meter.runRouted({ route: "generation", connectionId: assignment.connectionId, credentialVersion: assignment.credentialVersion },
    assignment.estimateUSD, call);
}
