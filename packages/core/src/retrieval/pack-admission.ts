import type { RerankScore } from "./rerank.js";

// RAG-09 pack admission. The answer gate is unchanged: nothing at or above the absolute relevance threshold means the
// grounded path does not answer and packs nothing. Once it answers, a candidate is admitted when it reaches the
// threshold, is protected, or (when the active preset turns it on) scores at least `relativeAdmitPermille`/1000 of the
// top score. The relative rule keeps a sibling passage of a multi-source support set that the absolute cut alone drops;
// a zero score is never admitted by it. Order is preserved.
export interface PackAdmissionLimits { thresholdPermille: number; relativeAdmitPermille: number }

export function admitForPack<T extends Pick<RerankScore, "score" | "protected">>(order: readonly T[], limits: PackAdmissionLimits):
  { answering: boolean; kept: T[] } {
  const threshold = limits.thresholdPermille / 1000, relative = limits.relativeAdmitPermille / 1000;
  const top = order.reduce((n, s) => Math.max(n, s.score), 0);
  if (!(top >= threshold)) return { answering: false, kept: [] };
  const floor = relative > 0 ? top * relative : Infinity;
  return { answering: true, kept: order.filter(s => s.score >= threshold || s.protected || (s.score > 0 && s.score >= floor)) };
}
