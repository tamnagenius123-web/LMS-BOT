import type { Artifact, ArtifactRef } from "./artifacts.js";
import type { RawItem } from "./collection.js";

export interface ResolutionEvidence {
  kind: "commons-embed" | "commons-thumbnail" | "direct-media-url";
  matched: string; // the exact URL text observed in the body
}

// A fully determined playable source: content and tenant path both observed,
// so the URL is either the documented pattern applied to observed parts or a
// documented-pattern URL observed verbatim.
export interface VideoSourceCandidate {
  contentId: string; tenantPath: string; url: string;
  evidence: readonly ResolutionEvidence[];
}

// The stored resolution record. `resolved` is the only status with a
// sourceUrl; `unresolved` names why no source could be backed (evidence may
// still be present — a partial observation is recorded, not discarded);
// `conflict` names the competing candidates instead of picking one.
export interface VideoResolution {
  itemId: string; courseKey: string;
  status: "resolved" | "unresolved" | "conflict";
  contentId: string | null; tenantPath: string | null; sourceUrl: string | null;
  candidates: readonly VideoSourceCandidate[];
  evidence: readonly ResolutionEvidence[];
  reason: string | null;
}

// What a resolver concludes from one item, before storage. `not-video` is a
// conclusion too: the pass states the skip instead of silently passing over.
export type ResolverOutcome =
  | { status: "resolved"; contentId: string; tenantPath: string; sourceUrl: string;
      candidates: readonly VideoSourceCandidate[]; evidence: readonly ResolutionEvidence[] }
  | { status: "unresolved"; reason: string; contentId: string | null;
      evidence: readonly ResolutionEvidence[] }
  | { status: "conflict"; reason: string; candidates: readonly VideoSourceCandidate[];
      evidence: readonly ResolutionEvidence[] }
  | { status: "not-video"; reason: string };

// The resolution rule is a port: the measured Commons rule is the default
// implementation, and a future observed route (EverLec, attachment launches)
// plugs in behind the same shape instead of growing this unit.
export interface VideoResolverPort { resolve(item: RawItem): ResolverOutcome }

// The stored item the resolution reads. The request names a revision; the
// bytes come from storage, never from request payloads.
export interface ItemSourcePort { readItem(ref: ArtifactRef): Promise<Artifact<RawItem> | null> }

export interface ResolveVideoInput {
  tenantId: string; userId: string; runId: string; item: ArtifactRef;
}
export type ResolveVideoOutput =
  | { status: "resolved" | "unresolved" | "conflict"; resolution: ArtifactRef; detail: VideoResolution }
  | { status: "skipped"; reason: string };

export interface DownloadPrepareData {
  itemId: string; courseKey: string;
  contentId: string; tenantPath: string; sourceUrl: string;
  objectKey: string; byteSize: number; sha256: string;
  // Present when this download replaced a staging that failed completion's
  // validation (e.g. an HTML 200 instead of media): which bytes, and why.
  rejectedStaging?: { sha256: string; reason: string };
}

export interface PrepareDownloadInput {
  tenantId: string; userId: string; runId: string; resolution: ArtifactRef;
}
// `refused` is a conclusion, not an error: only a `resolved` resolution may
// be downloaded, and an unresolved/conflict one is named, never fetched.
// `timed_out` is the transfer killed at its time limit: nothing is staged,
// and a later run downloads again.
export type PrepareDownloadOutput =
  | { status: "prepared"; prepare: ArtifactRef; detail: DownloadPrepareData }
  | { status: "refused"; reason: string }
  | { status: "timed_out"; reason: string; timeoutMs: number };

// The network is a port: production downloads through the runtime's fixed
// curl command; tests substitute a local fixture writer. Resolving with
// nothing is a finished transfer; a rejected promise is a transport failure
// and a `timed_out` outcome a transfer killed at its limit — no bytes are
// staged from either.
export interface DownloadTimedOut { status: "timed_out"; timeoutMs: number }
export interface DownloadPort { download(url: string, destPath: string): Promise<void | DownloadTimedOut> }

// What a probe of the staged file concludes. `capability_absent` is its own
// outcome, never a fabricated duration: the tool is not in this runtime.
export type ProbeOutcome =
  | { status: "ok"; durationSeconds: number; formatName: string | null }
  | { status: "capability_absent"; tool: string }
  | { status: "unreadable"; reason: string };
export interface MediaProbePort { probeFile(path: string): Promise<ProbeOutcome> }

