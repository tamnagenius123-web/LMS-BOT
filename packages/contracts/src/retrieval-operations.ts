// Retrieval tuning and operations contracts (RAG-08, policy slice).
// Bounded tuning may alter stage limits only: model/profile,
// provider/payer, price/cap, source eligibility, deletion and
// grounding rules are immutable policy dimensions. Registered spend
// bounds stand unchanged — USD 0.25 per evaluation and USD 2 per day
// inside the USD 5/day/user cap; route sub-budgets partition the cap,
// they do not multiply it. The matched-input evaluation runner,
// telemetry and rollback execution are separate work in RAG-08's
// scope; no preset is activated by this policy surface alone.
// The stage-limit registry, its bounds and the immutable-dimension
// comparator live in packages/core/src/retrieval-operations.ts (RAG-08
// slice 1): a limit outside the registry or its bounds is refused.
// Activation and rollback are the append-only preset log in
// packages/core/src/retrieval/preset-log.ts (RAG-08 slice 3).
// SPEC-UNDECIDED: evaluation sample sufficiency.

export interface RetrievalPreset {
  readonly id: string; readonly revision: number;
  readonly profileId: string; readonly stageLimits: Readonly<Record<string, number>>;
  readonly rollbackOf: string | null;
}
export interface RetrievalEvaluation {
  readonly evaluationId: string; readonly presetId: string; readonly matchedInputHash: string;
  readonly recall: number | null; readonly citationCorrectness: number | null;
  readonly wrongCourseRetrieval: number | null; readonly tokens: number | null;
  readonly costUSD: number | null; readonly latencyMs: number | null;
}
export interface RetrievalTuningProposal {
  readonly tenantId: string; readonly basePreset: RetrievalPreset;
  readonly proposedPreset: RetrievalPreset; readonly evaluation: RetrievalEvaluation;
}
export type TuningDecision =
  | { readonly status: "accepted_for_trial"; readonly preset: RetrievalPreset }
  | { readonly status: "refused"; readonly reason: "profile_change" | "authority_change" | "budget_change" | "grounding_change" | "invalid_revision" | "out_of_bounds" };
