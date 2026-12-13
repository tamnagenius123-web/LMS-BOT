import { DEFAULT_LEASE_PARAMS, type LaneProfile, type LeaseParams } from "../../contracts/src/claim-lease.js";
import type { TaskEnvelope } from "../../contracts/src/task-envelope.js";
import { ackTtlMinutes, claimState, type LeaseBook } from "./claim-lease.js";
import { rankBottlenecks } from "./bottleneck.js";
import { LANES_PER_TASK } from "./task-lanes.js";
import { scheduleTask, type TaskCheckpoint } from "./task-scheduler.js";

// Ready frontier and bottleneck signal (AR03). A stage is ready when
// every dependency has succeeded and no live lease holds it (Offered,
// Active or Working); a stale lease is re-offerable, so its stage is
// ready again. Bottleneck priority is the D19 Algorithm A tuple, not
// the Round 4 scalar B = D x W x A: (critical-path exposure, downstream
// impact over unfinished descendants, longest remaining path,
// descendant count, stage ID). Every idle lane carries a reason, and an
// empty frontier names what it waits for, so no lane idles silently.
// Mirrors tools/tracker/src/graph.ts computeFrontier on the product
// side (product packages cannot import tools/).

export interface BlockedStage {
  readonly stageId: string;
  readonly reason: "waiting" | "dependency-failed" | "waiting-for-human";
  readonly on: readonly string[];
}

export type IdleReason = "ready-work-unassigned" | "concurrency-bound" | "no-ready-work" | "no-ready-work-for-executor";

export interface FrontierView {
  readonly complete: boolean;
  readonly ready: readonly string[];
  readonly blocked: readonly BlockedStage[];
  readonly blockedDescendants: Readonly<Record<string, number>>;
  readonly bottleneck: string | null;
  readonly leaseExpiries: readonly { stageId: string; laneId: string; epoch: number; expiresAtMs: number }[];
  readonly idleLanes: readonly { laneId: string; reason: IdleReason }[];
  /** Stages whose failure leaves descendants with no way forward. */
  readonly failed: readonly string[];
}

export type FrontierEvent =
  | { readonly kind: "frontier_changed"; readonly ready: readonly string[]; readonly bottleneck: string | null }
  | {
    readonly kind: "frontier_empty";
    readonly blockedUnits: readonly string[];
    readonly reasons: Readonly<Record<string, string>>;
    readonly nextExpectedEvent:
      | { readonly kind: "stage-outcome"; readonly stageIds: readonly string[]; readonly leaseCheckAtMs: number }
      | { readonly kind: "none"; readonly reason: string };
  };

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const LIVE = new Set(["Offered", "Active", "Working"]);

