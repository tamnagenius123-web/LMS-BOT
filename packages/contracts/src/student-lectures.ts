import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { LectureComparisonData, LectureComparisonPendingReason } from "./lecture-notice-action.js";
import type { LectureStep } from "./lecture-pipeline.js";

/** Projection of stored comparisons bound to the enclosing lecture's exact transcript revision. */
export interface StudentLectureNoticeComparison {
  status: "not_compared" | "pending" | "ready";
  /** Why the comparison waits (#1060); absent only from projections written before it. */
  pendingReason?: LectureComparisonData["pendingReason"];
  /** Written-notice phrases that could not be dated, quoted with their notice body span. */
  unresolvedNotices?: readonly { quote: string; noticeRef: EvidenceRef }[];
  entries: readonly {
    id: string;
    date: string | null;
    quote: string;
    startSeconds: number | null;
    endSeconds: number | null;
    status: "matched" | "video_only_as_of" | "comparison_pending";
    asOf: string | null;
    pendingReason?: LectureComparisonPendingReason | null;
  }[];
}

/** One committed U42 frame for the enclosing lecture's exact transcript revision.
 * Storage keys and image hashes do not cross this boundary; the time span is the evidence. */
export interface StudentLectureHighlight {
  candidateId: string;
  playbackSeconds: number;
  selectionReason: string;
  transcriptRef: ArtifactRef & { anchor: Extract<EvidenceRef["anchor"], { kind: "time" }> };
}

// Student readback only: storage paths, source URLs, provider diagnostics and
// billing records do not cross this boundary. A segment is verbatim evidence,
// not an inferred highlight or a promise that the video player is connected.
export interface StudentLecture {
  title: string;
  sourceRef: ArtifactRef;
  bundleRef: ArtifactRef;
  transcriptRef: ArtifactRef | null;
  status: "complete" | "partial" | "processing" | "failed";
  segments: readonly { index: number; startSeconds: number; endSeconds: number; text: string; transcriptRef: ArtifactRef }[];
  gaps: readonly { index: number; startSeconds: number; endSeconds: number }[];
  highlights: readonly StudentLectureHighlight[];
  highlightStatus: "unavailable" | "ready";
  noticeComparison?: StudentLectureNoticeComparison;
  /** LV02.1: on a processing lecture whose transcription waits for the student's own speech route (강의 전사 key).
   *  U62: `speech_key_rejected` when the provider refused that key; it waits for a replaced key. */
  waiting?: "speech_route_required" | "speech_key_rejected" | "media_retrying"; // U99: a passing media fault, retried later
  /** U135: the professor replaced the video; this is the earlier video's transcript, kept while the new one is
   *  processed ("processing") or after its processing failed ("failed"). */
  replacing?: "processing" | "failed";
  /** U99: on a failed lecture that stopped after its passing-fault retries ran out. */
  gaveUp?: true;
  /** U62: on a failed lecture whose pipeline step failed: the step it stopped at. The internal failure detail stays private. */
  stoppedAt?: LectureStep;
  /** U100: the school no longer lists this lecture (U57's rule: the latest complete from-start scan of its course). Its
   *  stored original and transcript stay readable; a round that could not list the course proves nothing. */
  removed?: true;
}
export interface StudentLecturesPage {
  status: "empty" | "ready" | "in_progress";
  lectures: readonly StudentLecture[];
  cursor: string | null;
}
export type StudentLecturesError = "bad_request" | "forbidden" | "sign_in_required" | "unavailable" | "changed" | "not_found";
