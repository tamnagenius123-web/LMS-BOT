import type { ArtifactRef } from "./artifacts.js";
import type { ProviderId } from "./model.js";
export interface SpeechProfile {
  id: string; provider: ProviderId;
  model: string; evaluated: boolean; diarization: boolean; wordTimestamps: boolean;
  cleanedText: boolean; pricingRevision: string;
}
// A profile the service itself evaluated, with the conservative rate used to bound a chunk's charge.
export interface VerifiedSpeechProfile { profile: SpeechProfile; upperUSDPerSecond: number }
export interface SpeechChunk {
  tenantId: string; recording: ArtifactRef; index: number;
  offsetSeconds: number; durationSeconds: number; audio: ArtifactRef;
}
export interface SpeechResult {
  chunk: SpeechChunk; text: string;
  words: readonly { text: string; start: number; end: number; speaker?: string }[];
  accountedUSD: number; providerRequestId: string;
}
export interface SpeechPort { transcribe(chunk: SpeechChunk, profile: SpeechProfile): Promise<SpeechResult> }
export function usableSpeechProfile(p: SpeechProfile): boolean {
  return p.evaluated && !!p.model && !!p.pricingRevision && p.diarization && p.wordTimestamps && p.cleanedText;
}

// Metered chunk transcription (F3, unit U38): a bundle's stored AudioChunks
// (U37) are dispatched in order through the guarded speech port — the gate
// verifies the requested profile against the server-held evaluated list
// before any audio moves, and the shared paid meter reserves the chunk's
// conservative bound, dispatches, and settles the actual charge (F3-R15).
// This unit is the dispatch machinery only: no provider adapter, model ID,
// or price list is defined here, because the live STT profile is an open
// owner decision (spec source gaps). Until a verified profile exists the
// gate refuses every dispatch with `speech_provider_required` and nothing
// is sent — the pass reports that state instead of changing provider.

// The stored result of one dispatched chunk: the transcript text with its
// source offset and the settled usage, revision-linked to the chunk
// artifact it transcribed. Its existence is the resume marker (F3-R5): a
// re-run skips a chunk that already has a result matching its exact chunk
// revision, so a completed chunk is never dispatched — or billed — twice.
export interface ChunkTranscriptData {
  chunk: ArtifactRef; index: number; offsetSeconds: number; durationSeconds: number;
  text: string; words: SpeechResult["words"];
  profileId: string; providerRequestId: string; accountedUSD: number;
}

export interface TranscribeChunksInput {
  tenantId: string; userId: string; runId: string; bundle: ArtifactRef;
  profile: SpeechProfile;
}
// One chunk's state after a pass. `skipped` = a matching stored result
// already existed (nothing dispatched, nothing billed this pass);
// `pending` = never dispatched because the pass stopped at the daily cap;
// `failed` = dispatched and refused by the provider/transport — no result
// is stored, so a later pass retries exactly this chunk.
export interface ChunkDispatchState {
  index: number;
  status: "completed" | "skipped" | "failed" | "pending";
  result: ArtifactRef | null; accountedUSD: number | null; reason: string | null;
}
// `accountedUSD` on a pass output is what this pass settled; skipped
// chunks contribute nothing. `waiting_budget` keeps the undispatched
// chunks `pending` — the run waits, it does not fail (F3-R15). An unknown
// billing outcome surfaces the same way: the shared counter keeps the
// chunk's full bound and freezes the day, so the chunk stays pending and
// no result is claimed for it.
export type TranscribeChunksOutput =
  | { status: "completed"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number }
  | { status: "partial"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number }
  | { status: "waiting_budget"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number; reason: string }
  | { status: "speech_provider_required"; reason: string }
  | { status: "refused"; reason: string };

// Transcript stitching and timestamp index (F3, unit U39): the bundle's
// chunk transcripts (U38) are joined into one Transcript artifact under
// the measured assembly rule (F3-R6): chunk texts verbatim, in chunk
// order, chunks separated by a blank line; relative word times converted
// to lecture offsets by adding the chunk's offset. The pipeline cuts
// chunks at 600-second hard cuts with 0-second overlap (F3-R5), so no
// overlap-dedup logic exists here. The raw chunk results stay in their
// own artifacts — the transcript references the exact revisions it
// consumed and transforms nothing but the timestamps: no summarizing,
// no correcting, no rewriting (the owner's verbatim-transcript rule).
//
// A chunk with no usable stored result — never dispatched, failed, or
// an empty text (an empty chunk aborts final assembly, F3-R6) — is a
// gap: the transcript stays `partial`, the gap's lecture range is named
// in the index, and no text is fabricated for it. A transcript is
// `complete` only when every chunk of the bundle contributed. Chunk
// usage is summed over the chunks present; while any chunk is missing
// the total is unknown and `accountedUSD` is null — never zero.

// One transcribed chunk's span in the stitched transcript: its verbatim
// text, its lecture-offset range, its words re-based to lecture offsets,
// and the exact chunk and result revisions it came from.
export interface TranscriptSegment {
  index: number; chunk: ArtifactRef; result: ArtifactRef;
  startSeconds: number; endSeconds: number;
  text: string;
  words: readonly TranscriptWord[];
  accountedUSD: number;
}

// One word of the timestamp index, in lecture offsets. The index is
// monotonic by construction: every word lies inside its chunk's range
// and starts no earlier than the word before it. A provider time that
// breaks that is never passed through — it is clamped to the chunk range
// or the word is left out of the index, and either is counted in
// `TranscriptData.wordTimeFlags` (the verbatim text is never touched).
// `span` is the word's character range in `TranscriptData.text`, present
// only when the word list lines up with the chunk text in order.
export interface TranscriptWord {
  text: string; start: number; end: number; speaker?: string;
  span?: { start: number; end: number };
}
// Per-chunk count of provider word times that did not fit the chunk.
// Only chunks with a non-zero count are listed.
export interface TranscriptWordTimeFlag { index: number; clamped: number; rejected: number }

// When the lecture itself occurred, and where that was read from. The
// only accepted source is the collected item's own recorded occurrence
// time (the RawItem artifact's `sourceOccurredAt`), reached through the
// bundle's revision lineage. The item's `modifiedAt` is its last LMS
// edit, not the lecture, and stitch/processing time is never used: with
// no recorded occurrence this is null and relative dates stay unresolved.
export interface TranscriptOccurrence {
  occurredAt: string; basis: "item-source-occurred-at"; item: ArtifactRef;
}

// One chunk range the transcript does not cover, with the reason. The
// index (segments + gaps, in chunk order) always spans the bundle's
// whole chunk list, so a reader can see exactly what is missing.
export interface TranscriptGap {
  index: number; chunk: ArtifactRef;
  startSeconds: number; endSeconds: number;
  reason: string;
}

export interface TranscriptData {
  itemId: string; courseKey: string; contentId: string;
  status: "complete" | "partial";
  text: string;
  segments: readonly TranscriptSegment[];
  gaps: readonly TranscriptGap[];
  accountedUSD: number | null;
  // Which of the bundle's chunk indices this transcript covers. A
  // consumer must read `missing` (or `status`) before treating the text
  // as the whole lecture.
  completeness: { expected: number; present: readonly number[]; missing: readonly number[] };
  occurrence: TranscriptOccurrence | null;
  wordTimeFlags: readonly TranscriptWordTimeFlag[];
}

export interface StitchTranscriptInput {
  tenantId: string; userId: string; runId: string; bundle: ArtifactRef;
}
export type StitchTranscriptOutput =
  | { status: "complete" | "partial"; transcript: ArtifactRef; detail: TranscriptData }
  | { status: "refused"; reason: string };
