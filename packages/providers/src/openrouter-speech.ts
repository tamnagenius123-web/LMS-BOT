import { ModelFault } from "../../contracts/src/model.js";
import type { KeyVaultPort } from "../../contracts/src/model.js";
import type { AudioChunkData } from "../../contracts/src/media.js";
import { SpeechNotCharged } from "../../contracts/src/speech.js";
import type { SpeechChunk, SpeechPort, SpeechProfile, SpeechResult, VerifiedSpeechProfile } from "../../contracts/src/speech.js";
import type { ObjectStorePort } from "../../vault/src/object-store.js";
import type { VaultStore } from "../../vault/src/vault-store.js";

// U38 live form: the OpenRouter STT provider adapter behind the B02.6 speech
// gate. The model and price are the owner's decision of 2026-11-29 (see
// decisions.tsv and ORIGINALS_FIELDS §8): microsoft/mai-transcribe-2 via
// POST /api/v1/audio/transcriptions — the same route and request shape as the
// owner's proven transcription client (stt.py), which has transcribed the
// owner's Korean lectures for a semester. The price is data with its revision
// date, not a constant buried in code: $1.67 per 1,000 minutes is a launch
// price through 2026-12-31 (Artificial Analysis listing, read 2026-11-29);
// re-verify before any scale-up and record a new revision when it changes.
export const OPENROUTER_TRANSCRIPTIONS_URL = "https://openrouter.ai/api/v1/audio/transcriptions";
export const MAI_TRANSCRIBE_MODEL = "microsoft/mai-transcribe-2";
export const MAI_TRANSCRIBE_PRICING = {
  verifiedAt: "2026-11-29", usdPer1000Minutes: 1.67, launchThrough: "2026-12-31",
} as const;
// The gate's conservative bound rate, per second of audio. The list price is
// $1.67 / 1,000 min / 60 s, but the endpoint's own billing (measured on the
// live route, 2026-11-29) rounds each chunk up to whole seconds at the
// $0.10/h rate, so a flat list-rate bound would be "disproved" by rounding
// alone on fractional chunks and freeze the day. The bound rate therefore
// carries 10% headroom over the list rate, which covers the whole-second
// rounding for any chunk of ~10 s or longer; settlement still replaces the
// bound with the actual per-chunk `usage.cost` the endpoint returns (the
// originals' accounting), so the headroom costs nothing when prices hold.
const LIST_USD_PER_SECOND = MAI_TRANSCRIBE_PRICING.usdPer1000Minutes / 1000 / 60;
export const MAI_TRANSCRIBE_UPPER_USD_PER_SECOND = LIST_USD_PER_SECOND * 1.1;

// The evaluated speech profile (ORIGINALS_FIELDS §4/§8): diarization on,
// word timestamps on, cleaned text, language hint optional (default auto).
export const MAI_TRANSCRIBE_PROFILE: SpeechProfile = {
  id: "openrouter-mai-transcribe-2", provider: "openrouter", model: MAI_TRANSCRIBE_MODEL,
  evaluated: true, diarization: true, wordTimestamps: true, cleanedText: true,
  pricingRevision: MAI_TRANSCRIBE_PRICING.verifiedAt,
};
export const MAI_TRANSCRIBE_VERIFIED: VerifiedSpeechProfile =
  { profile: MAI_TRANSCRIBE_PROFILE, upperUSDPerSecond: MAI_TRANSCRIBE_UPPER_USD_PER_SECOND };
// The server-held evaluated list composition passes to guardedSpeechPort.
// Until this unit it was empty, so the gate refused every dispatch.
export const VERIFIED_SPEECH_PROFILES: readonly VerifiedSpeechProfile[] = [MAI_TRANSCRIBE_VERIFIED];

// The audio surface the adapter reads through: a chunk's bytes and container
// format, resolved from the chunk artifact — never from a request payload.
export interface SpeechAudioPort {
  readChunkAudio(chunk: SpeechChunk): Promise<{ bytes: Uint8Array; format: string }>;
}

