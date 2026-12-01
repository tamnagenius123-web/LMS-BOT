import assert from "node:assert/strict";
import test from "node:test";
import { validateTaskTypeManifest, TRANSCRIPTION_SHAPES } from "../packages/contracts/src/task-type-manifest.js";
import { COLLECTION } from "../packages/contracts/src/task-type-descriptors-t01-t11.js";
import { TASK_TYPE_CATALOG } from "../packages/contracts/src/task-type-catalog.js";

test("catalog covers each original source identity and type exactly once", () => {
  assert.deepEqual(TASK_TYPE_CATALOG.map(entry => [entry.sourceId, entry.manifest.taskType]), [
    ["T-01", "collection"], ["T-02", "transcription"], ["T-03", "notice-calendar-extraction"],
    ["T-04", "study-page"], ["T-05", "essay-draft"], ["T-06", "presentation"],
    ["T-07", "problem-set"], ["T-08", "spreadsheet"], ["T-09", "professor-email-draft"],
    ["T-10", "recording-rolling-transcription"], ["T-11", "live-verification"],
  ]);
  assert.equal(new Set(TASK_TYPE_CATALOG.map(e => e.sourceId)).size, 11);
  assert.equal(new Set(TASK_TYPE_CATALOG.map(e => e.manifest.taskType)).size, 11);
});
test("all entries satisfy existing structural validation and transcription has both shapes", () => {
  for (const entry of TASK_TYPE_CATALOG) assert.deepEqual(validateTaskTypeManifest(entry.manifest), []);
  assert.deepEqual(TASK_TYPE_CATALOG[1]?.manifest.subShapes, TRANSCRIPTION_SHAPES);
});
test("catalog-owned snapshots and nested collections are read-only", () => {
  assert.ok(Object.isFrozen(TASK_TYPE_CATALOG));
  assert.notEqual(TASK_TYPE_CATALOG[0].manifest, COLLECTION);
  assert.equal(Object.isFrozen(COLLECTION), false);
  assert.equal(Object.isFrozen(COLLECTION.stages), false);
  for (const entry of TASK_TYPE_CATALOG) {
    assert.ok(Object.isFrozen(entry));
    assert.ok(Object.isFrozen(entry.manifest));
    assert.ok(Object.isFrozen(entry.manifest.stages));
    assert.ok(Object.isFrozen(entry.manifest.stages[0]?.dependsOn));
    assert.ok(Object.isFrozen(entry.manifest.retrySemantics));
  }
});
