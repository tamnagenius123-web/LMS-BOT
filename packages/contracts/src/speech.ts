import type { ArtifactRef } from "./artifacts.js";
import { ModelFault } from "./model.js";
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
// Thrown by a speech adapter when the provider definitely did no billable work: the request never left,
// or it was rejected up front (the same statuses terra.ts treats as non-charges). The gate settles such a
// call at $0 so its reservation is released. Every other failure has an unknown billing outcome.
export class SpeechNotCharged extends ModelFault {}
// What the guarded port returns. `budgetStop` is non-null when the result was paid for but its charge
// exceeded the reserved bound: the meter recorded the overrun and froze the day, and the caller must
// keep the result (it will not be re-sent) and dispatch nothing further.
export interface MeteredSpeechResult extends SpeechResult { budgetStop: string | null }
declare const meteredSpeechBrand: unique symbol;
// A speech port whose every call is profile-verified and metered. The brand has no runtime value and is
// not exported, so the only producer is `guardedSpeechPort`; chunk dispatch accepts nothing else.
export interface MeteredSpeechPort {
  readonly [meteredSpeechBrand]: true;
  transcribe(chunk: SpeechChunk, profile: SpeechProfile, attempt?: number): Promise<MeteredSpeechResult>;
}
export function usableSpeechProfile(p: SpeechProfile): boolean {
  return p.evaluated && !!p.model && !!p.pricingRevision && p.diarization && p.wordTimestamps && p.cleanedText;
}

export interface ChunkTranscriptData {
  chunk: ArtifactRef; index: number; offsetSeconds: number; durationSeconds: number;
  text: string; words: SpeechResult["words"];
  profileId: string; providerRequestId: string; accountedUSD: number;
  // Paid dispatches behind this record (absent = 1). An empty transcript is stored with empty `text` so
  // its charge stays tracked; `accountedUSD` is the sum over every paid attempt for this chunk.
  attempts?: number;
}

export interface TranscribeChunksInput {
  tenantId: string; userId: string; runId: string; bundle: ArtifactRef;
  profile: SpeechProfile;
}
// One chunk's state after a pass. `skipped` = a matching stored result
// already existed (nothing dispatched, nothing billed this pass);
// `pending` = never dispatched because the pass stopped at the daily cap;
// or after a bounded run of consecutive failures (`reason` says which);
// `failed` = dispatched and refused by the provider/transport — no result
// is stored, so a later pass retries exactly this chunk — or the provider
// returned an empty transcript: that paid attempt is stored (`result`)
// with empty text and retried by later passes a bounded number of times.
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
// no result is claimed for it. A known charge above the bound (overrun)
// also stops the pass as `waiting_budget`, but its paid result is stored.
// `waiting_paid_call` = another paid call holds the meter's reservation
// (or a crashed one has not gone stale yet): nothing is spent or exhausted.
export type TranscribeChunksOutput =
  | { status: "completed"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number }
  // U60: `exhausted` = every chunk not completed has used up its retries (an empty transcript past its attempt
  // limit), so no later pass can change the outcome and the bundle is ready to stitch as a partial transcript.
  | { status: "partial"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number; exhausted?: true }
  | { status: "waiting_budget"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number; reason: string }
  | { status: "waiting_paid_call"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number; reason: string }
  // U62: the provider refused the speech key; nothing further was sent. The undispatched chunks stay `pending`.
  | { status: "reauth_required"; bundle: ArtifactRef; chunks: readonly ChunkDispatchState[]; accountedUSD: number; reason: string }
  | { status: "speech_provider_required"; reason: string }
  | { status: "refused"; reason: string };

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
  // Present on complete transcripts with a reusable timestamp index.
  stitchCacheKey?: string;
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
