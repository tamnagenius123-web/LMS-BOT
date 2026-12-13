import type { ComputedClaim } from "./claims.js";
import type { BoardGraph } from "./graph.js";
import type { Estimate, OMDecision, TrackerParams, WorkClass } from "./types.js";
import { omContext } from "./types.js";
import { idempotencyKey, mean, percentileNearestRank } from "./util.js";

// Algorithm F — PERT estimates, overrun detection and help escalation.
// An overrun signal opens collaboration (a help request, a PM review);
// it never seizes the claim and never rewrites the original estimate.
// The detection precedence is exact and ordered: an external wait
// explains elapsed time and clears the signal; a manual help request
// is an unconditional right; only then do estimate thresholds apply;
// and when the evidence is insufficient the algorithm abstains to PM
// review instead of guessing.

export function pertExpected(e: Estimate): number {
  return (e.optimistic + 4 * e.mostLikely + e.pessimistic) / 6;
}

export function pertSigma(e: Estimate): number {
  return (e.pessimistic - e.optimistic) / 6;
}

export interface ClassDistribution {
  readonly workClass: WorkClass;
  readonly samples: number;
  /** Completed duration / PERT-expected ratios for the class. */
  readonly ratios: readonly number[];
  readonly p80: number | null;
  readonly meanRatio: number | null;
  /** Governance: n < 5 publishes no quantile; 5..9 is provisional;
   * 10+ is stable. Below stable, thresholds are labelled, not hidden. */
  readonly status: "insufficient" | "provisional" | "stable";
}

export function classDistribution(
  workClass: WorkClass,
  samples: readonly { readonly workClass: WorkClass; readonly ratio: number }[],
): ClassDistribution {
  const ratios = samples.filter((s) => s.workClass === workClass).map((s) => s.ratio);
  return {
    workClass,
    samples: ratios.length,
    ratios,
    // Governance: below 5 observations no quantile is published at
    // all; 5..9 publishes as provisional; 10+ is stable.
    p80: ratios.length < 5 ? null : percentileNearestRank(ratios, 80),
    meanRatio: mean(ratios),
    status: ratios.length < 5 ? "insufficient" : ratios.length < 10 ? "provisional" : "stable",
  };
}

export type OverrunVerdict =
  | { readonly kind: "no_overrun_external_wait"; readonly elapsedActiveHours: number }
  | { readonly kind: "help_opened_manual"; readonly claimKey: string }
  | { readonly kind: "help_opened_overrun"; readonly claimKey: string; readonly basis: "p80" | "class_mean"; readonly thresholdRatio: number; readonly elapsedActiveHours: number }
  | { readonly kind: "estimate_insufficient"; readonly claimKey: string }
  | { readonly kind: "no_overrun"; readonly claimKey: string; readonly elapsedActiveHours: number };

export interface OverrunInput {
  readonly claim: ComputedClaim;
  readonly workClass: WorkClass;
  readonly estimate: Estimate | null;
  readonly externalWaitOpen: boolean;
  readonly manualHelpOpen: boolean;
  readonly distribution: ClassDistribution;
  readonly nowMs: number;
}

function claimKey(claim: ComputedClaim): string {
  return idempotencyKey(claim.unitId, claim.agentId, claim.epoch);
}

/** Elapsed active time. v1 basis is wall-clock since the claim start
 * (coordination heartbeats do not yet delimit excluded intervals);
 * callers must treat long external waits through the explicit
 * externalWaitOpen input, which is checked before any threshold. */
