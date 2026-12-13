import assert from "node:assert/strict";
import test from "node:test";
import type { LaneProfile } from "../packages/contracts/src/claim-lease.js";
import type { TaskEnvelope, TaskStage } from "../packages/contracts/src/task-envelope.js";
import { ack, emptyBook, heartbeat, type LeaseBook, type LeaseResult } from "../packages/core/src/claim-lease.js";
import { completeStage, fanIn, fanOut, LANES_PER_TASK } from "../packages/core/src/task-lanes.js";
import { checkpointFromEnvelope, type TaskCheckpoint } from "../packages/core/src/task-scheduler.js";

const MIN = 60_000;
const at = (minutes: number) => Date.parse("2026-12-13T00:00:00Z") + minutes * MIN;
const sub = (id: string, dependsOn: readonly string[] = []): TaskStage => ({
  stageId: id, executor: { executorId: "subagent", boundaryRef: null }, dependsOn, state: "ready",
  artifacts: [], deadlines: [], verification: [], humanGates: [],
});
const lane = (laneId: string, executorId: LaneProfile["executorId"] = "subagent"): LaneProfile =>
  ({ laneId, wakeMode: "always-on", executorId });
const lanes = ["l1", "l2", "l3", "l4", "l5", "l6"].map(id => lane(id));
const laneMap = new Map(lanes.concat(lane("k1")).map(l => [l.laneId, l]));
function ok(result: LeaseResult): LeaseBook {
  if (!result.ok) throw new Error("expected ok, got " + result.reason);
  return result.book;
}
const wide: TaskEnvelope = {
  tenantId: "tenant-a", taskId: "essay", state: "ready",
  stages: ["s1", "s2", "s3", "s4", "s5", "s6"].map(id => sub(id)).concat(sub("merge", ["s1", "s2", "s3", "s4", "s5", "s6"])),
};

function dispatchAll(env: TaskEnvelope, pool: readonly LaneProfile[], nowMs: number, book: LeaseBook = emptyBook()) {
  const checkpoint = checkpointFromEnvelope(env);
  const out = fanOut(env, checkpoint, book, pool, nowMs);
  let next = out.book;
  for (const d of out.dispatched) next = ok(ack(next, d.stageId, d.laneId, d.epoch, nowMs, laneMap));
  return { ...out, book: next, checkpoint };
}

function done(env: TaskEnvelope, checkpoint: TaskCheckpoint, book: LeaseBook, stageId: string, laneId: string, epoch: number,
  outcome: "succeeded" | "failed", nowMs: number) {
  const result = completeStage(env, checkpoint, book, { stageId, laneId, epoch, outcome }, nowMs, lanes);
  if (!result.ok) throw new Error("expected completion, got " + result.reason);
  return result;
}

test("fan-out never runs more lanes than the per-task bound", () => {
  assert.equal(LANES_PER_TASK, 4);
  const first = dispatchAll(wide, lanes, at(0));
  assert.deepEqual(first.dispatched.map(d => [d.stageId, d.laneId, d.epoch]), [
    ["s1", "l1", 1], ["s2", "l2", 1], ["s3", "l3", 1], ["s4", "l4", 1],
  ]);
  assert.deepEqual(first.deferred, [{ stageId: "s5", reason: "concurrency-bound" }, { stageId: "s6", reason: "concurrency-bound" }]);
  assert.deepEqual(fanOut(wide, first.checkpoint, first.book, lanes, at(1)).dispatched, []);
  const after = done(wide, first.checkpoint, first.book, "s2", "l2", 1, "succeeded", at(2));
  const second = fanOut(wide, after.checkpoint, after.book, lanes, at(3));
  assert.deepEqual(second.dispatched.map(d => [d.stageId, d.laneId]), [["s5", "l2"]]);
  assert.deepEqual(second.deferred, [{ stageId: "s6", reason: "concurrency-bound" }]);
});

