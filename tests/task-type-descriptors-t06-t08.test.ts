import assert from "node:assert/strict";
import test from "node:test";
import { validateTaskTypeManifest } from "../packages/contracts/src/task-type-manifest.js";
import { PRESENTATION, PROBLEM_SET, SPREADSHEET } from "../packages/contracts/src/task-type-descriptors-t06-t08.js";

test("the three source descriptors satisfy the single manifest contract", () => {
  for (const m of [PRESENTATION, PROBLEM_SET, SPREADSHEET]) {
    assert.deepEqual(validateTaskTypeManifest(m), []);
    assert.equal(m.effortProfile, "High");
  }
  assert.deepEqual([PRESENTATION.taskType, PROBLEM_SET.taskType, SPREADSHEET.taskType], ["presentation", "problem-set", "spreadsheet"]);
});
test("presentation integrates branches and verifies both exports and content", () => {
  assert.deepEqual(PRESENTATION.stages.find(s => s.stageId === "requirements")?.dependsOn, ["brief"]);
  assert.deepEqual(PRESENTATION.stages.find(s => s.stageId === "asset-plan")?.dependsOn, ["slide-graph"]);
  assert.deepEqual(PRESENTATION.stages.find(s => s.stageId === "assembly")?.dependsOn, ["slide-graph", "assets"]);
  assert.match(PRESENTATION.stages.find(s => s.stageId === "assets")!.description, /optional.*text-first/);
  assert.equal(PRESENTATION.stages.find(s => s.stageId === "assets")?.execution, "reasoning");
  assert.ok(PRESENTATION.humanGates.includes("narrative approval"));
  assert.match(PRESENTATION.stages.find(s => s.stageId === "qa")!.description, /independent visual and content/);
  assert.match(PRESENTATION.retrySemantics.retry, /optional image.*text-first/);
  assert.match(PRESENTATION.observableCompletion.join(" "), /conversion-loss.*readback/);
});
test("problem work has an independent verification lane and course notation", () => {
  assert.deepEqual(PROBLEM_SET.stages.find(s => s.stageId === "validate")?.dependsOn, ["formal", "solution"]);
  assert.match(PROBLEM_SET.evidencePrerequisites.join(" "), /professor notation/);
  assert.match(PROBLEM_SET.retrySemantics.retry, /not.*hide.*incorrect solution/);
  assert.match(PROBLEM_SET.observableCompletion.join(" "), /diagram.*formal representation/);
});
test("workbook and independent reference converge before stress testing", () => {
  assert.deepEqual(SPREADSHEET.stages.find(s => s.stageId === "conventions")?.dependsOn, ["inputs"]);
  assert.deepEqual(SPREADSHEET.stages.find(s => s.stageId === "reference")?.dependsOn, ["conventions"]);
  assert.deepEqual(SPREADSHEET.stages.find(s => s.stageId === "structure")?.dependsOn, ["conventions"]);
  assert.deepEqual(SPREADSHEET.stages.find(s => s.stageId === "compare")?.dependsOn, ["reference", "recalculate"]);
  assert.deepEqual(SPREADSHEET.stages.find(s => s.stageId === "stress")?.dependsOn, ["compare"]);
  assert.match(SPREADSHEET.retrySemantics.retry, /failed reference comparison blocks/);
  assert.match(SPREADSHEET.observableCompletion.join(" "), /declared tolerance/);
  assert.match(SPREADSHEET.observableCompletion.join(" "), /formulas.*formulas/);
});
