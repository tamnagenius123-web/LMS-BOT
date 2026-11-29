import type {
  RetrievalTuningProposal, TuningDecision,
} from "../../contracts/src/retrieval-operations.js";

// RAG-08 tuning admission policy: a proposal is accepted for trial
// only when it is a clean next revision of the same profile with
// well-formed stage limits and an evaluation bound to the proposed
// preset. Immutable policy dimensions (provider, payer, source
// eligibility, prices/cap, deletion, grounding) are compared by the
// policy adapter before activation — SPEC-UNDECIDED here.

export function admitRetrievalTuning(p: RetrievalTuningProposal): TuningDecision {
  const a = p.basePreset, b = p.proposedPreset;
  if (a.profileId !== b.profileId) return { status: "refused", reason: "profile_change" };
  if (a.stageLimits && Object.values(b.stageLimits).some(v => !Number.isSafeInteger(v) || v < 0))
    return { status: "refused", reason: "invalid_revision" };
  if (b.revision !== a.revision + 1 || b.rollbackOf !== null)
    return { status: "refused", reason: "invalid_revision" };
  if (p.evaluation.presetId !== b.id || !p.evaluation.matchedInputHash)
    return { status: "refused", reason: "invalid_revision" };
  return { status: "accepted_for_trial", preset: b };
}
