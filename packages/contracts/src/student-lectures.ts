import type { ArtifactRef } from "./artifacts.js";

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
}
export interface StudentLecturesPage {
  status: "empty" | "ready" | "in_progress";
  lectures: readonly StudentLecture[];
  cursor: string | null;
}
export type StudentLecturesError = "bad_request" | "forbidden" | "sign_in_required" | "unavailable" | "changed" | "not_found";
