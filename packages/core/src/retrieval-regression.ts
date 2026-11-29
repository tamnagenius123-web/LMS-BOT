import type {
  PairedRetrievalScorecard, RetrievalMetrics, RetrievalRunMeasurement,
} from "../../contracts/src/retrieval-regression.js";

// SR05 paired scorecard comparator: two runs are comparable only on
// the same input set, profile and index revision; an increase in
// wrong-course retrieval or a drop in citation correctness is a
// regression; below the sample gate the verdict is insufficient
// evidence, never a pass.

export function compareRetrievalRuns(
  baseline: RetrievalRunMeasurement, candidate: RetrievalRunMeasurement, minimumSamples: number,
): PairedRetrievalScorecard {
  const paired = baseline.inputSetHash === candidate.inputSetHash &&
    baseline.profileId === candidate.profileId && baseline.indexRevision === candidate.indexRevision;
  const metrics = (a: number | null, b: number | null): number | null => a === null || b === null ? null : b - a;
  const differences: RetrievalMetrics = {
    recall: metrics(baseline.metrics.recall, candidate.metrics.recall),
    citationCorrectness: metrics(baseline.metrics.citationCorrectness, candidate.metrics.citationCorrectness),
    wrongCourseRetrieval: metrics(baseline.metrics.wrongCourseRetrieval, candidate.metrics.wrongCourseRetrieval),
    tokens: metrics(baseline.metrics.tokens, candidate.metrics.tokens),
    costUSD: metrics(baseline.metrics.costUSD, candidate.metrics.costUSD),
    latencyMs: metrics(baseline.metrics.latencyMs, candidate.metrics.latencyMs),
  };
  const enough = baseline.sampleCount >= minimumSamples && candidate.sampleCount >= minimumSamples;
  const bad = differences.wrongCourseRetrieval !== null && differences.wrongCourseRetrieval > 0 ||
    differences.citationCorrectness !== null && differences.citationCorrectness < 0;
  return { baseline, candidate, paired, differences,
    verdict: !paired ? "not_comparable" : !enough ? "insufficient_evidence" : bad ? "regression" : "comparable" };
}
