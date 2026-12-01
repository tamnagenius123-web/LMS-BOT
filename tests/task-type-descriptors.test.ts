import assert from "node:assert/strict";
import test from "node:test";
import { validateTaskTypeManifest } from "../packages/contracts/src/task-type-manifest.js";
import { NOTICE_CALENDAR, STUDY_PAGE, ESSAY_DRAFT } from "../packages/contracts/src/task-type-descriptors.js";

test("three source-grounded descriptors are valid and distinct", () => {
  for (const m of [NOTICE_CALENDAR, STUDY_PAGE, ESSAY_DRAFT]) assert.deepEqual(validateTaskTypeManifest(m), []);
  assert.deepEqual([NOTICE_CALENDAR.taskType, STUDY_PAGE.taskType, ESSAY_DRAFT.taskType], ["notice-calendar-extraction", "study-page", "essay-draft"]);
});
test("notice candidates preserve source and require calendar readback", () => {
  assert.ok(NOTICE_CALENDAR.evidencePrerequisites.includes("course identity"));
  assert.match(NOTICE_CALENDAR.observableCompletion.join(" "), /no-event.*source-linked/);
  assert.match(NOTICE_CALENDAR.observableCompletion.join(" "), /external event ID and readback/);
  assert.match(NOTICE_CALENDAR.humanGates.join(" "), /ambiguous dates/);
  assert.match(NOTICE_CALENDAR.outputContracts.join(" "), /video-derived cancellation candidate.*relationship.*reconciled/);
  assert.ok(NOTICE_CALENDAR.evidencePrerequisites.includes("extracted date expressions"));
  assert.ok(NOTICE_CALENDAR.pluginConnections.includes("action gateway"));
  assert.match(NOTICE_CALENDAR.stages.find(s => s.stageId === "acquire")!.description, /fan out per notice/);
  assert.match(NOTICE_CALENDAR.stages.find(s => s.stageId === "deduplicate")!.description, /Fan in.*duplicates and conflicts/);
});
test("study completion requires source coverage and permits draft reading", () => {
  assert.match(STUDY_PAGE.observableCompletion.join(" "), /source coverage/);
  assert.match(STUDY_PAGE.humanGates.join(" "), /continue reading a draft/);
  assert.match(STUDY_PAGE.retrySemantics.idempotency, /affected descendants/);
  assert.match(STUDY_PAGE.stages.find(s => s.stageId === "unit-fan-out")!.description, /dynamic fan-out.*source dependencies/);
  assert.match(STUDY_PAGE.stages.find(s => s.stageId === "assemble")!.description, /Fan in verified units/);
  assert.match(STUDY_PAGE.stages.find(s => s.stageId === "publish")!.description, /approval where required/);
});
test("essay requires five works, grounded draft and user submission", () => {
  assert.match(ESSAY_DRAFT.evidencePrerequisites.join(" "), /five set-work identities/);
  assert.match(ESSAY_DRAFT.observableCompletion.join(" "), /4–6 page/);
  assert.match(ESSAY_DRAFT.observableCompletion.join(" "), /traceable evidence/);
  assert.match(ESSAY_DRAFT.humanGates.join(" "), /submission.*user/);
  assert.match(ESSAY_DRAFT.observableCompletion.join(" "), /personal experience or unsupported claims/);
  assert.deepEqual(ESSAY_DRAFT.stages.find(s => s.stageId === "claim-matrix")?.dependsOn, ["analysis-1", "analysis-2", "analysis-3", "analysis-4", "analysis-5"]);
  for (let i = 1; i <= 5; i++) {
    assert.deepEqual(ESSAY_DRAFT.stages.find(s => s.stageId === `evidence-${i}`)?.dependsOn, ["inventory"]);
    assert.deepEqual(ESSAY_DRAFT.stages.find(s => s.stageId === `analysis-${i}`)?.dependsOn, [`evidence-${i}`]);
  }
});
