import type { ClaimComputation } from "./claims.js";
import { heartbeatFresh } from "./claims.js";
import type { Criticality } from "./criticality.js";
import { compareCriticality } from "./criticality.js";
import type { BoardGraph } from "./graph.js";
import { allDescendants } from "./graph.js";
import type { AgentProfile, OMDecision, TrackerParams } from "./types.js";
import { omContext } from "./types.js";
import { compareIds, minutesBetween, parseTime } from "./util.js";

// Algorithm C — queueing discipline, aging and WIP control. WIP is
// limited in estimated remaining hours, not claim counts (Little's
// law applied as an admission rule). Aging raises old ready work so
// criticality cannot starve it forever; aging never overrides a hard
// predecessor or blocked-source constraint (readiness is computed
// before this module ever sees the queue).

export interface AgentLoad {
  readonly agentId: string;
  readonly activeClaimCount: number;
  /** Sum of expected remaining hours over active claims; null when any
   * active claim has no estimate (the load is then a lower bound). */
  readonly remainingHours: number | null;
  readonly loadComplete: boolean;
  readonly availableCapacityHours: number | null;
  readonly operationalState: "AVAILABLE" | "UNAVAILABLE";
  readonly unavailableReason: "heartbeat_stale" | "wip_full" | null;
}

export function computeAgentLoads(
  claims: ClaimComputation,
  profiles: ReadonlyMap<string, AgentProfile>,
  estimates: ReadonlyMap<string, number>,
  nowMs: number,
  params: TrackerParams,
): ReadonlyMap<string, AgentLoad> {
  const active = claims.claims.filter(
    (c) => c.state === "Active" || c.state === "Working" || c.state === "Stalled" || c.state === "AwaitingContact",
  );
  const result = new Map<string, AgentLoad>();
  for (const [agentId, profile] of profiles) {
    const mine = active.filter((c) => c.agentId === agentId && c.role !== "verifier");
    let remaining = 0;
    let complete = true;
    for (const c of mine) {
      const est = estimates.get(c.unitId);
      if (est === undefined) {
        complete = false;
      } else {
        remaining += est;
      }
    }
    const remainingHours = complete ? remaining : null;
    const capacity = complete ? Math.max(0, profile.capacityWipHours - remaining) : null;
    const fresh = heartbeatFresh(claims.lastHeartbeatByAgent.get(agentId), profile, nowMs, params);
    let state: AgentLoad["operationalState"] = "AVAILABLE";
    let reason: AgentLoad["unavailableReason"] = null;
    if (!fresh) {
      state = "UNAVAILABLE";
      reason = "heartbeat_stale";
    } else if (capacity !== null && capacity <= 0) {
      state = "UNAVAILABLE";
      reason = "wip_full";
    }
    result.set(agentId, {
      agentId,
      activeClaimCount: mine.length,
      remainingHours,
      loadComplete: complete,
      availableCapacityHours: capacity,
      operationalState: state,
      unavailableReason: reason,
    });
  }
  return result;
}

export interface AgedQueueEntry {
  readonly unitId: string;
  readonly baseRank: number;
  readonly ageBonus: number;
  readonly effectivePriority: number;
  readonly readySince: string | null;
}

/** Effective priority = base (criticality rank) + age bonus. The base
 * rank is the position in the Algorithm A ordering (higher = more
 * critical), so aging and criticality compose in one number. */
export function agedQueue(
  readyIds: readonly string[],
  criticality: ReadonlyMap<string, Criticality>,
  readySince: ReadonlyMap<string, string>,
  nowMs: number,
  params: TrackerParams,
): AgedQueueEntry[] {
  const ranked = [...readyIds].sort((a, b) => {
    const ca = criticality.get(a);
    const cb = criticality.get(b);
    if (ca && cb) return compareCriticality(ca, cb);
    return compareIds(a, b);
  });
  const total = ranked.length;
  const entries = ranked.map((unitId, index) => {
    const since = readySince.get(unitId);
    let ageBonus = 0;
    if (since) {
      const waited = minutesBetween(parseTime(since), nowMs);
      ageBonus = Math.min(params.maxAgeBonus, Math.max(0, Math.floor(waited / params.agingIntervalMinutes)));
    }
    const baseRank = total - index;
    return {
      unitId,
      baseRank,
      ageBonus,
      effectivePriority: baseRank + ageBonus,
      readySince: since ?? null,
    };
  });
  return entries.sort((a, b) => {
    if (b.effectivePriority !== a.effectivePriority) return b.effectivePriority - a.effectivePriority;
    const ra = a.readySince ?? "";
    const rb = b.readySince ?? "";
    if (ra !== rb) return ra < rb ? -1 : 1;
    return compareIds(a.unitId, b.unitId);
  });
}

