import assert from "node:assert/strict";
import test from "node:test";
import { scoreExperiment } from "../packages/core/src/experiment-scorecard.js";
const base = { experimentId: "e1", assignmentRevision: "r1", sampleCount: 20, baselineMetric: 1, candidateMetric: 1.1,
  dwellChange: 99, authorizationViolation: false, sourceViolation: false, budgetViolation: false,
  duplicateEffect: false, reproducibleRegression: false, explicitRevert: false };
test("dwell alone does not bypass missing evidence", () => {
  assert.deepEqual(scoreExperiment({ ...base, sampleCount: 0, baselineMetric: null, candidateMetric: null }, 10),
    { status: "hold", reason: "insufficient_evidence" });
});
test("authorization violation kills regardless of dwell", () => {
  assert.deepEqual(scoreExperiment({ ...base, authorizationViolation: true }, 10),
    { status: "killed", reason: "authorization_violation" });
});
