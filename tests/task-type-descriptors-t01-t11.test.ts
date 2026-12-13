import assert from "node:assert/strict";
import test from "node:test";
import { validateTaskTypeManifest } from "../packages/contracts/src/task-type-manifest.js";
import { COLLECTION, LIVE_VERIFICATION } from "../packages/contracts/src/task-type-descriptors-t01-t11.js";

test("both static descriptors satisfy the existing contract", () => {
  for (const m of [COLLECTION, LIVE_VERIFICATION]) assert.deepEqual(validateTaskTypeManifest(m), []);
  assert.deepEqual([COLLECTION.taskType, LIVE_VERIFICATION.taskType], ["collection", "live-verification"]);
  assert.deepEqual([COLLECTION.effortProfile, LIVE_VERIFICATION.effortProfile], ["Low", "High"]);
});
test("collection keeps source scope, partial failures and source revision readback", () => {
  assert.match(COLLECTION.inputs.join(" "), /already user-authorized scope/);
  assert.match(COLLECTION.evidencePrerequisites.join(" "), /source identity.*cursor.*source revision/);
  assert.match(COLLECTION.retrySemantics.retry, /failed page.*successful pages/);
  assert.match(COLLECTION.observableCompletion.join(" "), /unavailable.*failed/);
  assert.match(COLLECTION.observableCompletion.join(" "), /source identity and revision/);
  assert.match(COLLECTION.observableCompletion.join(" "), /partial.*not complete/);
});
test("comparison keeps failed runs and missing measurements visible", () => {
  assert.deepEqual(LIVE_VERIFICATION.stages.find(s => s.stageId === "compare")?.dependsOn, ["baseline", "readback"]);
  assert.match(LIVE_VERIFICATION.retrySemantics.retry, /failed runs.*denominator.*missing measurements/);
  assert.match(LIVE_VERIFICATION.observableCompletion.join(" "), /synthetic.*cannot replace.*actual/);
  assert.match(LIVE_VERIFICATION.observableCompletion.join(" "), /unresolved failures/);
  assert.match(LIVE_VERIFICATION.humanGates.join(" "), /user assessment/);
});