test("a stage goes only to a free lane of its declared executor class", () => {
  const env: TaskEnvelope = {
    tenantId: "tenant-a", taskId: "sheet", state: "ready",
    stages: [
      { ...sub("calc"), executor: { executorId: "python-kernel", boundaryRef: "packages/contracts/src/python.ts" } },
      { ...sub("plan"), executor: undefined }, sub("review"), sub("notes"),
    ],
  };
  const out = dispatchAll(env, [lane("k1", "subagent")], at(0));
  // Independent stages tie on the AR03 bottleneck tuple, so they are offered in stage ID order.
  assert.deepEqual(out.dispatched.map(d => [d.stageId, d.laneId]), [["notes", "k1"]]);
  assert.deepEqual(out.deferred, [
    { stageId: "calc", reason: "no-free-lane" }, { stageId: "plan", reason: "no-executor" }, { stageId: "review", reason: "no-free-lane" },
  ]);
});

test("fan-in waits for every branch and surfaces a partial failure", () => {
  const env: TaskEnvelope = { ...wide, stages: wide.stages.slice(0, 3) };
  const branches = ["s1", "s2", "s3"];
  const run = dispatchAll(env, lanes, at(0));
  assert.deepEqual(fanIn(run.checkpoint, branches), { status: "waiting", succeeded: [], failed: [], pending: branches });
  const a = done(env, run.checkpoint, run.book, "s1", "l1", 1, "succeeded", at(1));
  const b = done(env, a.checkpoint, a.book, "s2", "l2", 1, "failed", at(2));
  assert.deepEqual(fanIn(b.checkpoint, branches), { status: "waiting", succeeded: ["s1"], failed: ["s2"], pending: ["s3"] });
  const c = done(env, b.checkpoint, b.book, "s3", "l3", 1, "succeeded", at(3));
  assert.deepEqual(fanIn(c.checkpoint, branches), { status: "partial-failure", succeeded: ["s1", "s3"], failed: ["s2"], pending: [] });
  const all = done(env, b.checkpoint, b.book, "s3", "l3", 1, "succeeded", at(3));
  assert.deepEqual(fanIn({ ...all.checkpoint, stages: { ...all.checkpoint.stages, s2: "succeeded" } }, branches).status, "succeeded");
  assert.throws(() => fanIn(c.checkpoint, ["missing"]), /not in the task/);
});

test("a stalled lane's stage is re-offered and the late writer cannot commit", () => {
  const env: TaskEnvelope = { ...wide, stages: wide.stages.slice(0, 1) };
  const run = dispatchAll(env, lanes.slice(0, 2), at(0));
  const alive = heartbeat(run.book, "s1", "l1", 1, "alive", at(60));
  assert.ok(alive.ok);
  assert.deepEqual(fanOut(env, run.checkpoint, alive.book, lanes.slice(0, 2), at(150)).dispatched, []);
  const again = fanOut(env, run.checkpoint, alive.book, lanes.slice(0, 2), at(151));
  assert.deepEqual(again.dispatched.map(d => [d.stageId, d.laneId, d.epoch]), [["s1", "l2", 2]]);
  const late = completeStage(env, run.checkpoint, again.book, { stageId: "s1", laneId: "l1", epoch: 1, outcome: "succeeded" }, at(152), lanes);
  assert.deepEqual(late, { ok: false, reason: "stale-epoch" });
  const taken = ok(ack(again.book, "s1", "l2", 2, at(152), laneMap));
  const fin = done(env, run.checkpoint, taken, "s1", "l2", 2, "succeeded", at(153));
  assert.equal(fin.checkpoint.stages["s1"], "succeeded");
});

test("the same inputs and clock give the same lane plan", () => {
  const one = dispatchAll(wide, lanes, at(0));
  const two = dispatchAll(wide, lanes, at(0));
  assert.deepEqual(one.book, two.book);
  assert.deepEqual(one.deferred, two.deferred);
});
