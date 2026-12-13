import { z } from "zod";
import type { ArtifactRef } from "./artifacts.js";
import type { ExtractDateCandidatesInput, NoticeDateDigestData } from "./digest.js";
import type { ModelResult } from "./model.js";

// Semantic suggestions derived from a notice body. They never authorize a calendar edit.
// An urgency label records explicit wording, not a deadline-relative clock heuristic.
// U125: assignment-cancellation — the assignment's own body says it is cancelled; its LMS deadline stays a marked candidate.
const category = z.enum(["deadline", "exam", "submission", "class-cancellation", "assignment-cancellation", "general", "unknown"]);
export type NoticeCategory = z.infer<typeof category>;
// Offsets use JavaScript UTF-16 body indices and never split a surrogate pair.
export interface NoticeBodyEvidence { start: number; end: number; text: string }
export interface NoticeClassification {
  categories: readonly { kind: NoticeCategory; evidence: NoticeBodyEvidence }[];
  urgency: { level: "explicit_urgent" | "unspecified"; evidence: readonly NoticeBodyEvidence[] };
}
const offset = z.number().int().nonnegative();
const evidence = z.strictObject({ start: offset, end: offset, text: z.string() });
export const noticeClassificationSchema = z.strictObject({
  categories: z.array(z.strictObject({ kind: category, evidence })).min(1).max(6),
  urgency: z.strictObject({ level: z.enum(["explicit_urgent", "unspecified"]), evidence: z.array(evidence).max(3) }),
});

/** Read stored labels only when every quote still names a complete span of this notice body. */
export function parseNoticeClassification(value: unknown, body: string): NoticeClassification | null {
  const result = noticeClassificationSchema.safeParse(value);
  if (!result.success) return null;
  const { categories, urgency } = result.data;
  const kinds = new Set(categories.map(c => c.kind));
  if (kinds.size !== categories.length || (kinds.size > 1 && (kinds.has("general") || kinds.has("unknown")))) return null;
  if ((urgency.level === "explicit_urgent") !== (urgency.evidence.length > 0)
    || new Set(urgency.evidence.map(e => e.start + ":" + e.end)).size !== urgency.evidence.length) return null;
  const splitsPair = (at: number) => at > 0 && at < body.length
    && /[\uD800-\uDBFF]/.test(body[at - 1]!) && /[\uDC00-\uDFFF]/.test(body[at]!);
  for (const span of [...categories.map(c => c.evidence), ...urgency.evidence]) {
    if (span.start >= span.end || span.end > body.length || splitsPair(span.start) || splitsPair(span.end)
      || !span.text.trim() || span.text !== body.slice(span.start, span.end)) return null;
  }
  return result.data;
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
