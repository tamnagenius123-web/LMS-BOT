import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { GatewayResult } from "./gateway.js";
import type { HighlightCandidate, MediaBounds } from "./highlights.js";
import type { AudioRunOutcome } from "./media.js";

// U42 consumes explicit U41 selections. It does not choose a ranking, reason or playback point.
export interface SelectedHighlight {
  candidate: HighlightCandidate;
  playbackSeconds: number;
  selectionReason: string;
}
export interface CaptureFramesInput {
  tenantId: string; userId: string; runId: string;
  bundle: ArtifactRef; transcript: ArtifactRef;
  selected: readonly SelectedHighlight[];
}
export interface HighlightFrame {
  candidateId: string; playbackSeconds: number; transcriptRef: EvidenceRef; selectionReason: string;
  objectKey: string; sha256: string; byteSize: number;
}
export interface HighlightSetData {
  itemId: string; courseKey: string; contentId: string;
  bundle: ArtifactRef; transcript: ArtifactRef; originalSha256: string;
  selectionKey: string; frames: readonly HighlightFrame[];
}
export type CaptureFramesOutput =
  | { status: "captured"; highlights: ArtifactRef; detail: HighlightSetData }
  | { status: "refused" | "failed"; reason: string }
  | { status: "capability_absent"; tool: "ffmpeg" }
  | { status: "timed_out"; tool: "ffmpeg"; timeoutMs: number };
export interface FrameCommandPort {
  capture(inputPath: string, outputPath: string, playbackSeconds: number): Promise<AudioRunOutcome>;
}

// LV07 produces the U42 selection from U41 candidates. It is a model call on the automatic
// assignment path only; without MR03 evidence the outcome is an explicit "no_selection".
export interface SelectHighlightsInput {
  tenantId: string; userId: string; runId: string;
  bundle: ArtifactRef; transcript: ArtifactRef;
  candidates: readonly HighlightCandidate[];
  media: MediaBounds;
}
export type SelectHighlightsOutput =
  | { status: "selected"; selected: readonly SelectedHighlight[]; modelId: string;
      captureRequestId: string; capture: GatewayResult<CaptureFramesOutput> }
  | { status: "no_selection" | "waiting_budget" | "refused"; reason: string };
