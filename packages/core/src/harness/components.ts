// OR05 components B–G (ROUND5_DELTA §4.2–§4.3, §4.7): product-native contracts
// for effort policy, model assignment, executor assignment, budget admission
// and verification. Framework patterns are adapted only (§4.6); nothing here
// imports a framework. Every type is reused from its landed owner (ER01/ER02,
// MR01/MR02, AR01, BK04, AR04, the plugin vocabulary) rather than redefined.
import type { Capability } from "../../../contracts/src/plugin.js";
import { executorProfile, type ExecutorId } from "../../../contracts/src/executor-inventory.js";
import {
  MODEL_CATALOG, resolveBazeOwnerPin, type DifficultyTier, type ModelCatalogEntry, type OwnerPinnedAssignment,
} from "../../../contracts/src/model-routing.js";
import { MODEL_PROFILES, type TaskModelProfile } from "../../../contracts/src/model-profile.js";
import {
  assignModel, type AssignmentRequest, type AvailableRoute, type ModelAssignment,
} from "../../../providers/src/model-assignment.js";
import type { RouteCapability } from "../../../contracts/src/provider-connection.js";
import type { StudentUsage } from "../../../contracts/src/student-usage.js";
import { planEffort, type EffortPlan, type StageEffortSignals } from "../effort-policy.js";
import { verifyArtifacts, type ArtifactEntry, type ArtifactVerification } from "../artifact-verify.js";
import type { LaneProfile } from "../../../contracts/src/claim-lease.js";
import type { TaskEnvelope } from "../../../contracts/src/task-envelope.js";
import { rankBottlenecks } from "../bottleneck.js";
import type { LeaseBook } from "../claim-lease.js";
import { computeFrontier } from "../ready-frontier.js";
import type { TaskCheckpoint } from "../task-scheduler.js";
import type { BottleneckSignalPort, ReadyFrontierPort } from "./task-graph.js";

export const HARNESS_COMPONENTS = [
  "task-graph", "effort-policy", "model-assignment", "executor-assignment", "budget-admission", "verification",
] as const;
export type HarnessComponent = (typeof HARNESS_COMPONENTS)[number];

// §4.7 non-expansion: C_effective = C_p ∩ C_g ∩ C_t ∩ C_r. A declaration can
// narrow a grant, never create one.
export interface CapabilitySets {
  readonly declared: readonly Capability[]; // C_p, by the plugin
  readonly granted: readonly Capability[];  // C_g, by the trusted gateway
  readonly task: readonly Capability[];     // C_t, permitted for this task
  readonly runtime: readonly Capability[];  // C_r, allowed by runtime policy
}
export function effectiveCapabilities(sets: CapabilitySets): readonly Capability[] {
  const others = [sets.granted, sets.task, sets.runtime];
  return [...new Set(sets.declared)].filter(c => others.every(set => set.includes(c)));
}

// B — Effort Policy. Produces a decision; it holds no provider or counter port.
export interface EffortDecision { readonly plan: EffortPlan }
export interface EffortPolicyPort { decide(signals: StageEffortSignals): EffortDecision }
export const nativeEffortPolicy = {
  decide: signals => ({ plan: planEffort(signals) }),
} satisfies EffortPolicyPort;

// D — Model Router. Two distinct paths, both proposals and never a dispatch
// authorization (the pinned Decider is an executor, not a routed model):
// - automatic: MR02 assignModel over MR01 profiles; MR03 excludes any model
//   without measured or calibrated evidence for the exact task class at the
//   delivered effort, so absent evidence leaves the stage unassigned;
// - owner pin: the explicit BAZE pin (resolveBazeOwnerPin), never reached by
//   the automatic path and never a fallback from it.
export type ModelAssignmentProposal =
  | { readonly kind: "proposal"; readonly path: "automatic"; readonly result: ModelAssignment }
  | { readonly kind: "proposal"; readonly path: "owner-pin"; readonly result: OwnerPinnedAssignment | null };
