// Tracker core types. The vocabulary is the D19-adopted tracker/OM
// vocabulary (Astra Pro tracker answer section 4): two-level state —
// WorkItem lifecycle and Claim lifecycle are separate machines, and
// Stalled is a Claim state, never a WorkItem state. The board
// (docs/design/demo-snippets/roadmap/units.json) is the only authority
// for work definition and completion; everything here is a derived
// projection over the board plus coordination events.

import type { Command as NegotiationCommand } from "../../orchestration/kernel/negotiation.js";

export type { NegotiationCommand };

export type BoardState = "merged" | "claimed" | "unclaimed" | "blocked_source";

export interface BoardClaim {
  readonly owner: string;
}

export interface BoardBlock {
  readonly state: string;
  readonly reason: string;
}

export interface BoardUnit {
  readonly unit_id: string;
  readonly version: string;
  readonly title: string;
  readonly predecessors: readonly string[];
  readonly lane: string;
  readonly state: BoardState;
  readonly claim: BoardClaim | null;
  readonly block: BoardBlock | null;
}

export interface Board {
  readonly revision: number;
  readonly units: readonly BoardUnit[];
}

// The work class of a unit is its board lane in v1 (the design's
// work-class axis refines lane x size later; the lane is the only
// class signal the board itself carries).
export type WorkClass = string;

export type WakeMode = "webhook" | "polling" | "always-on" | "human";

export interface AgentProfile {
  readonly agentId: string;
  readonly wakeMode: WakeMode;
  /** Measured polling interval; required for the polling TTL class. */
  readonly pollIntervalMinutes?: number;
  readonly capabilities: readonly string[];
  /** WIP admission cap, in estimated remaining hours (Algorithm C). */
  readonly capacityWipHours: number;
  /** Work classes the agent accepts unattended offers for (opt-in). */
  readonly autoAccept: readonly string[];
  readonly verifierEligible?: boolean;
  /** May take work outside its capability list at a cost penalty
   * (Algorithm D); never gains verifier eligibility from this. */
  readonly generalist?: boolean;
  /** "supervisor" = may decide escalated claim negotiations (the PM role). */
  readonly roles?: readonly string[];
}

/** Three-point estimate in hours (PERT, Algorithm F). */
export interface Estimate {
  readonly optimistic: number;
  readonly mostLikely: number;
  readonly pessimistic: number;
}

// Coordination events: the structured-message event log of the design
// (room_tracker transport). The tracker consumes them as data; it does
// not care which transport carried them. `at` is an ISO 8601 timestamp.
export type HelpReason =
  | "overrun"
  | "blocked-external"
  | "needs-skill"
  | "needs-verifier"
  | "stuck";

export type CoordinationEvent =
  | { readonly kind: "assignment"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly agentId: string; readonly epoch: number }
  | { readonly kind: "ack"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly agentId: string; readonly epoch: number }
  | { readonly kind: "claim"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly agentId: string; readonly role: "primary" | "collaborator" | "verifier"; readonly epoch: number; readonly writeScope?: readonly string[]; readonly sha?: string }
  | { readonly kind: "heartbeat"; readonly eventId: string; readonly at: string; readonly agentId: string; readonly signal: "alive" | "progress"; readonly unitId?: string }
  | { readonly kind: "release"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly agentId: string }
  | { readonly kind: "transfer"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly fromAgentId: string; readonly toAgentId: string }
  | { readonly kind: "complete"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly agentId: string }
  | { readonly kind: "help"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly agentId: string; readonly reason: HelpReason }
  | { readonly kind: "help-close"; readonly eventId: string; readonly at: string; readonly unitId: string }
  | { readonly kind: "estimate"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly agentId: string; readonly estimate: Estimate }
  | { readonly kind: "review"; readonly eventId: string; readonly at: string; readonly unitId: string; readonly state: "open" | "closed" }
  // Claim negotiation (owner revision 2026-11-30): one orchestration-kernel
  // command per event — open / respond / counter / accept_counter /
  // escalate / supervise / withdraw / commit. See negotiation.ts.
  | { readonly kind: "negotiation"; readonly eventId: string; readonly at: string; readonly command: NegotiationCommand };

export type WorkItemState =
  | "Unclaimed"
  | "Ready"
  | "Assigned"
  | "Claimed"
  | "Working"
  | "Blocked"
  | "NeedsHelp"
  | "UnderReview"
  | "BlockedSource"
  | "Done";

