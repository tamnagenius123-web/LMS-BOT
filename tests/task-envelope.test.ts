import assert from "node:assert/strict";
import test from "node:test";
import { assertTaskEnvelope, type TaskEnvelope, type TaskStage } from "../packages/contracts/src/task-envelope.js";

const stage = (over: Partial<TaskStage> = {}): TaskStage => ({
  stageId: "draft",
  dependsOn: [],
  state: "ready",
  artifacts: [{ role: "input", ref: { tenantId: "tenant-a", artifactId: "brief", revisionId: "rev-1" }, required: true }],
  deadlines: [{ kind: "start", at: "2026-11-30T00:00:00Z" }, { kind: "due", at: "2026-12-01T00:00:00Z" }],
  verification: [{ requirementId: "sources-present", satisfied: false }],
  humanGates: [{ gateId: "final-review", requirement: "The user reviews the draft.", approvedByUserId: null }],
  ...over,
});

const envelope = (stages: readonly TaskStage[], state: TaskEnvelope["state"] = "ready"): TaskEnvelope => ({
  tenantId: "tenant-a", taskId: "task-1", state, stages,
});

test("a stage keeps its dependency, artifact, deadline, verification and human gate", () => {
  assert.doesNotThrow(() => assertTaskEnvelope(envelope([
    stage(),
    stage({ stageId: "verify", dependsOn: ["draft"], state: "blocked", artifacts: [], humanGates: [] }),
  ])));
});

test("a cycle, a missing artifact, an open gate on success, and a crossed tenant are refused", () => {
  assert.throws(() => assertTaskEnvelope(envelope([
    stage({ dependsOn: ["verify"] }),
    stage({ stageId: "verify", dependsOn: ["draft"] }),
  ])), /cyclic/);
  assert.throws(() => assertTaskEnvelope(envelope([
    stage({ artifacts: [{ role: "input", ref: null, required: true }] }),
  ])), /required input/);
  assert.throws(() => assertTaskEnvelope(envelope([
    stage({ state: "succeeded" }),
  ], "succeeded")), /human gate/);
  assert.throws(() => assertTaskEnvelope(envelope([
    stage({ artifacts: [{ role: "output", ref: { tenantId: "other", artifactId: "x", revisionId: "r" }, required: false }] }),
  ])), /tenants/);
});
