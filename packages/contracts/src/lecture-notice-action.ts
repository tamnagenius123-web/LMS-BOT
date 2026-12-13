import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { LectureNoticeComparison } from "./lecture-notice-comparison.js";

// U45.1 compares existing unambiguous U43 dates. It does not decide whether
// two announcements describe the same event, normalize new date forms or spend on a model.
export interface CompareLectureNoticesInput {
  tenantId: string; userId: string; runId: string; courseKey: string;
  snapshot: ArtifactRef; transcript: ArtifactRef;
}
export type LectureComparisonPendingReason = "scan_incomplete" | "scan_unverifiable"
  | "notice_dates_unresolved" | "transcript_incomplete" | "transcript_date_unresolved";
export interface LectureComparisonEntry {
  // Stable across later written snapshots for the same exact spoken evidence.
  id: string; candidateIndex: number; date: string | null; quote: string;
  transcriptSpan: EvidenceRef; playback: EvidenceRef | null;
  comparison: LectureNoticeComparison;
  pendingReason: LectureComparisonPendingReason | null;
}
/** A written-notice date phrase that could not be dated (e.g. 이번 주); the notice body span is its evidence. */
export interface UnresolvedNoticeDate { quote: string; noticeSpan: EvidenceRef }
export interface LectureComparisonData {
  userId: string; courseKey: string; snapshot: ArtifactRef; originSnapshot: ArtifactRef | null;
  transcript: ArtifactRef; transcriptDigest: ArtifactRef;
  collectionSequence: number; generation: number; receiptVersion: string;
  asOf: string | null; noticeSources: readonly ArtifactRef[]; noticeDigests: readonly ArtifactRef[];
  pendingReason: LectureComparisonPendingReason | "no_transcript_dates" | null;
  // A resolved same-date match is reported despite these; a date without a resolved match stays pending while any exist.
  unresolvedNotices: readonly UnresolvedNoticeDate[];
  entries: readonly LectureComparisonEntry[]; evaluationKey: string;
}
export type CompareLectureNoticesOutput =
  | { status: "compared"; artifact: ArtifactRef; detail: LectureComparisonData }
  | { status: "refused" | "unavailable"; reason: string };
