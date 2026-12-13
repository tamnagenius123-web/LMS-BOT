import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import { ModelFault, PaidCallActive } from "../../../packages/contracts/src/model.js";
import type { MediaBundleData } from "../../../packages/contracts/src/media.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  ChunkDispatchState, ChunkTranscriptData, MeteredSpeechPort, MeteredSpeechResult, SpeechChunk, SpeechProfile,
  TranscribeChunksInput, TranscribeChunksOutput,
} from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { failureDiagnostic } from "../../../packages/core/src/failure-diagnostic.js";
import { isGuardedSpeechPort } from "../../../packages/providers/src/speech-gate.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Metered chunk STT dispatch (F3, unit U38): the media chain's fourth
// unit. The bundle's stored AudioChunks (U37) are dispatched in order
// through the injected speech port. In production composition that port
// is the B02.6 guarded port over the shared paid counter: the gate
// verifies the requested profile against the server-held evaluated list
// before any audio moves, and the meter reserves each chunk's
// conservative bound (duration × upper rate), dispatches, and settles
// the actual charge (F3-R15). This unit adds no second meter and no
// provider adapter. The evaluated live profile is `microsoft/mai-transcribe-2`
// via OpenRouter (packages/providers/src/openrouter-speech.ts;
// ORIGINALS_FIELDS §8; chunk reserve bound $0.01837); a profile that is not
// on the evaluated list is refused by the gate with
// `speech_provider_required` and the pass reports exactly that,
// dispatching nothing.
//
// Resume is the measured rule (F3-R5): a chunk whose stored non-empty
// result matches its exact chunk revision is skipped — never
// re-dispatched, never re-billed. A chunk the provider refused stores no
// result, so a later pass retries exactly that chunk. At the daily cap
// the pass stops as `waiting_budget` with the undispatched chunks left
// `pending`; an unknown billing outcome surfaces the same way, because
// the counter keeps that chunk's full bound and freezes the day — no
// result is claimed for a chunk whose charge is unknown.
//
// Billing correctness: a result that was paid for is stored before
// anything else is decided about it. An overrun (known charge above the
// bound) stores the result and then stops the pass; an empty transcript
// FAILS the chunk (ORIGINALS_FIELDS §4) but its paid attempt is stored
// with empty text, so the charge stays tracked and later passes retry it
// at most MAX_EMPTY_ATTEMPTS times in total. Consecutive failures back
// off and then stop the pass (DESIGN §7.3) with the rest `pending`.

export const INTER_CHUNK_SPACING_MS = 3000; // ORIGINALS_FIELDS §4 (measured pipeline)
// DESIGN §7.3 bounded backoff: the wait before the dispatch that follows the n-th consecutive failure.
// One more failure than there are waits stops the pass, so an outage costs at most that many bounds.
export const FAILURE_BACKOFF_MS: readonly number[] = [30_000];
// Paid dispatches allowed for one chunk that keeps returning an empty transcript (first try + one retry).
export const MAX_EMPTY_ATTEMPTS = 2;

export interface MediaTranscribeDeps {
  vault: VaultStore;
  // Only guardedSpeechPort(inner, sharedCounter, verified) produces this type: an unmetered port
  // does not typecheck here, and a cast is refused when the store is constructed.
  speech: MeteredSpeechPort;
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
  constructor(private readonly deps: MediaTranscribeDeps) {
    if (!isGuardedSpeechPort(deps.speech))
      throw new Error("media-transcribe requires the guarded, metered speech port (guardedSpeechPort)");
  }

