import type {
  RetrievalTuningProposal, TuningDecision,
} from "../../contracts/src/retrieval-operations.js";
import { MEMO_PLAN_DEFAULTS } from "./retrieval/hybrid-plan.js";

// RAG-08 tuning admission policy: a proposal is accepted for trial
// only when it is a clean next revision of the same profile, every
// stage limit is a registered knob inside its bounds, and the
// evaluation is bound to the proposed preset.
//
// The registry is the memo §7.2 list and nothing more: rank weights,
// bounded neighbor expansion, candidate/shortlist sizes (diversity),
// the grounded relevance threshold and the course-passage pack
// allocation. Upper bounds are the memo §2.4/§4.2 ceilings, so tuning
// can narrow work but never exceed it. Protected evidence groups,
// source eligibility, deletion, grounding rules, model/profile,
// provider/payer and price/cap are not knobs: a limit naming them is
// refused with the dimension it would have changed.

export const RETRIEVAL_STAGE_LIMITS = Object.freeze({
  "fusion.lexicalWeightPermille": { min: 0, max: 2000, default: 1000 },
  "fusion.denseWeightPermille": { min: 0, max: 2000, default: 1000 },
  "expand.maxLinkAdditions": { min: 0, max: MEMO_PLAN_DEFAULTS.maxLinkAdditions, default: MEMO_PLAN_DEFAULTS.maxLinkAdditions },
  "plan.candidateBuffer": { min: 24, max: MEMO_PLAN_DEFAULTS.candidateBuffer, default: MEMO_PLAN_DEFAULTS.candidateBuffer },
  "plan.shortlist": { min: 8, max: MEMO_PLAN_DEFAULTS.shortlist, default: MEMO_PLAN_DEFAULTS.shortlist },
  // RAG-06 GROUNDED_RELEVANCE_THRESHOLD is 0.2; tuning may move it within [0.1, 0.5].
  "rerank.relevanceThresholdPermille": { min: 100, max: 500, default: 200 },
  // Memo §4.2: 3,150 tokens of actual course passages in a 5,000-token answer input.
  "pack.courseTokens": { min: 1000, max: 3150, default: 3150 },
  // RAG-09: once answering, also admit candidates scoring at least this fraction (per mille) of the top score. 0 = off.
  "pack.relativeAdmitPermille": { min: 0, max: 1000, default: 0 },
});
export type StageLimitKey = keyof typeof RETRIEVAL_STAGE_LIMITS;
const KEYS = Object.keys(RETRIEVAL_STAGE_LIMITS) as StageLimitKey[];

export function defaultStageLimits(): Record<StageLimitKey, number> {
  return Object.fromEntries(KEYS.map(k => [k, RETRIEVAL_STAGE_LIMITS[k].default])) as Record<StageLimitKey, number>;
}

type Refusal = Extract<TuningDecision, { status: "refused" }>["reason"];
// The dimension an unregistered key would change; anything unrecognised is treated as an authority change.
function dimension(key: string): Refusal {
  const head = key.split(".")[0]!;
  if (["model", "profile", "embedding", "tokenizer"].includes(head)) return "profile_change";
  if (["budget", "price", "cap", "payer", "provider", "spend"].includes(head)) return "budget_change";
  if (["grounding", "claims", "citation", "citations", "abstention"].includes(head)) return "grounding_change";
  return "authority_change";
}

function limitsRefusal(limits: Readonly<Record<string, number>>): Refusal | null {
  for (const key of Object.keys(limits)) if (!Object.hasOwn(RETRIEVAL_STAGE_LIMITS, key)) return dimension(key);
  if (KEYS.some(k => !Object.hasOwn(limits, k) || !Number.isSafeInteger(limits[k]))) return "invalid_revision";
  if (KEYS.some(k => limits[k]! < RETRIEVAL_STAGE_LIMITS[k].min || limits[k]! > RETRIEVAL_STAGE_LIMITS[k].max)) return "out_of_bounds";
  if (limits["plan.shortlist"]! > limits["plan.candidateBuffer"]!) return "out_of_bounds";
  return null;
}

export function admitRetrievalTuning(p: RetrievalTuningProposal): TuningDecision {
  const a = p.basePreset, b = p.proposedPreset;
  if (a.profileId !== b.profileId) return { status: "refused", reason: "profile_change" };
  const refusal = limitsRefusal(b.stageLimits);
  if (refusal) return { status: "refused", reason: refusal };
  if (b.revision !== a.revision + 1 || b.rollbackOf !== null)
    return { status: "refused", reason: "invalid_revision" };
  if (p.evaluation.presetId !== b.id || !p.evaluation.matchedInputHash)
    return { status: "refused", reason: "invalid_revision" };
  return { status: "accepted_for_trial", preset: b };
}
