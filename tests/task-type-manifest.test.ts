import assert from "node:assert/strict";
import test from "node:test";

import {
  REGISTERED_TASK_TYPES,
  TASK_TYPE_SOURCE_IDS,
  TRANSCRIPTION_SHAPES,
  validateManifestGraph,
  validateTaskTypeManifest,
  type TaskTypeManifest,
} from "../packages/contracts/src/task-type-manifest.js";

const notice: TaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "notice-calendar-extraction",
  inputs: ["notices", "course identity"],
  evidencePrerequisites: [
    "exact notice body",
    "publication time",
    "date expressions",
    "timezone assumptions",
    "source revision",
  ],
  stages: [
    { stageId: "acquire", description: "Acquire source notices", execution: "deterministic", dependsOn: [] },
    { stageId: "normalize", description: "Normalize full notice bodies", execution: "deterministic", dependsOn: ["acquire"] },
    { stageId: "classify", description: "Classify each notice", execution: "reasoning", dependsOn: ["normalize"] },
    { stageId: "extract", description: "Extract events", execution: "reasoning", dependsOn: ["classify"] },
    { stageId: "match", description: "Match source identity", execution: "reasoning", dependsOn: ["extract"] },
    { stageId: "validate", description: "Validate dates and times", execution: "deterministic", dependsOn: ["match"] },
    { stageId: "candidate", description: "Generate source-linked candidates", execution: "deterministic", dependsOn: ["validate"] },
    { stageId: "deduplicate", description: "Resolve duplicates and conflicts", execution: "deterministic", dependsOn: ["candidate"] },
    { stageId: "calendar-action", description: "Perform only authorized calendar actions", execution: "deterministic", dependsOn: ["deduplicate"] },
    { stageId: "readback", description: "Read back authorized external mutations", execution: "deterministic", dependsOn: ["calendar-action"] },
  ],
  pluginConnections: [
    "Collector",
    "Digest",
    "Browser Agent",
    "explicitly selected Gmail",
    "Google Calendar",
    "DecisionPort",
  ],
  effortProfile: "Medium",
  permittedExecutors: [
    "registered deterministic stages",
    "registered reasoning stages",
  ],
  humanGates: [
    "ambiguous dates",
    "conflicting deadlines",
    "uncertain cancellations",
    "calendar actions outside enabled synchronization policy",
  ],
  retrySemantics: {
    retry: "Retry extraction without reacquiring unchanged evidence",
    idempotency:
      "Stable calendar identities; reconcile uncertain writes before retry",
  },
  outputContracts: [
    "source-linked event candidate",
    "source-linked explicit no-event result",
  ],
  observableCompletion: [
    "candidate or no-event result is source-linked",
    "every authorized mutation has an external event ID and readback",
  ],
  actionGatewayInteraction:
    "Calendar mutation requires existing gateway authorization",

  bk04Interaction:
    "Paid reasoning requires existing BK04 admission",
};