// Production SpeechAudioPort over the vault: the AudioChunk artifact names
// the object key its bytes live under (AudioChunkData), and the object store
// serves them. The extraction format is F3-R4's mp3 settings, so chunks are
// mp3 unless composition says otherwise.
export class VaultSpeechAudio implements SpeechAudioPort {
  constructor(private readonly vault: VaultStore, private readonly objects: ObjectStorePort,
    private readonly format = "mp3") {}
  async readChunkAudio(chunk: SpeechChunk): Promise<{ bytes: Uint8Array; format: string }> {
    const stored = await this.vault.readRevision(chunk.audio);
    if (!stored) throw new Error(`audio chunk artifact not found: ${chunk.audio.artifactId}/${chunk.audio.revisionId}`);
    if (stored.tenantId !== chunk.tenantId) throw new Error("audio chunk artifact belongs to another tenant");
    const data = stored.data as AudioChunkData;
    if (typeof data?.objectKey !== "string" || !data.objectKey)
      throw new Error(`audio chunk artifact carries no object key: ${chunk.audio.artifactId}`);
    const object = await this.objects.get(data.objectKey);
    if (!object) throw new Error(`audio chunk bytes not found: ${data.objectKey}`);
    if (object.body.byteLength !== data.byteSize)
      throw new Error(`audio chunk byte size mismatch: ${data.objectKey}`);
    return { bytes: object.body, format: this.format };
  }
}

const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ModelFault("invalid_output", "expected object");
  return v as Record<string, unknown>;
};
const base64 = (bytes: Uint8Array): string => {
  let binary = "";
  const STEP = 0x8000;
  for (let i = 0; i < bytes.length; i += STEP)
    binary += String.fromCharCode(...bytes.subarray(i, i + STEP));
  return btoa(binary);
};
// DESIGN §7.3: only a rate limit is retried, a bounded number of times.
const BACKOFF_MS: readonly number[] = [250, 1000];
// The same list terra.ts uses: the provider rejected the request before doing billable work. Anything
// else that is not a success (5xx, timeouts, transport errors) has an unknown billing outcome.
const NOT_CHARGED: readonly number[] = [400, 401, 403, 404, 422, 429];

// 600 s of the extraction format (mono 64 kbps MP3, ORIGINALS_FIELDS §4) is
// 4.8 MB; anything above this is not a chunk the bound was reserved for.
export const MAX_CHUNK_AUDIO_BYTES = 8 * 1024 * 1024;

export interface OpenRouterSpeechOptions {
  // ISO-639-1 language hint (e.g. "ko", "en"); omitted = auto-detect, the
  // profile default. A hint is composition configuration, not profile data.
  language?: string;
  // Clock for the price-validity window; composition leaves it unset.
  now?: () => Date;
}

