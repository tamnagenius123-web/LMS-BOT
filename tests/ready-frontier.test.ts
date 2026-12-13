import assert from "node:assert/strict";
import test from "node:test";
import type { LaneProfile } from "../packages/contracts/src/claim-lease.js";
import type { TaskEnvelope, TaskStage } from "../packages/contracts/src/task-envelope.js";
import { ack, emptyBook, type LeaseBook, type LeaseResult } from "../packages/core/src/claim-lease.js";
import { rankBottlenecks } from "../packages/core/src/bottleneck.js";
import { computeFrontier, frontierEvent } from "../packages/core/src/ready-frontier.js";
import { completeStage, fanOut } from "../packages/core/src/task-lanes.js";
import { checkpointFromEnvelope, type TaskCheckpoint } from "../packages/core/src/task-scheduler.js";

const MIN = 60_000;
const at = (minutes: number) => Date.parse("2026-12-13T00:00:00Z") + minutes * MIN;
const sub = (id: string, dependsOn: readonly string[] = []): TaskStage => ({
  stageId: id, executor: { executorId: "subagent", boundaryRef: null }, dependsOn, state: "ready",
  artifacts: [], deadlines: [], verification: [], humanGates: [],
});
// a -> b, a -> c, (b, c) -> d -> f; e is independent.
const env: TaskEnvelope = {
  tenantId: "tenant-a", taskId: "report", state: "ready",
  stages: [sub("e"), sub("f", ["d"]), sub("d", ["b", "c"]), sub("c", ["a"]), sub("b", ["a"]), sub("a")],
};
const lanes: LaneProfile[] = ["l1", "l2", "l3"].map(laneId => ({ laneId, wakeMode: "always-on", executorId: "subagent" }));
const laneMap = new Map(lanes.map(l => [l.laneId, l]));
const ok = (r: LeaseResult): LeaseBook => {
  if (!r.ok) throw new Error(r.reason);
  return r.book;
};
function dispatched(checkpoint: TaskCheckpoint, book: LeaseBook, nowMs: number): LeaseBook {
  const out = fanOut(env, checkpoint, book, lanes, nowMs);
  return out.dispatched.reduce((b, d) => ok(ack(b, d.stageId, d.laneId, d.epoch, nowMs, laneMap)), out.book);
}
function finish(checkpoint: TaskCheckpoint, book: LeaseBook, stageId: string, outcome: "succeeded" | "failed", nowMs: number) {
  const claim = book.claims.find(c => c.stageId === stageId && c.epoch === book.epochs[stageId])!;
  const r = completeStage(env, checkpoint, book, { stageId, laneId: claim.laneId, epoch: claim.epoch, outcome }, nowMs, lanes);
  if (!r.ok) throw new Error(r.reason);
  return r;
}

test("bottleneck priority is the Algorithm A tuple over unfinished stages", () => {
  const ranked = rankBottlenecks(env, checkpointFromEnvelope(env));
  assert.deepEqual(ranked.map(r => [r.stageId, r.criticalPathExposure, r.impact, r.longestRemainingPath, r.descendantCount]), [
    ["a", 4, 4, 4, 4], ["b", 4, 2, 3, 2], ["c", 4, 2, 3, 2], ["d", 4, 1, 2, 1], ["f", 4, 0, 1, 0], ["e", 1, 0, 1, 0],
  ]);
});

test("the frontier is exact for a fixed graph, lanes and clock", () => {
  const view = computeFrontier(env, checkpointFromEnvelope(env), emptyBook(), lanes, at(0));
  assert.deepEqual(view.ready, ["a", "e"]);
  assert.deepEqual(view.blocked, [
    { stageId: "b", reason: "waiting", on: ["a"] }, { stageId: "c", reason: "waiting", on: ["a"] },
    { stageId: "d", reason: "waiting", on: ["b", "c"] }, { stageId: "f", reason: "waiting", on: ["d"] },
  ]);
  assert.deepEqual(view.blockedDescendants, { a: 4, b: 2, c: 2, d: 1, e: 0, f: 0 });
  assert.equal(view.bottleneck, "a");
  assert.deepEqual(view.idleLanes, [
    { laneId: "l1", reason: "ready-work-unassigned" }, { laneId: "l2", reason: "ready-work-unassigned" },
    { laneId: "l3", reason: "ready-work-unassigned" },
  ]);
  assert.deepEqual(frontierEvent(null, view), { kind: "frontier_changed", ready: ["a", "e"], bottleneck: "a" });
});