export interface ModelAssignmentPort {
  proposeAutomatic(request: AssignmentRequest, routes: readonly AvailableRoute[]): Extract<ModelAssignmentProposal, { path: "automatic" }>;
  resolveOwnerPin(tier: DifficultyTier): Extract<ModelAssignmentProposal, { path: "owner-pin" }>;
}
export const modelAssignmentOver = (profiles: readonly TaskModelProfile[], catalog: readonly ModelCatalogEntry[]) => ({
  proposeAutomatic: (request, routes) => ({ kind: "proposal", path: "automatic", result: assignModel(request, profiles, routes) }),
  resolveOwnerPin: tier => ({ kind: "proposal", path: "owner-pin", result: resolveBazeOwnerPin(catalog, tier) }),
}) satisfies ModelAssignmentPort;
export const nativeModelAssignment: ModelAssignmentPort = modelAssignmentOver(MODEL_PROFILES, MODEL_CATALOG);

// C — Executor Router. The assignment carries the effective capability set and
// cannot carry more than the intersection.
export interface ExecutorAssignmentRequest {
  readonly tenantId: string;
  readonly stageId: string;
  readonly allowedExecutors: readonly ExecutorId[];
  readonly requiredCapabilities: readonly Capability[];
  readonly capabilities: CapabilitySets;
}
export type ExecutorAssignment =
  | { status: "assigned"; executorId: ExecutorId; effective: readonly Capability[] }
  | { status: "refused"; reason: string; missing: readonly Capability[] };
export interface ExecutorAssignmentPort { assign(request: ExecutorAssignmentRequest): ExecutorAssignment }
// Adapter over the AR01 inventory: the first allowed executor with component
// evidence (design-only classes are not runnable), when every required
// capability survives the intersection.
export const nativeExecutorAssignment = {
  assign(request) {
    const effective = effectiveCapabilities(request.capabilities);
    const missing = request.requiredCapabilities.filter(c => !effective.includes(c));
    if (missing.length) return { status: "refused", reason: "required capability outside the effective grant", missing };
    const executorId = request.allowedExecutors.find(id => executorProfile(id)?.evidence === "component");
    if (executorId === undefined) return { status: "refused", reason: "no allowed executor has component evidence", missing: [] };
    return { status: "assigned", executorId, effective };
  },
} satisfies ExecutorAssignmentPort;

// E — Budget Admission (BK04 exclusively). Only BK04's SqlitePaidCounter makes
// a reservation; settlement needs provider evidence.
export interface CostEstimate { readonly boundUSD: number; readonly route: RouteCapability | null; readonly sourceRef: string }
export type BudgetAdmission =
  | { status: "reserved"; reservationId: string; boundUSD: number }
  | { status: "refused"; reason: string }
  | { status: "waiting_budget"; reason: string }
  | { status: "unknown"; reason: string };
export interface ProviderSettlementEvidence { readonly accountedUSD: number; readonly providerReceiptRef: string }
export interface BudgetAdmissionPort {
  admit(tenantId: string, estimate: CostEstimate): Promise<BudgetAdmission>;
  settle(reservationId: string, evidence: ProviderSettlementEvidence): Promise<"settled" | "overrun">;
}
export type BudgetPrecheck = { status: "fits" } | Exclude<BudgetAdmission, { status: "reserved" }>;
// Read-only precheck over a BK04 usage readback (readPaidUsage). Settled spend
// never returns within a day, so a bound past cap minus spend is refused; a
// bound that fits only once open holds settle waits for budget.
export function precheckBudget(usage: StudentUsage | null, capUSD: number, estimate: CostEstimate): BudgetPrecheck {
  if (usage === null) return { status: "unknown", reason: "no paid-counter readback" };
  if (!Number.isFinite(estimate.boundUSD) || estimate.boundUSD <= 0 || !estimate.sourceRef.trim()) {
    return { status: "refused", reason: "an estimate needs a positive bound and its source" };
  }
  if (usage.spentUSD + estimate.boundUSD > capUSD) return { status: "refused", reason: "over the daily paid cap" };
  if (usage.spentUSD + usage.heldUSD + estimate.boundUSD > capUSD) {
    return { status: "waiting_budget", reason: "open reservations hold the remaining budget" };
  }
  return { status: "fits" };
}

