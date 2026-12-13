import assert from "node:assert/strict";
import test from "node:test";
import { loadEvalCorpus } from "../evals/rag07/corpus.js";
import { EVAL_ARMS, runEvaluation } from "../evals/rag07/harness.js";

const corpus = loadEvalCorpus();

test("every arm runs over all 120 queries deterministically; only wall-clock timing may differ between runs", async () => {
  const a = await runEvaluation(corpus), b = await runEvaluation(corpus);
  const strip = (r: typeof a) => JSON.stringify(r.arms.map(arm => ({ ...arm, timing: undefined })));
  assert.equal(strip(a), strip(b));
  assert.equal(a.corpusRevision, "rag07-synthetic-1");
  for (const arm of a.arms) {
    if (arm.status !== "run") continue;
    assert.equal(arm.queries.length, 120, arm.id);
    for (const m of Object.values(arm.overall)) assert.ok(m === null || (m >= 0 && m <= 1), arm.id);
  }
});

test("arms that need paid or unavailable routes are reported as not run, never as zero scores", async () => {
  const report = await runEvaluation(corpus);
  assert.deepEqual(report.arms.map(a => a.id), EVAL_ARMS.map(a => a.id));
  const notRun = report.arms.filter(a => a.status === "not-run");
  assert.deepEqual(notRun.map(a => a.id).sort(), ["dense-only", "hybrid-decider", "hybrid-dense"]);
  for (const arm of notRun) assert.ok(arm.status === "not-run" && arm.reason.length > 0);
});

test("invariants hold in every run arm: deleted content is never retrieved and protected labels never tune the threshold", async () => {
  const report = await runEvaluation(corpus);
  for (const arm of report.arms) {
    if (arm.status !== "run") continue;
    assert.equal(arm.invariants.deletedRetrieved, 0, arm.id);
    assert.equal(arm.abstainThreshold.source, "fixed-constant", arm.id);
  }
});

test("support-set survival is reported per stage so trimming losses are visible, not folded into one number", async () => {
  const report = await runEvaluation(corpus);
  const packed = report.arms.find(a => a.id === "sidecar-plan-rerank-pack")!;
  assert.equal(packed.status, "run");
  if (packed.status !== "run") return;
  const q = packed.queries.find(r => r.id === "F01")!;
  assert.deepEqual(Object.keys(q.supportSurvived), ["top10", "shortlist", "pack"]);
  assert.ok(packed.tokens && packed.tokens.packChars.max <= packed.tokens.packChars.budget);
  // Slices are macro-averaged so easy families cannot hide weak ones (memo §5.3).
  assert.equal(Object.keys(packed.byFamily).length, 8);
});