// SpeechPort for exactly one model. The gate has already matched the caller's
// profile against the server-held verified list before this runs; the adapter
// still refuses a profile naming another provider or model rather than
// silently transcribing with a different one (no automatic fallback).
export class OpenRouterSpeechAdapter implements SpeechPort {
  constructor(private readonly tenantId: string, private readonly keyRef: string,
    private readonly vault: KeyVaultPort, private readonly audio: SpeechAudioPort,
    private readonly http: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
    private readonly options: OpenRouterSpeechOptions = {}) {}
  async transcribe(chunk: SpeechChunk, profile: SpeechProfile): Promise<SpeechResult> {
    if (chunk.tenantId !== this.tenantId || profile.provider !== "openrouter" || profile.model !== MAI_TRANSCRIBE_MODEL)
      throw new SpeechNotCharged("invalid_input", "adapter serves only the verified OpenRouter MAI-Transcribe-2 profile for its tenant");
    // DESIGN §7.4: a price that is no longer verified is unavailable, so the
    // run waits instead of spending on it. The recorded rate is a launch
    // price; past its last day (KST, ahead of the provider's clock) a new
    // dated revision must be recorded before anything is sent.
    const today = (this.options.now?.() ?? new Date()).toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
    if (today > MAI_TRANSCRIBE_PRICING.launchThrough)
      throw new SpeechNotCharged("budget_wait", `speech price verified only through ${MAI_TRANSCRIBE_PRICING.launchThrough}; re-verify and record a new pricing revision`);
    // The endpoint bills whole seconds, the gate reserves duration × bound
    // rate. A short fractional chunk (a recording's tail) can round above
    // its reservation; sending it would pay, lose the transcript and freeze
    // the day, so it is refused before any audio moves.
    if (Math.ceil(chunk.durationSeconds) * LIST_USD_PER_SECOND > chunk.durationSeconds * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND)
      throw new SpeechNotCharged("invalid_input", "chunk too short for its reserved bound to cover whole-second billing");
    // Nothing has been sent yet, so a failure here is a definite non-charge. The key vault's own error
    // text is not repeated (it is not this module's to log).
    let key: string;
    try { key = await this.vault.resolve(this.tenantId, this.keyRef, "openrouter"); }
    catch { throw new SpeechNotCharged("reauth_required", "provider key unavailable; nothing was sent"); }
    let bytes: Uint8Array, format: string;
    try { ({ bytes, format } = await this.audio.readChunkAudio(chunk)); }
    catch (fault) {
      throw new SpeechNotCharged("invalid_input",
        `chunk audio unavailable; nothing was sent: ${fault instanceof Error ? fault.message : String(fault)}`);
    }
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_CHUNK_AUDIO_BYTES)
      throw new SpeechNotCharged("invalid_input", `chunk audio is empty or above ${MAX_CHUNK_AUDIO_BYTES} bytes; nothing was sent`);
    // The proven client's request shape (stt.py): base64 audio in
    // input_audio, word-level timestamps, and the diarization + clean-style
    // options inside the provider options envelope.
    const payload = {
      model: MAI_TRANSCRIBE_MODEL,
      input_audio: { data: base64(bytes), format },
      response_format: "verbose_json",
      timestamp_granularities: ["word"],
      ...(this.options.language ? { language: this.options.language } : {}),
      provider: { options: { azure: {
        diarization: { enabled: true },
        enhancedMode: { modelOptions: { transcribeStyle: "clean" } },
      } } },
    };
    let response: Response;
    for (let attempt = 0; ; attempt += 1) {
      try {
        response = await this.http(OPENROUTER_TRANSCRIPTIONS_URL, { method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload), signal: AbortSignal.timeout(300_000) });
      } catch { throw new ModelFault("provider_failed", "transport outcome unknown; no automatic retry"); }
      const wait = response.status === 429 ? BACKOFF_MS[attempt] : undefined;
      if (wait === undefined) break;
      await this.sleep(wait);
    }
    if (!response.ok) throw new (NOT_CHARGED.includes(response.status) ? SpeechNotCharged : ModelFault)(
      response.status === 401 ? "reauth_required" : "provider_failed", `OpenRouter HTTP ${response.status}`);
    // The transcription body carries no request id; OpenRouter returns it in
    // the X-Generation-Id response header (measured on the live route).
    const headerId = response.headers.get("x-generation-id");
    let parsed: unknown;
    try { parsed = await response.json(); }
    catch { throw new ModelFault("invalid_output", "invalid provider JSON"); }
    const result = object(parsed);
    const providerRequestId = headerId ?? (typeof result.id === "string" ? result.id : null);
    if (!providerRequestId)
      throw new ModelFault("invalid_output", "missing provider request id");
    // Settlement is the endpoint's own per-chunk charge (usage.cost), the
    // originals' accounting method. When the response carries no usable cost
    // the charge is unknown: NaN makes the shared counter keep the full bound
    // and freeze the day (DESIGN §7.4) instead of inventing a number. A zero
    // is not a usable cost either: this route is paid per second, so a
    // zero would release the whole reservation on an unaccounted charge.
    const usage = result.usage && typeof result.usage === "object" && !Array.isArray(result.usage)
      ? result.usage as Record<string, unknown> : {};
    const accountedUSD = typeof usage.cost === "number" && Number.isFinite(usage.cost) && usage.cost > 0
      ? usage.cost : Number.NaN;
    if (typeof result.text !== "string")
      throw new ModelFault("invalid_output", "missing transcript text");
    // An empty transcript is a billed response, not an unknown outcome: it is returned with its charge
    // so the meter settles the actual amount and the dispatch layer fails the chunk (ORIGINALS_FIELDS §4)
    // and bounds its retries. Throwing here would keep the bound and let every later pass pay again.
    if (!result.text.trim()) return { chunk, text: "", words: [], accountedUSD, providerRequestId };
    if (!Array.isArray(result.words) || result.words.length === 0)
      throw new ModelFault("invalid_output", "word timestamps requested but no words returned");
    const words = result.words.map(entry => {
      const word = object(entry);
      const text = typeof word.word === "string" ? word.word : word.text;
      if (typeof text !== "string" || typeof word.start !== "number" || !Number.isFinite(word.start)
        || typeof word.end !== "number" || !Number.isFinite(word.end))
        throw new ModelFault("invalid_output", "malformed word timestamp entry");
      // Stored offsets are chunk-relative seconds (U39 adds the chunk
      // offset). Another unit or base lands outside the chunk; 1 s of slack
      // covers encoder padding at the cut.
      if (word.start < 0 || word.end < word.start || word.end > chunk.durationSeconds + 1)
        throw new ModelFault("invalid_output", "word timestamp outside the chunk");
      // The endpoint labels speakers numerically; the contract carries the
      // label as a string.
      const speaker = typeof word.speaker === "string" ? word.speaker
        : typeof word.speaker === "number" ? String(word.speaker) : undefined;
      return { text, start: word.start, end: word.end,
        ...(speaker !== undefined ? { speaker } : {}) };
    });
    return { chunk, text: result.text, words, accountedUSD, providerRequestId };
  }
}