// G — Verification Plane. Producer and verifier are separate identities; a
// producer's claim has no acceptance field, so returning success cannot
// certify output. Only a verifier receipt yields AcceptedVerification.
declare const acceptedBrand: unique symbol;
export interface ProducerClaim { readonly producerId: string; readonly manifest: readonly ArtifactEntry[] }
export interface AcceptedVerification {
  readonly [acceptedBrand]: true;
  readonly producerId: string;
  readonly verifierId: string;
  readonly readback: ArtifactVerification;
}
export type VerificationOutcome =
  | { status: "accepted"; receipt: AcceptedVerification }
  | { status: "rejected"; reason: string; readback: ArtifactVerification | null };
export interface VerificationPort {
  verify(claim: ProducerClaim, readback: { verifierId: string; tree: readonly ArtifactEntry[]; sources: readonly string[] }): VerificationOutcome;
}
export const nativeArtifactVerification = {
  verify(claim, readback) {
    if (!readback.verifierId.trim() || readback.verifierId === claim.producerId) {
      return { status: "rejected", reason: "a producer cannot verify its own output", readback: null };
    }
    const result = verifyArtifacts(claim.manifest, readback.tree, readback.sources);
    if (!result.ok) return { status: "rejected", reason: "independent readback disagrees with the claim", readback: result };
    const receipt = { producerId: claim.producerId, verifierId: readback.verifierId, readback: result } as AcceptedVerification;
    return { status: "accepted", receipt: Object.freeze(receipt) };
  },
} satisfies VerificationPort;

// AR03 behind the §4.4 coordination ports. The ports name only a graph
// revision; the caller supplies the snapshot stored for that revision, and
// an unknown or mismatched snapshot is refused rather than answered from
// another state. No task or claim state is defined here: the ready set and
// the Algorithm A ranking are AR03's (ready-frontier.ts, bottleneck.ts).
export interface FrontierSnapshot {
  readonly graphRevision: number;
  readonly envelope: TaskEnvelope;
  readonly checkpoint: TaskCheckpoint;
  readonly book: LeaseBook;
  readonly lanes: readonly LaneProfile[];
  readonly nowMs: number;
}
export type FrontierSnapshotSource = (graphRevision: number) => Promise<FrontierSnapshot | null>;

async function frontierSnapshot(source: FrontierSnapshotSource, graphRevision: number): Promise<FrontierSnapshot> {
  const snapshot = await source(graphRevision);
  if (!snapshot) throw new Error(`no snapshot for graph revision ${graphRevision}`);
  if (snapshot.graphRevision !== graphRevision) {
    throw new Error(`snapshot is for graph revision ${snapshot.graphRevision}, not ${graphRevision}`);
  }
  return snapshot;
}

export function nativeReadyFrontier(source: FrontierSnapshotSource): ReadyFrontierPort {
  return {
    version: 1,
    async frontier(graphRevision) {
      const s = await frontierSnapshot(source, graphRevision);
      return { graphRevision, ready: computeFrontier(s.envelope, s.checkpoint, s.book, s.lanes, s.nowMs).ready };
    },
  } satisfies ReadyFrontierPort;
}

// Stages that block at least one unfinished stage, in Algorithm A order; the
// signal reference carries the revision and the full tuple.
export function nativeBottleneckSignal(source: FrontierSnapshotSource): BottleneckSignalPort {
  return {
    version: 1,
    async rank({ graphRevision }) {
      const s = await frontierSnapshot(source, graphRevision);
      return rankBottlenecks(s.envelope, s.checkpoint).filter(r => r.impact > 0).map(r => ({
        stageId: r.stageId,
        signalRef: `ar03-bottleneck/v1/${graphRevision}/${r.stageId}/`
          + [r.criticalPathExposure, r.impact, r.longestRemainingPath, r.descendantCount].join(","),
      }));
    },
  } satisfies BottleneckSignalPort;
}