export type ClaimState =
  | "Offered"
  | "Active"
  | "Working"
  | "Stalled"
  | "AwaitingContact"
  | "Released"
  | "Transferred"
  | "Completed"
  | "Expired";

export interface TrackerParams {
  /** ACK TTL per wake mode, minutes (Algorithm H initial parameters). */
  readonly ackTtlMinutes: Readonly<{ webhook: number; alwaysOn: number; human: number; pollingMultiplier: number }>;
  /** Heartbeat freshness bound for the stalled demotion, machine modes. */
  readonly stalledAfterMinutes: number;
  /** Human-mode silence bound before AwaitingContact, minutes (24h). */
  readonly humanContactAfterMinutes: number;
  /** Algorithm C aging: one bonus step per interval, capped. */
  readonly agingIntervalMinutes: number;
  readonly maxAgeBonus: number;
  /** H4: pair re-assignment cooldown after release/transfer, minutes. */
  readonly reassignmentCooldownMinutes: number;
  /** Algorithm F recent-progress window, minutes. */
  readonly recentProgressWindowMinutes: number;
  /** Optional system-wide CONWIP cap on active work items (Algorithm I). */
  readonly systemWipCap: number | null;
  /** Claim negotiation windows, minutes, and the yield margin alpha. The
   * holder/counter/supervisor windows are at least the webhook ACK TTL so a
   * correctly sleeping agent is not escalated for silence (blank B07). */
  readonly negotiation: Readonly<{ overallMinutes: number; holderResponseMinutes: number; supervisorResponseMinutes: number; counterMinutes: number; yieldAlpha: number }>;
}

export const DEFAULT_PARAMS: TrackerParams = {
  ackTtlMinutes: { webhook: 30, alwaysOn: 15, human: 24 * 60, pollingMultiplier: 3 },
  stalledAfterMinutes: 90,
  humanContactAfterMinutes: 24 * 60,
  agingIntervalMinutes: 24 * 60,
  maxAgeBonus: 5,
  reassignmentCooldownMinutes: 2 * 60,
  recentProgressWindowMinutes: 90,
  systemWipCap: null,
  negotiation: { overallMinutes: 120, holderResponseMinutes: 30, supervisorResponseMinutes: 30, counterMinutes: 30, yieldAlpha: 1.5 },
};

// OM action contract (tracker answer section 1.12): algorithms propose
// typed actions; an executor revalidates before writing. This module
// only ever proposes — it writes nothing to the board or the ledger.
export type OMAction =
  | { readonly type: "assign"; readonly workItemId: string; readonly agentId: string; readonly reason?: string }
  | { readonly type: "split_proposal"; readonly workItemId: string; readonly partitions: readonly (readonly string[])[] }
  | { readonly type: "collaborator_offer"; readonly workItemId: string; readonly reason: string }
  | { readonly type: "escalate"; readonly target: "pm" | "owner"; readonly workItemId?: string; readonly reason: string }
  | { readonly type: "open_needs_help"; readonly workItemId: string; readonly reason: string; readonly idempotencyKey?: string }
  | { readonly type: "reorder_queue"; readonly orderedIds: readonly string[] }
  | { readonly type: "notify"; readonly principal: string; readonly eventId: string }
  | { readonly type: "hold_release"; readonly reason: string }
  | { readonly type: "report_bottleneck"; readonly station: string; readonly reason: string }
  | { readonly type: "negotiation_proposal"; readonly workItemId: string; readonly negotiationId: string; readonly recommendation: string; readonly reasons: readonly string[] };

export interface OMContext {
  readonly graphSnapshotHash: string;
  readonly rulesetVersion: string;
  readonly algorithmVersion: string;
  readonly evaluatedAt: string;
}

export interface OMDecision {
  readonly context: OMContext;
  readonly actions: readonly OMAction[];
  readonly evidenceRefs: readonly string[];
  readonly abstentions: readonly string[];
  readonly guardResults: readonly string[];
}

export const RULESET_VERSION = "tracker-om-v1";
export const ALGORITHM_VERSION = "1.0.0";

export function omContext(snapshotHash: string, evaluatedAt: string): OMContext {
  return {
    graphSnapshotHash: snapshotHash,
    rulesetVersion: RULESET_VERSION,
    algorithmVersion: ALGORITHM_VERSION,
    evaluatedAt,
  };
}
