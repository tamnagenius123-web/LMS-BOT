import type { ArtifactRef } from "./artifacts.js";

// LV02 — the F3 lecture pipeline vocabulary (docs/design/F3_LECTURE_VIDEO_PIPELINE.md §3.1).
// Each step names exactly one existing media action; its input is the previous step's output
// reference. Highlight capture is not a step: it needs an explicit U41 selection (LV07).
export const LECTURE_STEPS = [
  "resolve", "download.prepare", "download.complete", "audio.extract", "transcribe", "stitch",
] as const;
export type LectureStep = (typeof LECTURE_STEPS)[number];

export const LECTURE_STEP_ACTION: Readonly<Record<LectureStep, string>> = {
  resolve: "media-resolve.resolve",
  "download.prepare": "media-download.prepare", "download.complete": "media-download.complete",
  "audio.extract": "media-audio.extract", transcribe: "media-transcribe.transcribe", stitch: "media-stitch.stitch",
};

// Where a step runs: the media Worker needs no host; the others need a workdir and fixed commands.
export type LectureStepHost = "media-worker" | "runtime-host";
export const LECTURE_STEP_HOST: Readonly<Record<LectureStep, LectureStepHost>> = {
  resolve: "media-worker", "download.prepare": "runtime-host", "download.complete": "runtime-host",
  "audio.extract": "runtime-host", transcribe: "media-worker", stitch: "media-worker",
};

// The action input field that carries the step's input reference, and the output field
// that carries the reference the next step consumes (media.ts, speech.ts).
export const LECTURE_STEP_IO: Readonly<Record<LectureStep, { input: string; output: string }>> = {
  resolve: { input: "item", output: "resolution" },
  "download.prepare": { input: "resolution", output: "prepare" },
  "download.complete": { input: "prepare", output: "bundle" },
  "audio.extract": { input: "bundle", output: "bundle" },
  transcribe: { input: "bundle", output: "bundle" },
  stitch: { input: "bundle", output: "transcript" },
};

// Idempotency key: the item revision plus the step. Replaying a key creates no second
// artifact; the media stores' content keys already guarantee it.
export interface LectureRunKey { tenantId: string; item: ArtifactRef; step: LectureStep }
