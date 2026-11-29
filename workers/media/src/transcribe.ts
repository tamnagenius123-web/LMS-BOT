import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import { ModelFault } from "../../../packages/contracts/src/model.js";
import type { MediaBundleData } from "../../../packages/contracts/src/media.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  ChunkDispatchState, ChunkTranscriptData, SpeechChunk, SpeechPort, SpeechProfile,
  TranscribeChunksInput, TranscribeChunksOutput,
} from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Metered chunk STT dispatch (F3, unit U38): the media chain's fourth
// unit. The bundle's stored AudioChunks (U37) are dispatched in order
// through the injected speech port. In production composition that port
// is the B02.6 guarded port over the shared paid counter: the gate
// verifies the requested profile against the server-held evaluated list
// before any audio moves, and the meter reserves each chunk's
// conservative bound (duration × upper rate), dispatches, and settles
// the actual charge (F3-R15). This unit adds no second meter and no
// provider adapter — the live STT profile (model ID, pricing) is an open
// owner decision, so until one is verified every dispatch is refused by
// the gate with `speech_provider_required` and the pass reports exactly
// that, dispatching nothing.
//
// Resume is the measured rule (F3-R5): a chunk whose stored result
// matches its exact chunk revision is skipped — never re-dispatched,
// never re-billed. A chunk the provider refused stores no result, so a
// later pass retries exactly that chunk. At the daily cap the pass stops
// as `waiting_budget` with the undispatched chunks left `pending`; an
// unknown billing outcome surfaces the same way, because the counter
// keeps that chunk's full bound and freezes the day — no result is
// claimed for a chunk whose charge is unknown.

export const INTER_CHUNK_SPACING_MS = 3000; // ORIGINALS_FIELDS §4 (measured pipeline)

export interface MediaTranscribeDeps {
  vault: VaultStore;
  speech: SpeechPort; // production: guardedSpeechPort(inner, sharedCounter, verified)
  now(): string; release: string;
  // The measured 3-second spacing between chunk requests, behind a seam
  // so tests record it instead of waiting it out.
  sleep?: (ms: number) => Promise<void>;
}

const resultArtifactId = (d: MediaBundleData, index: number): string =>
  `chunk-transcript/${d.courseKey}/${d.itemId}/${index}`;
const sameRef = (a: ArtifactRef, b: ArtifactRef): boolean =>
  a.tenantId === b.tenantId && a.artifactId === b.artifactId && a.revisionId === b.revisionId;

export class MediaTranscribeStore {
  constructor(private readonly deps: MediaTranscribeDeps) {}

