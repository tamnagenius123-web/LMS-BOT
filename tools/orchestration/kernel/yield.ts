// Yield decision signals (Astra §2.2.6; owner revision 14:38 "적절히 포기할
// 줄도 알아야 한다"; blank B08 default). The system computes yield pressure
// from measured signals — it never asks a model whether a holder should
// surrender. The output ranks and explains; it can never authorize a
// takeover (`authorizes` is the literal `false`): authority moves only
// through an approved negotiation's commit.

export interface YieldSignals {
  /** Holder's remaining-work estimate, minutes (null = unknown). */
  readonly holderRemainingMin: number | null;
  /** Requester's estimated completion time, minutes (null = unknown). */
  readonly requesterRemainingMin: number | null;
  /** Deadline slack of the blocked unit, minutes (null = no real deadline). */
  readonly deadlineSlackMin: number | null;
  /** Remaining WIP headroom, minutes of remaining work (null = unknown). */
  readonly holderWipHeadroomMin: number | null;
  readonly requesterWipHeadroomMin: number | null;
  /** Remaining budget headroom in the installation's integer unit (null = unknown). */
  readonly holderBudgetHeadroom: number | null;
  readonly requesterBudgetHeadroom: number | null;
  readonly leaseExpired: boolean;
  readonly holderExplicitlyYielded: boolean;
  /** Heartbeat/progress silence beyond the stalled bound. */
  readonly holderStalled: boolean;
  /** A recorded supervisor authorization for transfer of a stalled holder. */
  readonly supervisorAuthorizedTransfer: boolean;
}

export type HardTrigger =
  | "LEASE_EXPIRED"
  | "HOLDER_YIELDED"
  | "STALLED_AND_SUPERVISOR_AUTHORIZED"
  | "DEADLINE_INFEASIBLE_FOR_HOLDER"
  | "HOLDER_WIP_EXHAUSTED";

export type PressureReason = "remaining_time_advantage" | "holder_stalled" | "deadline_pressure" | "capacity_pressure";

export interface YieldAssessment {
  readonly hardTriggers: readonly HardTrigger[];
  /** R_h ≥ α·R_r comparison; null when either estimate is missing (never invented). */
  readonly comparison: { readonly ratio: number; readonly alpha: number; readonly favoursRequester: boolean } | null;
  readonly pressure: readonly PressureReason[];
  readonly missing: readonly string[];
  /** What to *propose* in a negotiation; never an instruction to transfer. */
  readonly recommendation: "propose_takeover" | "propose_join" | "propose_split_review" | "no_action";
  readonly authorizes: false;
}

export interface YieldPolicy {
  /** Initial α = 1.5 (§2.2.6) — a versioned policy parameter, not a truth. */
  readonly alpha: number;
  readonly version: string;
}

export const DEFAULT_YIELD_POLICY: YieldPolicy = { alpha: 1.5, version: "yield-signals-v1" };

export function assessYield(sig: YieldSignals, policy: YieldPolicy = DEFAULT_YIELD_POLICY): YieldAssessment {
  const missing: string[] = [];
  const hard: HardTrigger[] = [];
  const pressure: PressureReason[] = [];
  if (sig.leaseExpired) hard.push("LEASE_EXPIRED");
  if (sig.holderExplicitlyYielded) hard.push("HOLDER_YIELDED");
  if (sig.holderStalled) {
    pressure.push("holder_stalled");
    if (sig.supervisorAuthorizedTransfer) hard.push("STALLED_AND_SUPERVISOR_AUTHORIZED");
  }
  const rh = sig.holderRemainingMin;
  const rr = sig.requesterRemainingMin;
  if (rh === null) missing.push("holderRemainingMin");
  if (rr === null) missing.push("requesterRemainingMin");
  if (sig.deadlineSlackMin !== null && rh !== null && sig.deadlineSlackMin < rh) {
    pressure.push("deadline_pressure");
    // Hard only when the requester can actually meet the deadline.
    if (rr !== null && rr <= sig.deadlineSlackMin) hard.push("DEADLINE_INFEASIBLE_FOR_HOLDER");
  }
  const hw = sig.holderWipHeadroomMin;
  const rw = sig.requesterWipHeadroomMin;
  if (hw === null) missing.push("holderWipHeadroomMin");
  if (rw === null) missing.push("requesterWipHeadroomMin");
  if (hw !== null && rw !== null && hw <= 0 && rw > 0) {
    pressure.push("capacity_pressure");
    const budgetOk = sig.requesterBudgetHeadroom !== null && sig.requesterBudgetHeadroom > 0;
    if (sig.requesterBudgetHeadroom === null) missing.push("requesterBudgetHeadroom");
    if (budgetOk) hard.push("HOLDER_WIP_EXHAUSTED");
  }
  let comparison: YieldAssessment["comparison"] = null;
  if (rh !== null && rr !== null && rr > 0) {
    const ratio = rh / rr;
    const favoursRequester = rh >= policy.alpha * rr;
    comparison = { ratio, alpha: policy.alpha, favoursRequester };
    if (favoursRequester) pressure.push("remaining_time_advantage");
  }
  let recommendation: YieldAssessment["recommendation"] = "no_action";
  if (hard.length > 0) recommendation = "propose_takeover";
  else if (comparison?.favoursRequester === true) recommendation = "propose_takeover";
  else if (pressure.includes("deadline_pressure") || pressure.includes("capacity_pressure")) recommendation = "propose_join";
  else if (pressure.includes("holder_stalled")) recommendation = "propose_split_review";
  return { hardTriggers: hard, comparison, pressure, missing, recommendation, authorizes: false };
}