// The bundle's original-video part. `durationSeconds` is null exactly when
// the probe could not run (probe: "capability_absent"); a probe that ran
// and found no readable duration fails the completion instead (F3-R3).
export interface MediaOriginal {
  objectKey: string; sha256: string; byteSize: number;
  durationSeconds: number | null; formatName: string | null;
  probe: "ok" | "capability_absent";
}

// The stored bundle record. U36 commits the original only (`audio: null`);
// U37 advances the same bundle chain with the extracted audio. The
// transcript part lands in later units, so a bundle here is partial by
// construction (F3-R1). On a failed verification `original` is null and
// `failure` names why — the failure state is stored, the bytes are not
// committed as an original.
export interface MediaBundleData {
  itemId: string; courseKey: string; contentId: string;
  original: MediaOriginal | null; audio: MediaAudio | null; failure: string | null;
}

export interface CompleteDownloadInput {
  tenantId: string; userId: string; runId: string; prepare: ArtifactRef;
}
export type CompleteDownloadOutput =
  | { status: "completed"; bundle: ArtifactRef; detail: MediaBundleData }
  | { status: "failed"; bundle: ArtifactRef; detail: MediaBundleData; reason: string };

export interface MediaAudioSettings {
  channels: number; sampleRateHz: number; bitrateKbps: number; format: string;
}

// One chunk entry inside the bundle's audio part: where the chunk artifact
// lives and where its bytes live, with the lecture offsets it covers.
export interface MediaAudioChunkRef {
  index: number; startSeconds: number; endSeconds: number;
  chunk: ArtifactRef; objectKey: string; sha256: string; byteSize: number;
}

// The bundle's extracted-audio part. `durationSeconds` is null exactly when
// the audio probe could not run (probe: "capability_absent") — the same
// honesty rule as MediaOriginal; chunk boundaries need a measured duration,
// so the chunk list is empty in that case rather than guessed, and a later
// run that can probe cuts the chunks from this stored audio.
export interface MediaAudio {
  objectKey: string; sha256: string; byteSize: number;
  durationSeconds: number | null; formatName: string | null;
  probe: "ok" | "capability_absent";
  settings: MediaAudioSettings;
  chunks: readonly MediaAudioChunkRef[];
}

// The stored record of one AudioChunk artifact.
export interface AudioChunkData {
  itemId: string; courseKey: string; contentId: string;
  index: number; startSeconds: number; endSeconds: number;
  objectKey: string; sha256: string; byteSize: number;
}

// One fixed-command run's outcome. `capability_absent` is its own outcome:
// the tool is not in this runtime, and no output is fabricated for it.
// So is `timed_out`: the run was killed at its limit, not failed by the tool.
export type AudioRunOutcome =
  | { status: "ok" }
  | { status: "capability_absent"; tool: string }
  | { status: "timed_out"; tool: string; timeoutMs: number }
  | { status: "failed"; reason: string };
// The fixed-command surface is a port: production runs ffmpeg through the
// runtime dispatcher (argument arrays only, never a shell); tests
// substitute fixture runners.
export interface AudioCommandPort {
  extract(inputPath: string, outputPath: string): Promise<AudioRunOutcome>;
  extractChunk(inputPath: string, outputPath: string,
    startSeconds: number, durationSeconds: number): Promise<AudioRunOutcome>;
}

// What a probe of the extracted audio concludes: the stream facts F3-R4's
// readback checks (mono, 16 kHz) plus the duration chunking is planned from.
export type AudioProbeOutcome =
  | { status: "ok"; durationSeconds: number; channels: number; sampleRateHz: number;
      formatName: string | null }
  | { status: "capability_absent"; tool: string }
  | { status: "unreadable"; reason: string };
export interface AudioProbePort { probeAudio(path: string): Promise<AudioProbeOutcome> }

export interface ExtractAudioInput {
  tenantId: string; userId: string; runId: string; bundle: ArtifactRef;
}
// `refused` is a conclusion, not an error: a bundle without a verified
// original has nothing to extract. `failed` and `capability_absent` advance
// the bundle head to a record naming the failure — the stage stops visibly
// (tasks.md U37) instead of leaving a silent gap.
export type ExtractAudioOutput =
  | { status: "extracted"; bundle: ArtifactRef; detail: MediaBundleData }
  | { status: "failed"; bundle: ArtifactRef; detail: MediaBundleData; reason: string }
  | { status: "capability_absent"; bundle: ArtifactRef; detail: MediaBundleData; tool: string }
  | { status: "refused"; reason: string };