export function evaluateOverrun(input: OverrunInput, params: TrackerParams): OverrunVerdict {
  const { claim } = input;
  const key = claimKey(claim);
  const elapsedHours = claim.ageMinutes === null ? 0 : claim.ageMinutes / 60;

  // 1. External wait: elapsed time is not processing time.
  if (input.externalWaitOpen) {
    return { kind: "no_overrun_external_wait", elapsedActiveHours: elapsedHours };
  }
  // 2. A holder's own help request opens unconditionally.
  if (input.manualHelpOpen) {
    return { kind: "help_opened_manual", claimKey: key };
  }
  // 3. Estimate-based threshold: class-adjusted p80, and no progress
  //    inside the recent-progress window.
  const recentProgress =
    claim.lastProgressAt !== null &&
    input.nowMs - Date.parse(claim.lastProgressAt) <= params.recentProgressWindowMinutes * 60_000;
  if (input.estimate !== null) {
    const expected = pertExpected(input.estimate);
    const ratio = expected > 0 ? elapsedHours / expected : Infinity;
    const dist = input.distribution;
    if (dist.p80 !== null && dist.status !== "insufficient") {
      if (ratio > dist.p80 && !recentProgress) {
        return {
          kind: "help_opened_overrun",
          claimKey: key,
          basis: "p80",
          thresholdRatio: dist.p80,
          elapsedActiveHours: elapsedHours,
        };
      }
      return { kind: "no_overrun", claimKey: key, elapsedActiveHours: elapsedHours };
    }
    if (dist.meanRatio !== null && dist.samples >= 3) {
      const threshold = dist.meanRatio * 1.5;
      if (ratio > threshold && !recentProgress) {
        return {
          kind: "help_opened_overrun",
          claimKey: key,
          basis: "class_mean",
          thresholdRatio: threshold,
          elapsedActiveHours: elapsedHours,
        };
      }
      return { kind: "no_overrun", claimKey: key, elapsedActiveHours: elapsedHours };
    }
  }
  // 4. Not enough evidence to judge: abstain to PM review.
  return { kind: "estimate_insufficient", claimKey: key };
}

/** Algorithm F as an OM decision over the currently claimed work. */
export function evaluateOverruns(
  snapshotHash: string,
  evaluatedAt: string,
  graph: BoardGraph,
  activeClaims: readonly ComputedClaim[],
  estimates: ReadonlyMap<string, Estimate>,
  externalWaitUnits: ReadonlySet<string>,
  manualHelpUnits: ReadonlySet<string>,
  distributions: ReadonlyMap<WorkClass, ClassDistribution>,
  nowMs: number,
  params: TrackerParams,
): OMDecision {
  const actions: OMDecision["actions"][number][] = [];
  const abstentions: string[] = [];
  for (const claim of activeClaims) {
    const unit = graph.units.get(claim.unitId);
    if (!unit) continue;
    const dist = distributions.get(unit.lane) ?? classDistribution(unit.lane, []);
    const verdict = evaluateOverrun(
      {
        claim,
        workClass: unit.lane,
        estimate: estimates.get(claim.unitId) ?? null,
        externalWaitOpen: externalWaitUnits.has(claim.unitId),
        manualHelpOpen: manualHelpUnits.has(claim.unitId),
        distribution: dist,
        nowMs,
      },
      params,
    );
    switch (verdict.kind) {
      case "help_opened_overrun":
        actions.push({
          type: "open_needs_help",
          workItemId: claim.unitId,
          reason: `overrun: elapsed ${verdict.elapsedActiveHours.toFixed(2)}h exceeds ${verdict.basis} threshold ratio ${verdict.thresholdRatio.toFixed(2)}`,
          idempotencyKey: idempotencyKey(claim.unitId, claim.agentId, claim.epoch, "overrun", verdict.basis),
        });
        break;
      case "help_opened_manual":
        actions.push({
          type: "open_needs_help",
          workItemId: claim.unitId,
          reason: "holder requested help",
          idempotencyKey: idempotencyKey(claim.unitId, claim.agentId, claim.epoch, "manual"),
        });
        break;
      case "estimate_insufficient":
        abstentions.push(`overrun:${claim.unitId}: ESTIMATE_INSUFFICIENT — routed to PM review`);
        break;
      default:
        break;
    }
  }
  return {
    context: omContext(snapshotHash, evaluatedAt),
    actions,
    evidenceRefs: activeClaims.map((c) => `claim:${c.unitId}:${c.agentId}:${c.epoch}`),
    abstentions,
    guardResults: ["original-estimate-preserved", "help-is-not-seizure", "external-wait-checked-first"],
  };
}
