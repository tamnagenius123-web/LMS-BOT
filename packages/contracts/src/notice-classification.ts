import type { ArtifactRef } from "./artifacts.js";
import type { ExtractDateCandidatesInput, NoticeDateDigestData } from "./digest.js";
import type { ModelResult } from "./model.js";

// Semantic suggestions derived from a notice body. They never authorize a calendar edit.
// An urgency label records explicit wording, not a deadline-relative clock heuristic.
export type NoticeCategory = "deadline" | "exam" | "submission" | "class-cancellation" | "general" | "unknown";
// Offsets use JavaScript UTF-16 body indices and never split a surrogate pair.
export interface NoticeBodyEvidence { start: number; end: number; text: string }
export interface NoticeClassification {
  categories: readonly { kind: NoticeCategory; evidence: NoticeBodyEvidence }[];
  urgency: { level: "explicit_urgent" | "unspecified"; evidence: readonly NoticeBodyEvidence[] };
}
export type NoticeClassificationOutcome =
  | { status: "classified"; value: NoticeClassification }
  | { status: "unresolved"; reason: "invalid_model_output" | "provider_invalid_output" };

export interface NoticeClassificationData {
  cacheKey: string;
  userId: string;
  source: ArtifactRef;
  sourceHash: string;
  dateDigest: ArtifactRef;
  outcome: NoticeClassificationOutcome;
  // Historical call evidence, not a charge made by a warm read. Effective provider effort is not inferred.
  // Null only when the broker threw invalid_output without returning a ModelResult.
  // The shared paid counter remains the cost authority for that failed attempt.
  generation: Pick<ModelResult, "provider" | "model" | "effort" | "receipt"> | null;
}
export type ClassifyNoticeInput = ExtractDateCandidatesInput;
export type ClassifyNoticeOutput =
  | { status: "classified" | "unresolved"; classification: ArtifactRef; detail: NoticeClassificationData;
      dates: { digest: ArtifactRef; detail: NoticeDateDigestData } }
  | { status: "waiting_budget"; reason: string }
  | { status: "refused"; reason: string };
