import assert from "node:assert/strict";
import test from "node:test";
import type { LaneProfile } from "../packages/contracts/src/claim-lease.js";
import type { TaskEnvelope, TaskStage } from "../packages/contracts/src/task-envelope.js";
import { emptyBook } from "../packages/core/src/claim-lease.js";
import { nativeBottleneckSignal, nativeReadyFrontier, type FrontierSnapshot } from "../packages/core/src/harness/components.js";
import type { BottleneckSignalPort, ReadyFrontierPort } from "../packages/core/src/harness/task-graph.js";
import { checkpointFromEnvelope } from "../packages/core/src/task-scheduler.js";

const sub = (id: string, dependsOn: readonly string[] = []): TaskStage => ({
  stageId: id, executor: { executorId: "subagent", boundaryRef: null }, dependsOn, state: "ready",
  artifacts: [], deadlines: [], verification: [], humanGates: [],
});
const envelope: TaskEnvelope = {
  tenantId: "tenant-a", taskId: "report", state: "ready",
  stages: [sub("e"), sub("c", ["a"]), sub("b", ["a"]), sub("a")],
};
const lanes: LaneProfile[] = [{ laneId: "l1", wakeMode: "always-on", executorId: "subagent" }];
const snapshot: FrontierSnapshot = {
  graphRevision: 7, envelope, checkpoint: checkpointFromEnvelope(envelope), book: emptyBook(), lanes,
  nowMs: Date.parse("2026-12-13T00:00:00Z"),
};
const store = new Map<number, FrontierSnapshot>([[7, snapshot], [8, { ...snapshot, graphRevision: 9 }]]);
const source = async (revision: number) => store.get(revision) ?? null;

test("the OR05 ready-frontier port answers with the AR03 ready set for that revision", async () => {
  const port: ReadyFrontierPort = nativeReadyFrontier(source);
  assert.equal(port.version, 1);
  assert.deepEqual(await port.frontier(7), { graphRevision: 7, ready: ["a", "e"] });
});

test("the OR05 bottleneck port ranks blocking stages by the Algorithm A tuple", async () => {
  const port: BottleneckSignalPort = nativeBottleneckSignal(source);
  assert.equal(port.version, 1);
  assert.deepEqual(await port.rank({ graphRevision: 7 }), [{ stageId: "a", signalRef: "ar03-bottleneck/v1/7/a/2,2,2,2" }]);
});

test("an unknown or mismatched graph revision is refused, never answered from another revision", async () => {
  await assert.rejects(nativeReadyFrontier(source).frontier(6), /no snapshot for graph revision 6/);
  await assert.rejects(nativeReadyFrontier(source).frontier(8), /snapshot is for graph revision 9, not 8/);
  await assert.rejects(nativeBottleneckSignal(source).rank({ graphRevision: 8 }), /not 8/);
});
