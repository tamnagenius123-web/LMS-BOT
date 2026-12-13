import type { ArtifactRef } from "./artifacts.js";

/** Projection of stored comparisons bound to the enclosing lecture's exact transcript revision. */
export interface StudentLectureNoticeComparison {
  status: "not_compared" | "pending" | "ready";
  entries: readonly {
    id: string;
    date: string | null;
    quote: string;
    startSeconds: number | null;
    endSeconds: number | null;
    status: "matched" | "video_only_as_of" | "comparison_pending";
    asOf: string | null;
  }[];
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
  highlights: readonly [];
  highlightStatus: "unavailable";
  noticeComparison?: StudentLectureNoticeComparison;
}
export interface StudentLecturesPage {
  status: "empty" | "ready" | "in_progress";
  lectures: readonly StudentLecture[];
  cursor: string | null;
}
export type StudentLecturesError = "bad_request" | "forbidden" | "sign_in_required" | "unavailable" | "changed" | "not_found";
