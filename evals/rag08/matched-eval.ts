import { createHash } from "node:crypto";
import type { RetrievalEvaluation, RetrievalPreset } from "../../packages/contracts/src/retrieval-operations.js";
import { validateEvalCorpus, type EvalCorpus } from "../rag07/corpus.js";
import type { DenseRun } from "../rag07/dense.js";
import { runEvaluation, type Metrics } from "../rag07/harness.js";

// RAG-08 matched-input evaluation (memo §5.4, PER_USER_RSI "matched-input evaluation"): a base and a proposed preset are
// scored on the same frozen inputs, and only on the development split. Protected queries are removed before the
// harness runs, so their labels cannot influence a tuning decision. The arm is the production-shaped path
// (Korean lexical lanes → RAG-05 plan → RAG-06 native rerank → grounded threshold → token packer).

export const MATCHED_ARM = "sidecar-plan-rerank-pack";

export function matchedInputHash(corpus: EvalCorpus): string {
  const { sources, queries } = validateEvalCorpus(corpus);
  return createHash("sha256").update(JSON.stringify({ revision: corpus.revision, arm: MATCHED_ARM,
    sources: [...sources.values()].map(s => [s.id, s.sha256]),
    queries: queries.filter(q => q.split === "development").map(q => [q.id, q.query]) })).digest("hex");
}

export async function evaluatePreset(corpus: EvalCorpus, preset: RetrievalPreset, options: { dense?: DenseRun } = {}):
  Promise<{ evaluation: RetrievalEvaluation; metrics: Metrics; deletedRetrieved: number; queries: number }> {
  const started = performance.now();
  const run = await runEvaluation(corpus, { ...options, limits: preset.stageLimits, split: "development" });
  const arm = run.arms.find(a => a.id === MATCHED_ARM);
  if (!arm || arm.status !== "run") throw new Error("matched arm did not run");
  return { metrics: arm.overall, deletedRetrieved: arm.invariants.deletedRetrieved, queries: arm.queries.length,
    evaluation: { evaluationId: "rag08:" + preset.id + ":" + matchedInputHash(corpus).slice(0, 16), presetId: preset.id,
      matchedInputHash: matchedInputHash(corpus), recall: arm.overall.supportFinal, citationCorrectness: null,
      wrongCourseRetrieval: arm.overall.forbiddenRate, tokens: arm.tokens?.packChars.mean ?? null,
      // Deterministic stages only: nothing was bought. A paid dense run would add its own receipts.
      costUSD: options.dense ? options.dense.costUsd : 0, latencyMs: Math.round(performance.now() - started) } };
}

/** A proposed preset regresses when any guarded metric gets worse on the matched development inputs. */
export async function compareMatched(corpus: EvalCorpus, base: RetrievalPreset, proposed: RetrievalPreset, options: { dense?: DenseRun } = {}) {
  const a = await evaluatePreset(corpus, base, options), b = await evaluatePreset(corpus, proposed, options);
  const worse = (key: keyof Metrics, higherIsBetter: boolean) => {
    const x = a.metrics[key], y = b.metrics[key];
    return x !== null && y !== null && (higherIsBetter ? y < x : y > x);
  };
  const regressions = [
    ...(worse("supportFinal", true) ? ["support survival fell"] : []),
    ...(worse("recall10", true) ? ["recall@10 fell"] : []),
    ...(worse("forbiddenRate", false) ? ["forbidden sources in top-10 rose"] : []),
    ...(worse("correctAbstention", true) ? ["correct abstention fell"] : []),
    ...(worse("unnecessaryAbstention", false) ? ["unnecessary abstention rose"] : []),
    ...(b.deletedRetrieved > 0 ? ["deleted content retrieved"] : []),
  ];
  // Sample sufficiency is SPEC-UNDECIDED (contracts/retrieval-operations.ts): every comparison states its sample size,
  // and a difference is reported as a direction on these inputs, never as statistically significant.
  return { matchedInputHash: a.evaluation.matchedInputHash, base: a, proposed: b, regressions,
    sample: { queries: b.queries, split: "development" as const, significance: "not-tested" as const } };
}