  async transcribe(input: TranscribeChunksInput): Promise<TranscribeChunksOutput> {
    const stored = await this.deps.vault.readRevision(input.bundle) as Artifact<MediaBundleData> | null;
    if (!stored) throw new Error("referenced bundle artifact not found");
    if (stored.tenantId !== input.tenantId) throw new Error("referenced bundle artifact belongs to another tenant");
    // U135: as stitch does, a pass runs only over the current bundle; a replaced video is never transcribed (or paid for).
    if (await this.deps.vault.headRevision(input.tenantId, input.bundle.artifactId) !== input.bundle.revisionId)
      return { status: "refused", reason: "bundle is no longer current — the lecture was replaced; nothing is transcribed for this revision" };
    const detail = stored.data;
    if (!detail.audio)
      return { status: "refused",
        reason: "invalid_input: bundle has no extracted audio; store extracted chunks before transcription." };
    if (detail.audio.chunks.length === 0)
      return { status: "refused",
        reason: "invalid_input: bundle audio has no stored chunks; measure and store chunks before transcription." };
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
    const states: ChunkDispatchState[] = [];
    const push = (index: number, status: ChunkDispatchState["status"], result: ArtifactRef | null,
      accountedUSD: number | null, reason: string | null) => { states.push({ index, status, result, accountedUSD, reason }); };
    let accountedUSD = 0;
    let dispatched = false;
    let failures = 0; // consecutive failed dispatches in this pass
    let stop: { status: "waiting_budget" | "waiting_paid_call" | "reauth_required" | "partial"; reason: string } | null = null;
    const terminal = new Set<number>(); // U60: chunks whose empty-transcript attempts are used up
    const chunks = [...detail.audio.chunks].sort((a, b) => a.index - b.index);
    for (const chunkRef of chunks) {
      if (stop !== null) {
        push(chunkRef.index, "pending", null, null, `not dispatched: ${stop.reason}`);
        continue;
      }
      // Resume: a stored non-empty result matching this exact chunk
      // revision is reused — not dispatched or billed again (F3-R5). A
      // stored empty attempt is retried until its attempts are used up.
      const head = await this.deps.vault.readHeadEntry(input.tenantId, resultArtifactId(detail, chunkRef.index));
      const prior = head && head.artifact.inputRefs.some(ref => sameRef(ref, chunkRef.chunk))
        ? { ref: artifactRef(head.artifact), data: head.artifact.data as ChunkTranscriptData } : null;
      const priorAttempts = prior ? prior.data.attempts ?? 1 : 0;
      if (prior && prior.data.text.trim() !== "") {
        push(chunkRef.index, "skipped", prior.ref, null, null);
        continue;
      }
      if (prior && priorAttempts >= MAX_EMPTY_ATTEMPTS) {
        terminal.add(chunkRef.index);
        push(chunkRef.index, "failed", prior.ref, null,
          "invalid_output: empty transcript retry limit reached; not dispatched again.");
        continue;
      }
      if (dispatched) await sleep(failures > 0 ? FAILURE_BACKOFF_MS[failures - 1]! : INTER_CHUNK_SPACING_MS);
      dispatched = true;
      const chunk: SpeechChunk = { tenantId: input.tenantId, recording: artifactRef(input.bundle),
        index: chunkRef.index, offsetSeconds: chunkRef.startSeconds,
        durationSeconds: chunkRef.endSeconds - chunkRef.startSeconds, audio: chunkRef.chunk };
      let result: MeteredSpeechResult;
      try {
        result = await this.deps.speech.transcribe(chunk, input.profile, priorAttempts + 1);
      } catch (error) {
        const reason = failureDiagnostic(error);
        if (error instanceof ModelFault && error.code === "speech_provider_required")
          return { status: "speech_provider_required", reason };
        if (error instanceof ModelFault && error.code === "budget_wait") {
          stop = error instanceof PaidCallActive
            ? { status: "waiting_paid_call", reason }
            : { status: "waiting_budget", reason };
          push(chunkRef.index, "pending", null, null, `not dispatched: ${stop.reason}`);
          continue;
        }
        push(chunkRef.index, "failed", null, null, reason);
        failures += 1;
        // Invalid credentials are not an availability failure (DESIGN §7.3): stop at once, as its own outcome (U62).
        if (error instanceof ModelFault && error.code === "reauth_required")
          stop = { status: "reauth_required", reason };
        else if (failures > FAILURE_BACKOFF_MS.length)
          stop = { status: "partial", reason: "provider_failed: consecutive chunk failures; follow the existing retry policy." };
        continue;
      }
      // The result was paid for: store it first, whatever is decided next.
      const empty = result.text.trim() === "";
      const attempts = priorAttempts + 1;
      const data: ChunkTranscriptData = { chunk: chunkRef.chunk, index: chunkRef.index,
        offsetSeconds: chunkRef.startSeconds, durationSeconds: chunk.durationSeconds,
        text: empty ? "" : result.text, words: empty ? [] : result.words, profileId: input.profile.id,
        providerRequestId: result.providerRequestId,
        accountedUSD: (prior?.data.accountedUSD ?? 0) + result.accountedUSD,
        ...(attempts > 1 ? { attempts } : {}) };
      const ref = await this.publish(input, stored, chunkRef.chunk, data, empty ? "failed" : "complete");
      accountedUSD += result.accountedUSD;
      if (empty) {
        if (attempts >= MAX_EMPTY_ATTEMPTS) terminal.add(chunkRef.index);
        push(chunkRef.index, "failed", ref, result.accountedUSD,
          "invalid_output: provider returned an empty transcript; charge accounted.");
        failures += 1;
        if (failures > FAILURE_BACKOFF_MS.length)
          stop = { status: "partial", reason: "invalid_output: consecutive empty transcript failures; the retry limit applies." };
      } else {
        push(chunkRef.index, "completed", ref, result.accountedUSD, null);
        failures = 0;
      }
      if (result.budgetStop !== null) stop = { status: "waiting_budget",
        reason: "budget_wait: paid result retained; review the recorded overrun before further paid calls." };
    }
    const bundle = artifactRef(stored);
    if (stop !== null && stop.status !== "partial")
      return { status: stop.status, bundle, chunks: states, accountedUSD, reason: stop.reason };
    if (stop !== null || states.some(state => state.status === "failed")) {
      const exhausted = stop === null && states.every(state => state.status === "completed" || state.status === "skipped"
        || terminal.has(state.index));
      return { status: "partial", bundle, chunks: states, accountedUSD, ...(exhausted ? { exhausted: true as const } : {}) };
    }
    return { status: "completed", bundle, chunks: states, accountedUSD };
  }

  // Same publication rules as U35–U37: revisionId is the content hash, so
  // re-publishing an unchanged result is a no-op returning the committed
  // ref, and a changed outcome advances the head on the same chain.
  private async publish(input: TranscribeChunksInput, bundle: Artifact<MediaBundleData>,
    chunk: ArtifactRef, data: ChunkTranscriptData, state: "complete" | "failed"): Promise<ArtifactRef> {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId,
      artifactId: resultArtifactId(bundle.data, data.index), revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "ChunkTranscript",
      courseKey: bundle.data.courseKey, ...(bundle.weekKey ? { weekKey: bundle.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: "metered chunk STT dispatch (F3-R5)" }, state,
      producer: { pluginId: "media-transcribe", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [chunk, artifactRef(input.bundle)], evidenceRefs: [], data };
    await this.deps.vault.putArtifact(artifact);
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.deps.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error("chunk transcript publish conflict");
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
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
    && sameTenantRef(input.bundle, input.tenantId) && isSpeechProfile(input.profile);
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
