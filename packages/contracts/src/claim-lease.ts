import type { ExecutorId } from "./executor-inventory.js";

// Runtime claim vocabulary (AR02, owner decision D19). One vocabulary
// governs the product runtime and workroom coordination; its in-repo
// statement is tools/tracker/src/types.ts and tools/tracker/README.md
// (Algorithm H). It is defined again here, once for the product side,
// because product packages cannot import dev tooling: tools/ is outside
// the product tsconfig and the tracker pulls in the orchestration kernel.
// Keep the two lists and the default parameters identical.

export const WORK_ITEM_STATES = [
  "Unclaimed", "Ready", "Assigned", "Claimed", "Working", "Blocked", "NeedsHelp", "UnderReview", "BlockedSource", "Done",
] as const;
export type WorkItemState = (typeof WORK_ITEM_STATES)[number];

export const CLAIM_STATES = [
  "Offered", "Active", "Working", "Stalled", "AwaitingContact", "Released", "Transferred", "Completed", "Expired",
] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];

export type WakeMode = "webhook" | "polling" | "always-on" | "human";

// A lane runs stages of exactly one AR01 executor class.
export interface LaneProfile {
  readonly laneId: string;
  readonly wakeMode: WakeMode;
  readonly executorId: ExecutorId;
  /** Measured polling interval; required for the polling ACK TTL class. */
  readonly pollIntervalMinutes?: number;
}

export interface LeaseParams {
  readonly ackTtlMinutes: Readonly<{ webhook: number; alwaysOn: number; human: number; pollingMultiplier: number }>;
  /** Heartbeat freshness bound for machine wake modes; silence past it is Stalled. */
  readonly stalledAfterMinutes: number;
  /** Human wake mode bound; silence past it is AwaitingContact. */
  readonly humanContactAfterMinutes: number;
  /** Pair re-assignment cooldown after release, transfer or fencing. */
  readonly reassignmentCooldownMinutes: number;
}

export const DEFAULT_LEASE_PARAMS: LeaseParams = {
  ackTtlMinutes: { webhook: 30, alwaysOn: 15, human: 24 * 60, pollingMultiplier: 3 },
  stalledAfterMinutes: 90,
  humanContactAfterMinutes: 24 * 60,
  reassignmentCooldownMinutes: 2 * 60,
};
