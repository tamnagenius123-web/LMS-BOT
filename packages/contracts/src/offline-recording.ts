import type { ArtifactRef } from "./artifacts.js";
import type { MediaBundleData } from "./media.js";
import type { MeetingOccurrence } from "./timetable.js";

// Offline upload and course attribution (F4-R11, unit U40).
//
// An offline lecture recording enters the product only through an explicit
// upload (the committed student `Recording` original) plus the student's
// selection of a course and one exact meeting occurrence from the U29
// timetable. The attributed artifact is the recording's only path into
// mapping (U47): it cannot be built without that selection, and the
// selection is checked against the stored timetable, never inferred.

// What the student chose: a timetable course key and the class's local date
// (Asia/Seoul, YYYY-MM-DD). It is an occurrence only if the timetable has a
// meeting of that course on that weekday.
export interface OfflineMeetingSelection { courseKey: string; date: string }

// The stored attribution. Dedup key: the original's SHA-256 within its
// owner, i.e. one attributed artifact per uploaded recording. A replay with
// the same selection writes nothing; a replay with a different selection is
// refused (`attribution_conflict`), because one recording is one lecture.
export interface AttributedRecordingData {
  dedupKey: string;
  // The committed upload, unchanged: the original audio stays where #902
  // stored it, and these fields let a reader re-verify the bytes.
  recording: ArtifactRef;
  original: { objectKey: string; sha256: string; byteSize: number; totalSeconds: number; mimeType: "audio/wav" };
  // The exact timetable revision the selection was checked against.
  timetable: ArtifactRef;
  occurrence: MeetingOccurrence;
}

export interface AttributeOfflineRecordingInput {
  tenantId: string; userId: string; runId: string;
  recording: ArtifactRef;
  // Absent means the student did not choose: the request is refused.
  selection: OfflineMeetingSelection | null;
}

export type OfflineAttributionRefusal =
  | "selection_required" | "recording_unavailable" | "timetable_unavailable"
  | "occurrence_not_in_timetable" | "attribution_conflict";

export type AttributeOfflineRecordingOutput =
  | { status: "attributed"; attributed: ArtifactRef; replayed: boolean; detail: AttributedRecordingData }
  | { status: "refused"; reason: OfflineAttributionRefusal };

// Handoff into F3 (U37 → U38 → U39) as a local file: the attributed
// original is probed with ffprobe and committed as a MediaBundle whose
// original part is the uploaded object itself. No online-video session and
// no U35/U36 resolution or download is involved. Only a current attribution
// can be handed off, so no recording reaches transcription or mapping
// without its course and meeting.
export interface HandoffOfflineRecordingInput {
  tenantId: string; userId: string; runId: string; attributed: ArtifactRef;
}
export type HandoffOfflineRecordingOutput =
  | { status: "handed_off"; bundle: ArtifactRef; detail: MediaBundleData }
  | { status: "failed"; bundle: ArtifactRef; detail: MediaBundleData; reason: string }
  | { status: "refused"; reason: "attribution_required" | "recording_unavailable" };
