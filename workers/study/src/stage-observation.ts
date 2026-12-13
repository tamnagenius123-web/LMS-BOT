import type { GroundedAnswer } from "./grounded-answer.js";

// RAG-08 stage token/cost observability (memo §5.3 operations row, §2.4 step 9): what each stage of a grounded answer
// spent, as counts only. No source IDs, quotes, question text or claim text leave this function, so the observation
// can go to audit journals and usage views without disclosing what the student asked or read.

export interface StageObservation {
  status: GroundedAnswer["status"];
  rerank: { arm: string; requested: string; candidates: number; fallback: string | null; inputTokens: number | null };
  pack: { tokenizerRevision: string; maxTokens: number; tokens: number; requiredUnits: number; keptDiscretionary: number; dropped: number } | null;
  generation: { inputTokens: number; outputTokens: number; accountedUSD: number } | null;
  claims: { kept: number; removed: number } | null;
  totals: { paidCalls: number; accountedUSD: number };
}

export function observeGroundedAnswer(answer: GroundedAnswer): StageObservation {
  const r = answer.rerank;
  const pack = "pack" in answer ? answer.pack : null;
  const generation = answer.status === "answered" ? answer.receipt : null;
  return {
    status: answer.status,
    rerank: { arm: r.arm, requested: r.requested, candidates: r.candidates, fallback: r.fallback ?? null, inputTokens: r.inputTokens ?? null },
    pack: pack && { tokenizerRevision: pack.tokenizerRevision, maxTokens: pack.maxTokens, tokens: pack.tokens,
      requiredUnits: pack.required.units, keptDiscretionary: pack.discretionary.kept, dropped: pack.discretionary.dropped },
    generation: generation && { inputTokens: generation.inputTokens, outputTokens: generation.outputTokens, accountedUSD: generation.accountedUSD },
    claims: answer.status === "answered" ? { kept: answer.claims.length, removed: answer.removed.length }
      : answer.status === "evidence-only" && answer.removed.length ? { kept: 0, removed: answer.removed.length } : null,
    // Settled receipts only: a generation call that faulted returns no receipt here, and its charge (if any) is
    // accounted by the shared paid counter, not by this observation.
    totals: { paidCalls: generation ? 1 : 0, accountedUSD: generation?.accountedUSD ?? 0 },
  };
}