// Algorithm I — CONWIP release control and collaboration splitting.
// Release is gated on system capacity, not on readiness alone. Split
// candidates are derived mechanically from independent predecessor
// branches; a partition that would need a new board unit, cross a
// verifier boundary, or create a cycle is rejected, and splitting
// never alters predecessor relationships or seizes the claim.

export interface SplitCandidate {
  readonly unitId: string;
  readonly partitions: readonly (readonly string[])[];
  readonly coordinationOverhead: number;
  readonly longestBranchPath: number;
  readonly benefitPositive: boolean;
}

export function conwipGate(
  claims: ClaimComputation,
  params: TrackerParams,
): { readonly activeWorkItems: number; readonly releaseAllowed: boolean; readonly cap: number | null } {
  const active = new Set<string>();
  for (const c of claims.claims) {
    if (c.state === "Active" || c.state === "Working" || c.state === "Offered") active.add(c.unitId);
  }
  const cap = params.systemWipCap;
  return {
    activeWorkItems: active.size,
    releaseAllowed: cap === null || active.size < cap,
    cap,
  };
}

export function splitCandidates(
  graph: BoardGraph,
  unitIds: readonly string[],
  longestStartingFrom: ReadonlyMap<string, number>,
): SplitCandidate[] {
  const descendants = allDescendants(graph);
  const result: SplitCandidate[] = [];
  for (const unitId of unitIds) {
    const unit = graph.units.get(unitId);
    if (!unit || unit.predecessors.length < 2) continue;
    // Independent branches: no predecessor is an ancestor of another
    // predecessor (otherwise the two "branches" are one chain).
    const preds = unit.predecessors;
    let independent = new Set(preds).size === preds.length;
    for (let i = 0; independent && i < preds.length; i++) {
      for (let j = 0; j < preds.length; j++) {
        if (i === j) continue;
        const pi = preds[i];
        const pj = preds[j];
        if (pi && pj && (descendants.get(pi)?.has(pj) ?? false)) {
          independent = false;
          break;
        }
      }
    }
    if (!independent) continue;
    const branches = preds.map((p) => [p]);
    const longest = Math.max(...preds.map((p) => longestStartingFrom.get(p) ?? 1));
    const overhead = branches.length; // one coordination stream per branch
    result.push({
      unitId,
      partitions: branches,
      coordinationOverhead: overhead,
      longestBranchPath: longest,
      benefitPositive: longest >= 2 * overhead,
    });
  }
  return result;
}

export function evaluateConwip(
  snapshotHash: string,
  evaluatedAt: string,
  graph: BoardGraph,
  claims: ClaimComputation,
  needsHelpUnitIds: readonly string[],
  longestStartingFrom: ReadonlyMap<string, number>,
  params: TrackerParams,
): OMDecision {
  const gate = conwipGate(claims, params);
  const actions: OMDecision["actions"][number][] = [];
  const abstentions: string[] = [];
  if (!gate.releaseAllowed) {
    actions.push({ type: "hold_release", reason: `system WIP ${gate.activeWorkItems} at cap ${gate.cap}` });
  }
  for (const candidate of splitCandidates(graph, needsHelpUnitIds, longestStartingFrom)) {
    if (candidate.benefitPositive) {
      actions.push({ type: "split_proposal", workItemId: candidate.unitId, partitions: candidate.partitions });
    } else {
      actions.push({ type: "collaborator_offer", workItemId: candidate.unitId, reason: "split benefit does not exceed coordination overhead" });
    }
  }
  if (needsHelpUnitIds.length === 0) abstentions.push("no needs-help items to split");
  return {
    context: omContext(snapshotHash, evaluatedAt),
    actions,
    evidenceRefs: needsHelpUnitIds.map((id) => `unit:${id}`),
    abstentions,
    guardResults: ["no-claim-seizure", "no-predecessor-rewrite", "split-requires-positive-benefit"],
  };
}
