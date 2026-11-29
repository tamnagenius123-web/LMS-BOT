// Paired retrieval regression evaluation contracts (SR05, scorecard
// slice). The comparator reports measured paired differences only —
// no percentage saving is ever assumed. The protected paired-run
// harness and statistical analysis are separate work in SR05's scope.
// SPEC-UNDECIDED: minimum sample size (a caller-supplied gate here);
// confidence intervals/significance; metric thresholds; protected-set
// protocol; missing-metric policy; aggregation method.

export interface RetrievalMetrics {
  readonly recall: number | null; readonly citationCorrectness: number | null;
  readonly wrongCourseRetrieval: number | null; readonly tokens: number | null;
  readonly costUSD: number | null; readonly latencyMs: number | null;
}
export interface RetrievalRunMeasurement {
  readonly runId: string; readonly inputSetHash: string; readonly profileId: string;
  readonly indexRevision: string; readonly sampleCount: number; readonly metrics: RetrievalMetrics;
}
export interface PairedRetrievalScorecard {
  readonly baseline: RetrievalRunMeasurement; readonly candidate: RetrievalRunMeasurement;
  readonly paired: boolean; readonly differences: RetrievalMetrics;
  readonly verdict: "comparable" | "not_comparable" | "regression" | "insufficient_evidence";
}
