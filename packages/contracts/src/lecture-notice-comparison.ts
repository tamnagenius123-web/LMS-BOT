// Video-only notice comparison and tagging (U45). Deterministic over
// already-extracted date candidates (U43 supplies the transcript side).
// An incomplete LMS snapshot can never produce `video_only_as_of`, and
// snapshot completeness is an input, never inferred from an empty result.
// SPEC-UNDECIDED: date normalization/time-zone rules; duplicate candidate
// precedence; what constitutes a complete snapshot beyond the boolean;
// ambiguous relative dates; date-only vs date+event identity equality.

export interface NoticeDateCandidate { readonly date: string; readonly sourceRef: string }
export interface NoticeSnapshot {
  readonly snapshotId: string;
  readonly complete: boolean;
  readonly observedAt: string;
  readonly noticeDates: readonly NoticeDateCandidate[];
}
export interface TranscriptNoticeCandidates {
  readonly transcriptRef: string;
  readonly dates: readonly NoticeDateCandidate[];
}
export type LectureNoticeComparison =
  | { readonly status: "matched"; readonly matchedDates: readonly string[]; readonly snapshotId: string; readonly transcriptRef: string }
  | { readonly status: "video_only_as_of"; readonly videoOnlyDates: readonly string[]; readonly snapshotId: string; readonly transcriptRef: string; readonly asOf: string }
  | { readonly status: "comparison_pending"; readonly reason: "snapshot_incomplete" | "no_snapshot" | "no_transcript_dates"; readonly snapshotId: string | null; readonly transcriptRef: string | null };

export function compareLectureNotices(
  snapshot: NoticeSnapshot | null, transcript: TranscriptNoticeCandidates,
): LectureNoticeComparison {
  if (!snapshot) return { status: "comparison_pending", reason: "no_snapshot", snapshotId: null, transcriptRef: transcript.transcriptRef };
  if (!snapshot.complete) return { status: "comparison_pending", reason: "snapshot_incomplete", snapshotId: snapshot.snapshotId, transcriptRef: transcript.transcriptRef };
  if (transcript.dates.length === 0) return { status: "comparison_pending", reason: "no_transcript_dates", snapshotId: snapshot.snapshotId, transcriptRef: transcript.transcriptRef };
  const noticeDates = new Set(snapshot.noticeDates.map(x => x.date));
  const matchedDates = [...new Set(transcript.dates.map(x => x.date).filter(x => noticeDates.has(x)))].sort();
  const videoOnlyDates = [...new Set(transcript.dates.map(x => x.date).filter(x => !noticeDates.has(x)))].sort();
  if (videoOnlyDates.length > 0)
    return { status: "video_only_as_of", videoOnlyDates, snapshotId: snapshot.snapshotId, transcriptRef: transcript.transcriptRef, asOf: snapshot.observedAt };
  return { status: "matched", matchedDates, snapshotId: snapshot.snapshotId, transcriptRef: transcript.transcriptRef };
}