const study: TaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "study-page",
  inputs: ["course inventory", "scoped notebook"],
  evidencePrerequisites: [
    "exact course materials",
    "notebook-unit mapping",
    "source revision set",
    "house-format revision",
    "relevant confirmed learner preferences",
  ],
  stages: [
    { stageId: "inventory", description: "Inventory course evidence", execution: "deterministic", dependsOn: [] },
    { stageId: "evidence-pack", description: "Build scoped evidence pack", execution: "deterministic", dependsOn: ["inventory"] },
    { stageId: "outline", description: "Generate outline", execution: "reasoning", dependsOn: ["evidence-pack"] },
    { stageId: "unit-fan-out", description: "Identify notebook unit branches", execution: "deterministic", dependsOn: ["outline"] },
    { stageId: "synthesize", description: "Synthesize source-grounded units", execution: "reasoning", dependsOn: ["unit-fan-out"] },
    { stageId: "unit-verify", description: "Verify each notebook unit", execution: "deterministic", dependsOn: ["synthesize"] },
    { stageId: "assemble", description: "Assemble verified notebook units", execution: "deterministic", dependsOn: ["unit-verify"] },
    { stageId: "integrity", description: "Verify citations and integrity", execution: "deterministic", dependsOn: ["assemble"] },
    { stageId: "publish", description: "Publish the verified approved revision", execution: "deterministic", dependsOn: ["integrity"] },
  ],
  pluginConnections: [
    "Study Worker",
    "Neural Wiki",
    "RAG",
    "document/PDF tools",
    "Python kernel",
    "house-format study-page skill",
  ],
  effortProfile: "High",
  permittedExecutors: [
    "registered deterministic stages",
    "registered reasoning stages",
  ],
  humanGates: ["publication approval where required"],
  retrySemantics: {
    retry: "Retry failed units only",
    idempotency:
      "Source changes invalidate affected descendants only",
  },
  outputContracts: ["study-page draft", "committed final revision"],
  observableCompletion: [
    "all required notebook units exist",
    "citations resolve",
    "house format passes",
    "server-side reading progress is readable",
    "final revision is committed",
  ],
  actionGatewayInteraction:
    "Publication follows existing approval and gateway authority",

  bk04Interaction:
    "Paid synthesis requires existing BK04 admission",
};

test("taxonomy source IDs are stable and transcription is one type with two shapes", () => {
  assert.equal(REGISTERED_TASK_TYPES.length, 11);
  assert.equal(new Set(REGISTERED_TASK_TYPES).size, 11);
  assert.equal(TASK_TYPE_SOURCE_IDS["notice-calendar-extraction"], "T-03");
  assert.equal(TASK_TYPE_SOURCE_IDS["study-page"], "T-04");
  assert.equal(new Set(Object.values(TASK_TYPE_SOURCE_IDS)).size, 11);
  assert.ok(!REGISTERED_TASK_TYPES.some(id => String(id) === "attendance-execute"));
  assert.deepEqual(TRANSCRIPTION_SHAPES, ["lecture-stt", "general-transcription"]);
  assert.deepEqual(validateTaskTypeManifest({ ...notice, taskType: "transcription", subShapes: TRANSCRIPTION_SHAPES }), []);
  assert.match(validateTaskTypeManifest({ ...notice, taskType: "transcription", subShapes: ["lecture-stt"] }).join(), /both registered shapes/);
});

test("both source-grounded fixture manifests validate", () => {
  assert.deepEqual(validateTaskTypeManifest(notice), []);
  assert.deepEqual(validateTaskTypeManifest(study), []);
});

test("graph rejects duplicate stages, duplicate or dangling edges, and cycles", () => {
  const stage = notice.stages[0]!;
  assert.match(validateManifestGraph([stage, stage]).join(), /duplicate stage/);
  assert.match(validateManifestGraph([{ ...stage, dependsOn: ["missing"] }]).join(), /dangling dependency/);
  assert.match(validateManifestGraph([stage, { ...stage, stageId: "next", dependsOn: ["acquire", "acquire"] }]).join(), /duplicate dependency/);
  assert.match(validateManifestGraph([{ ...stage, dependsOn: [stage.stageId] }]).join(), /cyclic dependency/);
});

test("empty required inputs and stage graphs are rejected", () => {
  assert.match(validateTaskTypeManifest({ ...notice, inputs: [] }).join(), /inputs/);
  assert.match(validateTaskTypeManifest({ ...study, stages: [] }).join(), /stages/);
});

test("fixture documentation distinguishes draft and candidate states from completion", () => {
  assert.ok(notice.humanGates.includes("uncertain cancellations"));
  assert.ok(notice.observableCompletion.includes("every authorized mutation has an external event ID and readback"));
  assert.deepEqual(notice.stages.find(stage => stage.stageId === "readback")?.dependsOn, ["calendar-action"]);
  assert.ok(study.outputContracts.includes("study-page draft"));
  assert.ok(study.observableCompletion.includes("all required notebook units exist"));
  assert.ok(study.observableCompletion.includes("final revision is committed"));
  assert.deepEqual(study.stages.find(stage => stage.stageId === "publish")?.dependsOn, ["integrity"]);
});
