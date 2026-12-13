import assert from "node:assert/strict";
import test from "node:test";
import { loadEvalCorpus } from "../evals/rag07/corpus.js";
import { compareMatched, evaluatePreset, matchedInputHash } from "../evals/rag08/matched-eval.js";
import { admitRetrievalTuning, defaultStageLimits } from "../packages/core/src/retrieval-operations.js";
import { GROUNDED_RELEVANCE_THRESHOLD } from "../workers/study/src/grounded-answer.js";

const corpus = loadEvalCorpus();
const base = { id: "preset-1", revision: 1, profileId: "rag05-default", stageLimits: defaultStageLimits(), rollbackOf: null };
const proposed = (limits: Record<string, number>) => ({ ...base, id: "preset-2", revision: 2, stageLimits: { ...defaultStageLimits(), ...limits } });

test("the default preset reproduces the committed RAG-07 arm on the development split, scoring 30 queries only", async () => {
  const { evaluation, queries, deletedRetrieved } = await evaluatePreset(corpus, base);
  assert.equal(queries, 30);
  assert.equal(deletedRetrieved, 0);
  assert.equal(evaluation.presetId, "preset-1");
  assert.equal(evaluation.matchedInputHash, matchedInputHash(corpus));
  assert.equal(evaluation.costUSD, 0);
  assert.equal(evaluation.citationCorrectness, null);
  // The registry default is the shipped RAG-06 constant, so the untuned preset is the production path.
  assert.equal(defaultStageLimits()["rerank.relevanceThresholdPermille"] / 1000, GROUNDED_RELEVANCE_THRESHOLD);
});

test("protected labels cannot influence a tuning decision: rewriting them changes nothing", async () => {
  const tampered = structuredClone(corpus);
  for (const q of tampered.queries) if (q.split === "protected") { q.forbidden = []; q.critical = []; }
  const a = await evaluatePreset(corpus, base), b = await evaluatePreset(tampered, base);
  assert.deepEqual({ ...b.metrics }, { ...a.metrics });
  assert.equal(matchedInputHash(tampered), matchedInputHash(corpus));
});

test("a matched comparison names every regression, and an admitted preset can still be held back by it", async () => {
  // Shrinking the pack to its floor and raising the threshold to its ceiling are inside the registry's bounds...
  const narrow = proposed({ "rerank.relevanceThresholdPermille": 500, "pack.courseTokens": 1000 });
  const cmp = await compareMatched(corpus, base, narrow);
  assert.equal(cmp.base.evaluation.matchedInputHash, cmp.proposed.evaluation.matchedInputHash);
  assert.equal(admitRetrievalTuning({ tenantId: "t", basePreset: base, proposedPreset: narrow, evaluation: cmp.proposed.evaluation }).status,
    "accepted_for_trial");
  // ...but on the matched development inputs they lose support, which the comparison reports instead of hiding.
  assert.ok(cmp.regressions.includes("support survival fell"), cmp.regressions.join("; "));
  // The sample size travels with the comparison, and no difference is called significant.
  assert.deepEqual(cmp.sample, { queries: 30, split: "development", significance: "not-tested" });
  const same = await compareMatched(corpus, base, proposed({}));
  assert.deepEqual(same.regressions, []);
});