test("an empty frontier says why and what it waits for; lanes are never silently idle", () => {
  const cp = checkpointFromEnvelope(env);
  const book = dispatched(cp, emptyBook(), at(0));
  const view = computeFrontier(env, cp, book, lanes, at(10));
  assert.deepEqual(view.ready, []);
  assert.deepEqual(view.leaseExpiries, [
    { stageId: "a", laneId: "l1", epoch: 1, expiresAtMs: at(90) }, { stageId: "e", laneId: "l2", epoch: 1, expiresAtMs: at(90) },
  ]);
  assert.deepEqual(view.idleLanes, [{ laneId: "l3", reason: "no-ready-work" }]);
  const before = computeFrontier(env, cp, emptyBook(), lanes, at(0));
  assert.deepEqual(frontierEvent(before, view), {
    kind: "frontier_empty",
    blockedUnits: ["b", "c", "d", "f"],
    reasons: { b: "waiting on a", c: "waiting on a", d: "waiting on b, c", f: "waiting on d" },
    nextExpectedEvent: { kind: "stage-outcome", stageIds: ["a", "e"], leaseCheckAtMs: at(90) },
  });
  assert.equal(frontierEvent(view, computeFrontier(env, cp, book, lanes, at(20))), null);
});

test("a stale lease returns its stage to the frontier", () => {
  const cp = checkpointFromEnvelope(env);
  const book = dispatched(cp, emptyBook(), at(0));
  assert.deepEqual(computeFrontier(env, cp, book, lanes, at(90)).ready, []);
  const stale = computeFrontier(env, cp, book, lanes, at(91));
  assert.deepEqual(stale.ready, ["a", "e"]);
  assert.deepEqual(stale.leaseExpiries, []);
});

test("completion moves the frontier and the bottleneck downstream", () => {
  const cp = checkpointFromEnvelope(env);
  const done = finish(cp, dispatched(cp, emptyBook(), at(0)), "a", "succeeded", at(5));
  const view = computeFrontier(env, done.checkpoint, done.book, lanes, at(6));
  assert.deepEqual(view.ready, ["b", "c"]);
  assert.equal(view.bottleneck, "b");
  assert.deepEqual(view.blockedDescendants, { a: 0, b: 2, c: 2, d: 1, e: 0, f: 0 });
});

test("a failed dependency is surfaced as a dead end, not a silent wait", () => {
  const cp = checkpointFromEnvelope(env);
  let r = finish(cp, dispatched(cp, emptyBook(), at(0)), "a", "failed", at(5));
  r = finish(r.checkpoint, r.book, "e", "succeeded", at(6));
  const view = computeFrontier(env, r.checkpoint, r.book, lanes, at(7));
  assert.deepEqual(view.ready, []);
  assert.deepEqual(view.blocked.map(b => [b.stageId, b.reason, b.on]), [
    ["b", "dependency-failed", ["a"]], ["c", "dependency-failed", ["a"]], ["d", "waiting", ["b", "c"]], ["f", "waiting", ["d"]],
  ]);
  assert.equal(view.bottleneck, null);
  const event = frontierEvent(null, view);
  assert.ok(event && event.kind === "frontier_empty");
  assert.deepEqual(event.nextExpectedEvent, { kind: "none", reason: "blocked by failed stages: a" });
  assert.equal(event.reasons["b"], "dependency a failed");
});

test("a finished task emits no frontier event", () => {
  let cp = checkpointFromEnvelope(env);
  let book = emptyBook();
  for (const [i, id] of ["a", "e", "b", "c", "d", "f"].entries()) {
    book = dispatched(cp, book, at(i * 2));
    ({ checkpoint: cp, book } = finish(cp, book, id, "succeeded", at(i * 2 + 1)));
  }
  const view = computeFrontier(env, cp, book, lanes, at(20));
  assert.equal(view.complete, true);
  assert.equal(frontierEvent(null, view), null);
});

test("fan-out gives a scarce lane to the bottleneck, not to the first stage listed", () => {
  const out = fanOut(env, checkpointFromEnvelope(env), emptyBook(), lanes, at(0), 1);
  assert.deepEqual(out.dispatched.map(d => d.stageId), ["a"]);
  assert.deepEqual(out.deferred, [{ stageId: "e", reason: "concurrency-bound" }]);
});

test("critical-path exposure outranks a wider but shorter fan-out (tuple, not a scalar product)", () => {
  const wide: TaskEnvelope = {
    tenantId: "tenant-a", taskId: "mixed", state: "ready",
    stages: [sub("h"), ...["x1", "x2", "x3", "x4", "x5"].map(id => sub(id, ["h"])),
      sub("p1"), sub("p2", ["p1"]), sub("p3", ["p2"]), sub("p4", ["p3"])],
  };
  const ranked = rankBottlenecks(wide, checkpointFromEnvelope(wide));
  assert.deepEqual(ranked.slice(0, 5).map(r => [r.stageId, r.criticalPathExposure, r.impact]), [
    ["p1", 4, 3], ["p2", 4, 2], ["p3", 4, 1], ["p4", 4, 0], ["h", 2, 5],
  ]);
  assert.equal(computeFrontier(wide, checkpointFromEnvelope(wide), emptyBook(), lanes, at(0)).bottleneck, "p1");
});
