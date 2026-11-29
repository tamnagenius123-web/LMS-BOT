import type { EvidenceRef } from "./artifacts.js";

// Highlight candidate selection contracts (U41, candidate layer only).
// The selection policy is injected: signal taxonomy, weights, ranking,
// diversity, count/duration limits and tie-breaking are SPEC-UNDECIDED
// and are never hardcoded here. This contract enforces provenance and
// media/transcript bounds only. Frame extraction is U42, not this unit.

export interface MediaBounds { readonly durationSeconds: number }
export interface HighlightSignal {
  readonly kind: string;
  readonly value: number;
  readonly evidence: EvidenceRef;
}
export interface HighlightCandidate {
  readonly id: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly transcriptRef: EvidenceRef;
  readonly signals: readonly HighlightSignal[];
}
export interface HighlightPolicyInput {
  readonly candidates: readonly HighlightCandidate[];
  readonly media: MediaBounds;
  // SPEC-UNDECIDED: selection signal weights and ranking policy are injected.
  readonly policy: HighlightSelectionPolicy;
}
export interface HighlightSelectionPolicy {
  select(candidates: readonly HighlightCandidate[]): readonly HighlightCandidate[];
}
export type HighlightSelection =
  | { readonly status: "selected"; readonly candidates: readonly HighlightCandidate[] }
  | { readonly status: "refused"; readonly code: "invalid_media" | "invalid_candidate" | "policy_rejected"; readonly reason: string };

const validEvidence = (r: EvidenceRef): boolean =>
  !!r.tenantId && !!r.artifactId && !!r.revisionId &&
  (r.anchor.kind !== "time" || (Number.isFinite(r.anchor.startSeconds) &&
    Number.isFinite(r.anchor.endSeconds) && r.anchor.startSeconds >= 0 &&
    r.anchor.endSeconds > r.anchor.startSeconds));

export function selectHighlights(input: HighlightPolicyInput): HighlightSelection {
  if (!Number.isFinite(input.media.durationSeconds) || input.media.durationSeconds <= 0)
    return { status: "refused", code: "invalid_media", reason: "media duration must be positive" };
  for (const c of input.candidates) {
    if (!c.id || !Number.isFinite(c.startSeconds) || !Number.isFinite(c.endSeconds) ||
      c.startSeconds < 0 || c.endSeconds <= c.startSeconds ||
      c.endSeconds > input.media.durationSeconds || !validEvidence(c.transcriptRef) ||
      c.transcriptRef.anchor.kind !== "time" ||
      c.transcriptRef.anchor.startSeconds > c.startSeconds ||
      c.transcriptRef.anchor.endSeconds < c.endSeconds ||
      c.signals.some(s => !s.kind || !Number.isFinite(s.value) || !validEvidence(s.evidence)))
      return { status: "refused", code: "invalid_candidate", reason: `candidate ${c.id || "(unnamed)"} violates media or transcript bounds` };
  }
  const selected = input.policy.select(input.candidates);
  if (selected.some(s => !input.candidates.some(c => c.id === s.id)))
    return { status: "refused", code: "policy_rejected", reason: "policy returned a candidate outside its input set" };
  return { status: "selected", candidates: selected };
}
