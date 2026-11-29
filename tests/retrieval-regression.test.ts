import assert from "node:assert/strict";
import test from "node:test";
import { compareRetrievalRuns } from "../packages/core/src/retrieval-regression.js";
const run = (runId: string, overrides = {}) => ({ runId, inputSetHash: "same", profileId: "p1", indexRevision: "i1", sampleCount: 30,
  metrics: { recall: .8, citationCorrectness: .9, wrongCourseRetrieval: 0, tokens: 100, costUSD: .1, latencyMs: 200 }, ...overrides });
test("reports measured paired differences without claiming assumed savings", () => {
  const r = compareRetrievalRuns(run("a"), run("b", { metrics: { recall: .82, citationCorrectness: .9, wrongCourseRetrieval: 0, tokens: 90, costUSD: .08, latencyMs: 180 } }), 30);
  assert.equal(r.verdict, "comparable");
  assert.equal(r.differences.tokens, -10);
});
test("mismatched inputs are not comparable and wrong-course increase is regression", () => {
  assert.equal(compareRetrievalRuns(run("a"), run("b", { inputSetHash: "different" }), 30).verdict, "not_comparable");
  assert.equal(compareRetrievalRuns(run("a"), run("b", { metrics: { recall: .8, citationCorrectness: .9, wrongCourseRetrieval: .1, tokens: 100, costUSD: .1, latencyMs: 200 } }), 30).verdict, "regression");
});