  async transcribe(input: TranscribeChunksInput): Promise<TranscribeChunksOutput> {
    const stored = await this.deps.vault.readRevision(input.bundle) as Artifact<MediaBundleData> | null;
    if (!stored) throw new Error(`referenced bundle artifact not found: ${input.bundle.artifactId}/${input.bundle.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced bundle artifact belongs to another tenant");
    const detail = stored.data;
    if (!detail.audio)
      return { status: "refused",
        reason: `bundle has no extracted audio${detail.failure ? `: ${detail.failure}` : ""} — only a U37 bundle with stored chunks can be transcribed` };
    if (detail.audio.chunks.length === 0)
      return { status: "refused",
        reason: "bundle audio has no stored chunks — its duration was never measured, so there is nothing to dispatch" };
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
    const states: ChunkDispatchState[] = [];
    let accountedUSD = 0;
    let dispatched = false;
    let budgetReason: string | null = null;
    const chunks = [...detail.audio.chunks].sort((a, b) => a.index - b.index);
    for (const chunkRef of chunks) {
      if (budgetReason !== null) {
        states.push({ index: chunkRef.index, status: "pending", result: null, accountedUSD: null, reason: null });
        continue;
      }
      // Resume: a stored result matching this exact chunk revision is
      // reused — the chunk is not dispatched or billed again (F3-R5).
      const head = await this.deps.vault.readHeadEntry(input.tenantId, resultArtifactId(detail, chunkRef.index));
      if (head && head.artifact.inputRefs.some(ref => sameRef(ref, chunkRef.chunk))) {
        states.push({ index: chunkRef.index, status: "skipped",
          result: artifactRef(head.artifact), accountedUSD: null, reason: null });
        continue;
      }
      if (dispatched) await sleep(INTER_CHUNK_SPACING_MS);
      dispatched = true;
      const chunk: SpeechChunk = { tenantId: input.tenantId, recording: artifactRef(input.bundle),
        index: chunkRef.index, offsetSeconds: chunkRef.startSeconds,
        durationSeconds: chunkRef.endSeconds - chunkRef.startSeconds, audio: chunkRef.chunk };
      let result;
      try {
        result = await this.deps.speech.transcribe(chunk, input.profile);
      } catch (error) {
        if (error instanceof ModelFault && error.code === "speech_provider_required")
          return { status: "speech_provider_required", reason: error.message };
        if (error instanceof ModelFault && error.code === "budget_wait") {
          budgetReason = error.message;
          states.push({ index: chunkRef.index, status: "pending", result: null, accountedUSD: null, reason: null });
          continue;
        }
        states.push({ index: chunkRef.index, status: "failed", result: null, accountedUSD: null,
          reason: error instanceof Error ? error.message : String(error) });
        continue;
      }
      const data: ChunkTranscriptData = { chunk: chunkRef.chunk, index: chunkRef.index,
        offsetSeconds: chunkRef.startSeconds, durationSeconds: chunk.durationSeconds,
        text: result.text, words: result.words, profileId: input.profile.id,
        providerRequestId: result.providerRequestId, accountedUSD: result.accountedUSD };
      const ref = await this.publish(input, stored, chunkRef.chunk, data);
      accountedUSD += result.accountedUSD;
      states.push({ index: chunkRef.index, status: "completed",
        result: ref, accountedUSD: result.accountedUSD, reason: null });
    }
    const bundle = artifactRef(stored);
    if (budgetReason !== null)
      return { status: "waiting_budget", bundle, chunks: states, accountedUSD, reason: budgetReason };
    if (states.some(state => state.status === "failed"))
      return { status: "partial", bundle, chunks: states, accountedUSD };
    return { status: "completed", bundle, chunks: states, accountedUSD };
  }

  // Same publication rules as U35–U37: revisionId is the content hash, so
  // re-publishing an unchanged result is a no-op returning the committed
  // ref, and a changed outcome advances the head on the same chain.
  private async publish(input: TranscribeChunksInput, bundle: Artifact<MediaBundleData>,
    chunk: ArtifactRef, data: ChunkTranscriptData): Promise<ArtifactRef> {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId,
      artifactId: resultArtifactId(bundle.data, data.index), revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "ChunkTranscript",
      courseKey: bundle.data.courseKey, ...(bundle.weekKey ? { weekKey: bundle.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: "metered chunk STT dispatch (F3-R5)" }, state: "complete",
      producer: { pluginId: "media-transcribe", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [chunk, artifactRef(input.bundle)], evidenceRefs: [], data };
    try { await this.deps.vault.putArtifact(artifact); }
    catch { /* the revision is already stored (an earlier attempt stopped after the write); commitHead decides */ }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.deps.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error(`chunk transcript publish conflict: ${ref.artifactId}`);
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
// Exact shape only, like every registration: an unknown key is a refusal.
// The named ref must belong to the input's own tenant — a ref naming
// another tenant is a shape failure here, before any read.
const isOwnRef = (value: unknown, tenantId: unknown): value is ArtifactRef => {
  const ref = hasShape(value, new Set(["tenantId", "artifactId", "revisionId"]));
  return !!ref && text(ref.artifactId) && text(ref.revisionId) && ref.tenantId === tenantId;
};
const PROVIDERS = new Set(["openai", "anthropic", "openrouter"]);
const bool = (value: unknown): value is boolean => typeof value === "boolean";
// Shape only: whether the profile is usable and verified is the speech
// gate's call, not the validator's — an unverified profile must reach
// the gate so the refusal is `speech_provider_required`, not a shape error.
const isSpeechProfile = (value: unknown): value is SpeechProfile => {
  const profile = hasShape(value, new Set(["id", "provider", "model", "evaluated",
    "diarization", "wordTimestamps", "cleanedText", "pricingRevision"]));
  return !!profile && text(profile.id) && text(profile.model) && text(profile.pricingRevision)
    && typeof profile.provider === "string" && PROVIDERS.has(profile.provider)
    && bool(profile.evaluated) && bool(profile.diarization)
    && bool(profile.wordTimestamps) && bool(profile.cleanedText);
};
export function isTranscribeChunksInput(value: unknown): value is TranscribeChunksInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "bundle", "profile"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && isOwnRef(input.bundle, input.tenantId) && isSpeechProfile(input.profile);
}

const manifest: PluginManifest = {
  id: "media-transcribe", version: "0.1.0", contractVersion: "1",
  inputs: ["MediaBundle"], outputs: ["ChunkTranscript"],
  capabilities: ["read-source", "write-internal"],
  stages: { transcribe: { kind: "code" } },
};
export function transcribeChunksAction(store: MediaTranscribeStore): ActionRegistration<TranscribeChunksInput, TranscribeChunksOutput> {
  return { id: "media-transcribe.transcribe", manifest, capabilities: manifest.capabilities,
    validateInput: isTranscribeChunksInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.transcribe(input) };
}
