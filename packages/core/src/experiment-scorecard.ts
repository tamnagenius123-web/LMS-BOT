import type {
  ExperimentEvidence, ExperimentVerdict,
} from "../../contracts/src/experiment-scorecard.js";

// EX02 scorecard gate: violations are evaluated before evidence
// sufficiency, and sufficiency before promotion. Dwell is recorded
// on the evidence but is never consulted by the gate.

export function scoreExperiment(e: ExperimentEvidence, minimumSamples: number): ExperimentVerdict {
  if (e.authorizationViolation) return { status: "killed", reason: "authorization_violation" };
  if (e.sourceViolation) return { status: "killed", reason: "source_violation" };
  if (e.budgetViolation) return { status: "killed", reason: "budget_violation" };
  if (e.duplicateEffect) return { status: "killed", reason: "duplicate_effect" };
  if (e.explicitRevert) return { status: "killed", reason: "explicit_revert" };
  if (e.reproducibleRegression) return { status: "killed", reason: "reproducible_regression" };
  if (e.sampleCount < minimumSamples) return { status: "hold", reason: "insufficient_evidence" };
  if (e.baselineMetric === null || e.candidateMetric === null)
    return { status: "hold", reason: "metric_missing" };
  // Dwell is recorded but cannot by itself justify promotion.
  return { status: "provisional_promotion", reason: "evidence_passed" };
}
