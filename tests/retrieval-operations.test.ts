import assert from "node:assert/strict";
import test from "node:test";
import { admitRetrievalTuning, defaultStageLimits, RETRIEVAL_STAGE_LIMITS } from "../packages/core/src/retrieval-operations.js";
const base = { id: "p1", revision: 1, profileId: "fixed", stageLimits: defaultStageLimits(), rollbackOf: null };
const proposal = { tenantId: "t", basePreset: base, proposedPreset: { ...base, id: "p2", revision: 2, stageLimits: { ...defaultStageLimits(), "plan.shortlist": 20 } },
  evaluation: { evaluationId: "e1", presetId: "p2", matchedInputHash: "hash", recall: null, citationCorrectness: null, wrongCourseRetrieval: null, tokens: null, costUSD: null, latencyMs: null } };
test("bounded tuning can alter stage limits but not retrieval profile", () => {
  assert.equal(admitRetrievalTuning(proposal).status, "accepted_for_trial");
  assert.deepEqual(admitRetrievalTuning({ ...proposal, proposedPreset: { ...proposal.proposedPreset, profileId: "other" } }),
    { status: "refused", reason: "profile_change" });
});

// RAG-08 slice 1: the registry of mutable stage limits (memo §7.2) and the immutable-dimension comparator.
const next = (stageLimits: Record<string, number>) => ({ ...proposal,
  proposedPreset: { ...proposal.proposedPreset, stageLimits }, basePreset: { ...base, stageLimits: defaultStageLimits() } });

test("only registered rank, expansion, diversity and pack limits are tunable, and never past the memo ceilings", () => {
  assert.deepEqual(Object.keys(RETRIEVAL_STAGE_LIMITS).sort(), ["expand.maxLinkAdditions", "fusion.denseWeightPermille",
    "fusion.lexicalWeightPermille", "pack.courseTokens", "pack.relativeAdmitPermille", "plan.candidateBuffer", "plan.shortlist",
    "rerank.relevanceThresholdPermille"]);
  assert.equal(admitRetrievalTuning(next({ ...defaultStageLimits(), "plan.shortlist": 16 })).status, "accepted_for_trial");
  for (const [key, value] of [["plan.shortlist", 25], ["plan.candidateBuffer", 65], ["expand.maxLinkAdditions", 9],
    ["pack.courseTokens", 3151], ["fusion.lexicalWeightPermille", 2001], ["rerank.relevanceThresholdPermille", 50]] as const) {
    assert.deepEqual(admitRetrievalTuning(next({ ...defaultStageLimits(), [key]: value })), { status: "refused", reason: "out_of_bounds" }, key);
  }
  // A shortlist larger than the buffer it is cut from is not a coherent plan.
  assert.deepEqual(admitRetrievalTuning(next({ ...defaultStageLimits(), "plan.candidateBuffer": 24, "plan.shortlist": 24 })).status, "accepted_for_trial");
  assert.deepEqual(admitRetrievalTuning(next({ ...defaultStageLimits(), "plan.candidateBuffer": 30, "plan.shortlist": 31 })),
    { status: "refused", reason: "out_of_bounds" });
});

test("authority, deletion, grounding, budget and protected-group dimensions cannot be smuggled in as limits", () => {
  for (const [key, reason] of [["eligibility.includeDeleted", "authority_change"], ["source.allowOtherSection", "authority_change"],
    ["deletion.graceSeconds", "authority_change"], ["grounding.minQuoteChars", "grounding_change"], ["claims.allowUnsupported", "grounding_change"],
    ["budget.dailyUsdCents", "budget_change"], ["price.maxUsdPerMillion", "budget_change"], ["plan.protectedGroups", "authority_change"],
    ["model.id", "profile_change"], ["anything.else", "authority_change"]] as const) {
    assert.deepEqual(admitRetrievalTuning(next({ ...defaultStageLimits(), [key]: 1 })), { status: "refused", reason }, key);
  }
  // Omitting a registered limit would silently fall back to an unreviewed value.
  const partial: Record<string, number> = defaultStageLimits(); delete partial["plan.shortlist"];
  assert.deepEqual(admitRetrievalTuning(next(partial)), { status: "refused", reason: "invalid_revision" });
});

test("the defaults are the memo's numbers, so an untuned preset changes nothing", () => {
  assert.deepEqual(defaultStageLimits(), { "fusion.lexicalWeightPermille": 1000, "fusion.denseWeightPermille": 1000,
    "expand.maxLinkAdditions": 8, "plan.candidateBuffer": 64, "plan.shortlist": 24, "rerank.relevanceThresholdPermille": 200,
    "pack.courseTokens": 3150, "pack.relativeAdmitPermille": 0 });
});