export function computeFrontier(
  envelope: TaskEnvelope, checkpoint: TaskCheckpoint, book: LeaseBook, lanes: readonly LaneProfile[], nowMs: number,
  maxLanes: number = LANES_PER_TASK, params: LeaseParams = DEFAULT_LEASE_PARAMS,
): FrontierView {
  const view = scheduleTask(envelope, checkpoint);
  const laneById = new Map(lanes.map(l => [l.laneId, l]));
  const ranked = rankBottlenecks(envelope, checkpoint);
  const rank = new Map(ranked.map((r, i) => [r.stageId, i]));
  const failed = envelope.stages.filter(s => checkpoint.stages[s.stageId] === "failed").map(s => s.stageId);
  const leaseExpiries: FrontierView["leaseExpiries"][number][] = [];
  const busy = new Set<string>();
  const ready: string[] = [];
  for (const stageId of [...view.ready, ...view.resume]) {
    const claim = book.claims.find(c => c.stageId === stageId && c.epoch === book.epochs[stageId]);
    const lane = claim && laneById.get(claim.laneId);
    const state = claim && lane ? claimState(claim, lane, nowMs, params) : null;
    if (!claim || !lane || !state || !LIVE.has(state)) {
      ready.push(stageId);
      continue;
    }
    busy.add(lane.laneId);
    const human = lane.wakeMode === "human";
    const bound = claim.ackedAtMs === null ? ackTtlMinutes(lane, params)
      : human ? params.humanContactAfterMinutes : params.stalledAfterMinutes;
    const seen = claim.ackedAtMs === null ? claim.offeredAtMs
      : Math.max(claim.ackedAtMs, claim.lastAliveMs ?? 0, claim.lastProgressMs ?? 0);
    leaseExpiries.push({ stageId, laneId: lane.laneId, epoch: claim.epoch, expiresAtMs: seen + bound * 60_000 });
  }
  ready.sort((a, b) => rank.get(a)! - rank.get(b)!);
  leaseExpiries.sort((a, b) => a.expiresAtMs - b.expiresAtMs || byId(a.stageId, b.stageId));
  const blocked: BlockedStage[] = envelope.stages
    .filter(s => view.blocked.includes(s.stageId) || checkpoint.stages[s.stageId] === "waiting-for-human")
    .map(s => {
      if (checkpoint.stages[s.stageId] === "waiting-for-human") return { stageId: s.stageId, reason: "waiting-for-human" as const, on: [] };
      const dead = s.dependsOn.filter(d => checkpoint.stages[d] === "failed");
      if (dead.length) return { stageId: s.stageId, reason: "dependency-failed" as const, on: [...dead].sort(byId) };
      return { stageId: s.stageId, reason: "waiting" as const, on: s.dependsOn.filter(d => checkpoint.stages[d] !== "succeeded").sort(byId) };
    })
    .sort((a, b) => byId(a.stageId, b.stageId));
  // A stage behind a failure cannot progress, so it is never the bottleneck.
  const doomed = new Set<string>(failed);
  for (let grew = true; grew;) {
    grew = false;
    for (const s of envelope.stages) {
      if (!doomed.has(s.stageId) && s.dependsOn.some(d => doomed.has(d))) doomed.add(s.stageId), grew = true;
    }
  }
  const bottleneck = ranked.find(r => r.impact > 0 && !doomed.has(r.stageId))?.stageId ?? null;
  const inFlight = leaseExpiries.length;
  const idleLanes = lanes.filter(l => !busy.has(l.laneId)).map(lane => {
    const fits = ready.some(id => envelope.stages.find(s => s.stageId === id)?.executor?.executorId === lane.executorId);
    const reason: IdleReason = ready.length === 0 ? "no-ready-work" : !fits ? "no-ready-work-for-executor"
      : inFlight >= maxLanes ? "concurrency-bound" : "ready-work-unassigned";
    return { laneId: lane.laneId, reason };
  });
  const blockedDescendants = Object.fromEntries(envelope.stages.map(s => s.stageId).sort(byId)
    .map(id => [id, ranked.find(r => r.stageId === id)?.impact ?? 0]));
  const complete = envelope.stages.every(s => checkpoint.stages[s.stageId] === "succeeded" || checkpoint.stages[s.stageId] === "failed");
  return { complete, ready, blocked, blockedDescendants, bottleneck, leaseExpiries, idleLanes, failed };
}

// Signal only on change, so an unchanged empty frontier is not re-announced.
export function frontierEvent(previous: FrontierView | null, next: FrontierView): FrontierEvent | null {
  if (next.complete) return null;
  let event: FrontierEvent;
  if (next.ready.length) {
    event = { kind: "frontier_changed", ready: next.ready, bottleneck: next.bottleneck };
  } else {
    const reasons = Object.fromEntries(next.blocked.map(b => [b.stageId,
      b.reason === "waiting" ? "waiting on " + b.on.join(", ")
        : b.reason === "dependency-failed" ? "dependency " + b.on.join(", ") + " failed" : "waiting for the student"]));
    const live = [...new Set(next.leaseExpiries.map(e => e.stageId))].sort(byId);
    event = {
      kind: "frontier_empty", blockedUnits: next.blocked.map(b => b.stageId), reasons,
      nextExpectedEvent: live.length
        ? { kind: "stage-outcome", stageIds: live, leaseCheckAtMs: next.leaseExpiries[0]!.expiresAtMs }
        : { kind: "none", reason: next.failed.length ? "blocked by failed stages: " + next.failed.join(", ") : "waiting for the student" },
    };
  }
  const prior = previous && frontierEvent(null, previous);
  return prior && JSON.stringify(prior) === JSON.stringify(event) ? null : event;
}
