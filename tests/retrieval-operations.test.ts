import assert from "node:assert/strict";
import test from "node:test";
import { admitRetrievalTuning } from "../packages/core/src/retrieval-operations.js";
const base = { id: "p1", revision: 1, profileId: "fixed", stageLimits: { retrieve: 5 }, rollbackOf: null };
const proposal = { tenantId: "t", basePreset: base, proposedPreset: { ...base, id: "p2", revision: 2, stageLimits: { retrieve: 4 } },
  evaluation: { evaluationId: "e1", presetId: "p2", matchedInputHash: "hash", recall: null, citationCorrectness: null, wrongCourseRetrieval: null, tokens: null, costUSD: null, latencyMs: null } };
test("bounded tuning can alter stage limits but not retrieval profile", () => {
  assert.equal(admitRetrievalTuning(proposal).status, "accepted_for_trial");
  assert.deepEqual(admitRetrievalTuning({ ...proposal, proposedPreset: { ...proposal.proposedPreset, profileId: "other" } }),
    { status: "refused", reason: "profile_change" });
});
