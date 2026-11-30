// Experiment scorecard / promotion contracts (EX02). Better dwell
// alone can never win: dwell is recorded as evidence but cannot by
// itself justify promotion. Authorization, source, budget violations,
// a duplicate effect, an explicit revert, or a reproducible
// regression each kill the experiment regardless of metrics.
// Population learning is post-demo and separately consented; this
// surface does not activate an experiment. SPEC-UNDECIDED: metric
// definitions; minimum sample count (a caller-supplied gate here);
// confidence/significance method; promotion duration; rollback
// mechanics; experiment population segmentation.

export interface ExperimentEvidence {
  readonly experimentId: string; readonly assignmentRevision: string;
  readonly sampleCount: number; readonly baselineMetric: number | null;
  readonly candidateMetric: number | null; readonly dwellChange: number | null;
  readonly authorizationViolation: boolean; readonly sourceViolation: boolean;
  readonly budgetViolation: boolean; readonly duplicateEffect: boolean;
  readonly reproducibleRegression: boolean; readonly explicitRevert: boolean;
}
export type ExperimentVerdict =
  | { readonly status: "provisional_promotion"; readonly reason: "evidence_passed" }
  | { readonly status: "killed"; readonly reason: "authorization_violation" | "source_violation" | "budget_violation" | "duplicate_effect" | "explicit_revert" | "reproducible_regression" }
  | { readonly status: "hold"; readonly reason: "insufficient_evidence" | "metric_missing" };
