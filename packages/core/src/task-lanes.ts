import type { LaneProfile, LeaseParams } from "../../contracts/src/claim-lease.js";
import { DEFAULT_LEASE_PARAMS } from "../../contracts/src/claim-lease.js";
import type { TaskEnvelope } from "../../contracts/src/task-envelope.js";
import { claimState, commit, offer, type LeaseBook, type LeaseRefusal } from "./claim-lease.js";
import { rankBottlenecks } from "./bottleneck.js";
import { recordStageOutcome, scheduleTask, type TaskCheckpoint } from "./task-scheduler.js";

// Parallel task lanes (AR02). Fan-out offers the OR02 ready stages, in
// AR03 bottleneck order, to free lanes of each stage's declared AR01
// executor class, never with more live leases per task than the lane
// bound. A stage whose lease
// went stale is offered again under a new epoch. Completion goes
// through the fenced commit before the checkpoint records the outcome,
// so a late writer cannot change the task. Fan-in reports a branch
// group only when every branch is terminal, and names failed branches.

/** Delta section 3.3: logical subagent lanes per task (a conservative default). */
export const LANES_PER_TASK = 4;

export interface LaneDispatch {
  readonly stageId: string;
  readonly laneId: string;
  readonly epoch: number;
}

export type DeferReason = "concurrency-bound" | "no-executor" | "no-free-lane";

export interface FanOut {
  readonly book: LeaseBook;
  readonly dispatched: readonly LaneDispatch[];
  readonly deferred: readonly { readonly stageId: string; readonly reason: DeferReason }[];
}

const LIVE = new Set(["Offered", "Active", "Working"]);

export function fanOut(
  envelope: TaskEnvelope, checkpoint: TaskCheckpoint, book: LeaseBook, lanes: readonly LaneProfile[], nowMs: number,
  maxLanes: number = LANES_PER_TASK, params: LeaseParams = DEFAULT_LEASE_PARAMS,
): FanOut {
  if (!Number.isInteger(maxLanes) || maxLanes < 1) throw new Error("the lane bound must be a positive integer");
  const byId = new Map(lanes.map(lane => [lane.laneId, lane]));
  const liveOn = (stageId: string) => {
    const claim = book.claims.find(c => c.stageId === stageId && c.epoch === book.epochs[stageId]);
    const lane = claim && byId.get(claim.laneId);
    return claim && lane && LIVE.has(claimState(claim, lane, nowMs, params)) ? claim : undefined;
  };
  const view = scheduleTask(envelope, checkpoint);
  const busy = new Set<string>();
  let inFlight = 0;
  const open: string[] = [];
  for (const stageId of [...view.ready, ...view.resume]) {
    const live = liveOn(stageId);
    if (live) {
      busy.add(live.laneId);
      inFlight++;
    } else open.push(stageId);
  }
  let next = book;
  const dispatched: LaneDispatch[] = [];
  const deferred: { stageId: string; reason: DeferReason }[] = [];
  // AR03: offer in bottleneck order, so the most critical ready stage is never queued behind a lesser one.
  const order = new Map(rankBottlenecks(envelope, checkpoint).map((r, i) => [r.stageId, i]));
  const candidates = envelope.stages.filter(s => open.includes(s.stageId)).sort((a, b) => order.get(a.stageId)! - order.get(b.stageId)!);
  for (const stage of candidates) {
    if (!stage.executor) {
      deferred.push({ stageId: stage.stageId, reason: "no-executor" });
      continue;
    }
    if (inFlight >= maxLanes) {
      deferred.push({ stageId: stage.stageId, reason: "concurrency-bound" });
      continue;
    }
    let placed = false;
    for (const lane of lanes) {
      if (lane.executorId !== stage.executor.executorId || busy.has(lane.laneId)) continue;
      const result = offer(next, stage.stageId, lane.laneId, nowMs, byId, params);
      if (!result.ok) continue;
      next = result.book;
      busy.add(lane.laneId);
      inFlight++;
      dispatched.push({ stageId: stage.stageId, laneId: lane.laneId, epoch: next.epochs[stage.stageId]! });
      placed = true;
      break;
    }
    if (!placed) deferred.push({ stageId: stage.stageId, reason: "no-free-lane" });
  }
  return { book: next, dispatched, deferred };
}

export type Completion =
  | { readonly ok: true; readonly book: LeaseBook; readonly checkpoint: TaskCheckpoint }
  | { readonly ok: false; readonly reason: LeaseRefusal };

export function completeStage(
  envelope: TaskEnvelope, checkpoint: TaskCheckpoint, book: LeaseBook,
  done: LaneDispatch & { readonly outcome: "succeeded" | "failed" }, nowMs: number,
  lanes: readonly LaneProfile[], params: LeaseParams = DEFAULT_LEASE_PARAMS,
): Completion {
  const fenced = commit(book, done.stageId, done.laneId, done.epoch, nowMs, new Map(lanes.map(l => [l.laneId, l])), params);
  if (!fenced.ok) return fenced;
  return { ok: true, book: fenced.book, checkpoint: recordStageOutcome(envelope, checkpoint, done.stageId, done.outcome) };
}

export interface FanIn {
  readonly status: "waiting" | "succeeded" | "partial-failure";
  readonly succeeded: readonly string[];
  readonly failed: readonly string[];
  readonly pending: readonly string[];
}

export function fanIn(checkpoint: TaskCheckpoint, branches: readonly string[]): FanIn {
  const succeeded: string[] = [];
  const failed: string[] = [];
  const pending: string[] = [];
  for (const id of branches) {
    const state = checkpoint.stages[id];
    if (state === undefined) throw new Error("branch " + id + " is not in the task");
    (state === "succeeded" ? succeeded : state === "failed" ? failed : pending).push(id);
  }
  const status = pending.length ? "waiting" : failed.length ? "partial-failure" : "succeeded";
  return { status, succeeded, failed, pending };
}
