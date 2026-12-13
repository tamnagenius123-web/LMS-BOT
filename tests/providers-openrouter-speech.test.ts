import test from "node:test";
import assert from "node:assert/strict";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { KeyVaultPort } from "../packages/contracts/src/model.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import type { ChunkTranscriptData, SpeechChunk } from "../packages/contracts/src/speech.js";
import { SpeechNotCharged, usableSpeechProfile } from "../packages/contracts/src/speech.js";
import { hashValue } from "../packages/core/src/collection.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";
import {
  MAI_TRANSCRIBE_MODEL, MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND,
  MAX_CHUNK_AUDIO_BYTES, OPENROUTER_TRANSCRIPTIONS_URL, OpenRouterSpeechAdapter, VERIFIED_SPEECH_PROFILES, VaultSpeechAudio,
} from "../packages/providers/src/openrouter-speech.js";
import type { SpeechAudioPort } from "../packages/providers/src/openrouter-speech.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { MediaTranscribeStore } from "../workers/media/src/transcribe.js";
import { expectStatus } from "./expect.js";

// Fixture HTTP only — no real paid calls in the suite. The one real route is
// exercised by the opt-in rehearsal (tests/live-openrouter-speech-check.ts).
const NOW = "2026-11-29T00:00:00Z";
const COURSE = "2099-1/SYN-101/01";
const CHUNK: SpeechChunk = {
  tenantId: "tenant-a",
  recording: { tenantId: "tenant-a", artifactId: "media-bundle/x", revisionId: "rev-1" },
  index: 0, offsetSeconds: 0, durationSeconds: 600,
  audio: { tenantId: "tenant-a", artifactId: "audio-chunk/x/0", revisionId: "rev-1" },
};
const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9;

const keyVault: KeyVaultPort = { async resolve() { return "fixture-key"; } };
const fixtureAudio: SpeechAudioPort = {
  async readChunkAudio() { return { bytes: new Uint8Array([1, 2, 3, 4]), format: "mp3" }; },
};
interface Captured { url: string; init: RequestInit }
function fixtureHttp(script: (call: number) => Response) {
  const calls: Captured[] = [];
  const http = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return script(calls.length - 1);
  }) as typeof fetch;
  return { http, calls };
}
// The measured response shape (live route, 2026-11-29): no id in the body —
// the request id arrives in the X-Generation-Id header — and speakers are
// numeric labels.
const okBody = (cost: number) => ({
  text: "fixture transcript text",
  words: [
    { word: "fixture", start: 0, end: 0.5, speaker: 0 },
    { word: "transcript", start: 0.5, end: 1.25, speaker: 0 },
  ],
  usage: { cost },
});
const jsonResponse = (body: unknown, status = 200, generationId = "gen-fixture-1") =>
  new Response(JSON.stringify(body), { status,
    headers: { "content-type": "application/json", "x-generation-id": generationId } });
// The recorded price is a launch price through 2026-12-31, so the adapter's
// clock is pinned inside that window unless a test moves it.
const makeAdapter = (http: typeof fetch, options?: { language?: string; now?: () => Date }, sleeps?: number[],
  audio: SpeechAudioPort = fixtureAudio) =>
  new OpenRouterSpeechAdapter("tenant-a", "owner-openrouter", keyVault, audio, http,
    async ms => { sleeps?.push(ms); }, { now: () => new Date(NOW), ...options });
const isFault = (code: ModelFault["code"]) => (e: unknown) => e instanceof ModelFault && e.code === code;
function counter() {
  const { sql } = nodeSqlitePort();
  const meter = new SqlitePaidCounter(sql, "tenant-a", () => "2026-11-29");
  const row = () => sql.rows("SELECT * FROM paid_counter WHERE tenant=?", "tenant-a")[0];
  return { meter, row };
}

test("the verified profile is usable and its bound rate is the recorded list price per second", () => {
  assert.equal(usableSpeechProfile(MAI_TRANSCRIBE_PROFILE), true);
  assert.equal(MAI_TRANSCRIBE_PROFILE.model, MAI_TRANSCRIBE_MODEL);
  assert.equal(MAI_TRANSCRIBE_PROFILE.provider, "openrouter");
  assert.equal(MAI_TRANSCRIBE_PROFILE.pricingRevision, MAI_TRANSCRIBE_PRICING.verifiedAt);
  // Explain-the-number: $1.67 per 1,000 minutes = $0.00167 per minute; the
  // bound rate adds the documented 10% headroom for the endpoint's
  // whole-second billing, so a full 600 s chunk (10 minutes) reserves
  // 10 × 0.00167 × 1.1 = $0.01837.
  assert.ok(approx(MAI_TRANSCRIBE_UPPER_USD_PER_SECOND, 1.67 / 1000 / 60 * 1.1));
  assert.ok(approx(600 * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND, 0.01837));
  assert.deepEqual(VERIFIED_SPEECH_PROFILES.map(v => v.profile.id), [MAI_TRANSCRIBE_PROFILE.id]);
});

test("the adapter sends the proven request shape: diarization, word timestamps, clean style, no language by default", async () => {
  const { http, calls } = fixtureHttp(() => jsonResponse(okBody(0.0167)));
  const result = await makeAdapter(http).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, OPENROUTER_TRANSCRIPTIONS_URL);
  assert.equal(calls[0]!.init.method, "POST");
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer fixture-key");
  const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
  assert.equal(body.model, "microsoft/mai-transcribe-2");
  assert.deepEqual(body.timestamp_granularities, ["word"]);
  assert.equal(body.response_format, "verbose_json");
  assert.equal("language" in body, false);
  const audio = body.input_audio as { data: string; format: string };
  assert.equal(audio.format, "mp3");
  assert.deepEqual([...Buffer.from(audio.data, "base64")], [1, 2, 3, 4]);
  const azure = (body.provider as { options: { azure: Record<string, unknown> } }).options.azure;
  assert.deepEqual(azure.diarization, { enabled: true });
  const enhanced = azure.enhancedMode as { modelOptions: { transcribeStyle: string } };
  assert.equal(enhanced.modelOptions.transcribeStyle, "clean");
  // Response mapping: text, words (speaker kept), actual charge, request id.
  assert.equal(result.text, "fixture transcript text");
  assert.deepEqual(result.words, [
    { text: "fixture", start: 0, end: 0.5, speaker: "0" },
    { text: "transcript", start: 0.5, end: 1.25, speaker: "0" },
  ]);
  assert.equal(result.accountedUSD, 0.0167);
  assert.equal(result.providerRequestId, "gen-fixture-1");
});

test("a configured language hint is sent; another provider or model is refused without any request", async () => {
  const { http, calls } = fixtureHttp(() => jsonResponse(okBody(0.01)));
  const adapter = makeAdapter(http, { language: "ko" });
  await adapter.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
  const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
  assert.equal(body.language, "ko");
  await assert.rejects(adapter.transcribe(CHUNK, { ...MAI_TRANSCRIBE_PROFILE, model: "another-model" }),
    (e: unknown) => e instanceof ModelFault && e.code === "invalid_input");
  await assert.rejects(adapter.transcribe({ ...CHUNK, tenantId: "tenant-b" }, MAI_TRANSCRIBE_PROFILE),
    (e: unknown) => e instanceof ModelFault && e.code === "invalid_input");
  assert.equal(calls.length, 1);
});

test("gate + shared counter: a 600 s chunk reserves $0.01837 (10 min × $1.67/1000 min × 1.1 headroom) and settles the returned usage.cost", async () => {
  // The endpoint's measured billing for 600 s: 600 whole seconds at the
  // $0.10/h rate = $0.016667, below the reserved bound.
  const { http, calls } = fixtureHttp(() => jsonResponse(okBody(600 * 0.10 / 3600)));
  const { meter, row } = counter();
  const speech = guardedSpeechPort(makeAdapter(http), meter, VERIFIED_SPEECH_PROFILES);
  const result = await speech.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
  assert.equal(result.text, "fixture transcript text");
  assert.equal(calls.length, 1);
  const settled = row();
  assert.ok(settled);
  assert.ok(approx(Number(settled.used), 600 * 0.10 / 3600));
  assert.equal(Number(settled.frozen), 0);
});

test("unknown outcome: a response without usage.cost keeps the full bound and freezes the day", async () => {
  const noCost = { text: "text without a charge", words: [{ word: "text", start: 0, end: 0.4 }] };
  const { http } = fixtureHttp(() => jsonResponse(noCost));
  const { meter, row } = counter();
  const speech = guardedSpeechPort(makeAdapter(http), meter, VERIFIED_SPEECH_PROFILES);
  await assert.rejects(speech.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE),
    (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
  const settled = row();
  assert.ok(settled);
  // The full 600 s bound (10 × $0.00167 × 1.1 = $0.01837) stays debited, day frozen.
  assert.ok(approx(Number(settled.used), 600 * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND));
  assert.equal(Number(settled.frozen), 1);
});

test("failure semantics unchanged: 401 is reauth, 500 and transport are provider_failed, 429 retries bounded", async () => {
  const sleeps: number[] = [];
  const fail401 = fixtureHttp(() => jsonResponse({ error: "no" }, 401));
  await assert.rejects(makeAdapter(fail401.http).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE),
    (e: unknown) => e instanceof ModelFault && e.code === "reauth_required");
  const fail500 = fixtureHttp(() => jsonResponse({ error: "boom" }, 500));
  await assert.rejects(makeAdapter(fail500.http).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE),
    (e: unknown) => e instanceof ModelFault && e.code === "provider_failed");
  const transport = (async () => { throw new Error("socket reset"); }) as typeof fetch;
  await assert.rejects(makeAdapter(transport).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE),
    (e: unknown) => e instanceof ModelFault && e.code === "provider_failed");
  const flaky = fixtureHttp(call => call === 0 ? jsonResponse({ error: "slow" }, 429) : jsonResponse(okBody(0.0167)));
  const result = await makeAdapter(flaky.http, undefined, sleeps).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
  assert.equal(result.providerRequestId, "gen-fixture-1");
  assert.equal(flaky.calls.length, 2);
  assert.deepEqual(sleeps, [250]);
  // An empty transcript is a billed response: it comes back with its charge so the dispatch layer can
  // fail the chunk with the cost accounted (ORIGINALS_FIELDS §4) instead of the bound staying debited.
  const empty = fixtureHttp(() => jsonResponse({ text: "  ", words: [], usage: { cost: 0.0125 } }));
  const blank = await makeAdapter(empty.http).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
  assert.equal(blank.text, "");
  assert.equal(blank.accountedUSD, 0.0125);
  const noWords = fixtureHttp(() => jsonResponse({ text: "text", usage: { cost: 0 } }));
  await assert.rejects(makeAdapter(noWords.http).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE),
    (e: unknown) => e instanceof ModelFault && e.code === "invalid_output");
});

test("VaultSpeechAudio resolves chunk bytes from the chunk artifact's object key", async () => {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const bytes = new Uint8Array([9, 8, 7]);
  await objects.put("audio-chunk/tenant-a/item-1/0", bytes);
  const data = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001", index: 0,
    startSeconds: 0, endSeconds: 30, objectKey: "audio-chunk/tenant-a/item-1/0", sha256: "fixture", byteSize: 3 };
  const contentHash = await hashValue(data);
  const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: "audio-chunk/item-1/0", revisionId: contentHash };
  await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "AudioChunk", courseKey: COURSE,
    observedAt: NOW, contentHash, provenance: { state: "derived", method: "fixed-command audio extraction (F3-R4)" },
    state: "complete", producer: { pluginId: "media-audio", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data });
  await vault.commitHead(ref, null);
  const audio = new VaultSpeechAudio(vault, objects);
  const read = await audio.readChunkAudio({ ...CHUNK, audio: ref });
  assert.deepEqual([...read.bytes], [9, 8, 7]);
  assert.equal(read.format, "mp3");
  await assert.rejects(audio.readChunkAudio({ ...CHUNK, audio: { ...ref, tenantId: "tenant-b" } }),
    /another tenant|not found/);
});

test("dispatch through MediaTranscribeStore with the adapter wired completes, preserves words, and resumes without re-billing", async () => {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  // Two chunks: [0,30) and [30,61.5). Fixture charges follow the endpoint's
  // measured billing — whole seconds at $0.10/h: 30 s → $0.000833 and the
  // 31.5 s tail billed as 32 s → $0.000889, both below their bounds.
  const costs = [30 * 0.10 / 3600, 32 * 0.10 / 3600];
  const chunkRefs: { index: number; startSeconds: number; endSeconds: number; chunk: ArtifactRef; objectKey: string; sha256: string; byteSize: number }[] = [];
  for (const [index, span] of [[0, 30], [30, 61.5]].entries()) {
    const objectKey = `audio-chunk/tenant-a/item-1/${index}`;
    const bytes = new Uint8Array([index + 1, index + 2]);
    await objects.put(objectKey, bytes);
    const data = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001", index,
      startSeconds: span[0]!, endSeconds: span[1]!, objectKey, sha256: "fixture", byteSize: bytes.byteLength };
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a",
      artifactId: `audio-chunk/${COURSE}/item-1/${index}`, revisionId: contentHash };
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "AudioChunk", courseKey: COURSE,
      observedAt: NOW, contentHash, provenance: { state: "derived", method: "fixed-command audio extraction (F3-R4)" },
      state: "complete", producer: { pluginId: "media-audio", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data });
    await vault.commitHead(ref, null);
    chunkRefs.push({ index, startSeconds: span[0]!, endSeconds: span[1]!, chunk: ref,
      objectKey, sha256: "fixture", byteSize: bytes.byteLength });
  }
  const bundleData: MediaBundleData = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001",
    original: null, failure: null,
    audio: { objectKey: "audio/item-1.mp3", sha256: "fixture", byteSize: 4, durationSeconds: 61.5,
      formatName: "mp3", probe: "ok",
      settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" }, chunks: chunkRefs } };
  const bundleHash = await hashValue(bundleData);
  const bundleRef: ArtifactRef = { tenantId: "tenant-a",
    artifactId: `media-bundle/${COURSE}/item-1`, revisionId: bundleHash };
  await vault.putArtifact({ schemaVersion: "1", ...bundleRef, kind: "MediaBundle", courseKey: COURSE,
    observedAt: NOW, contentHash: bundleHash,
    provenance: { state: "derived", method: "media download complete (F3-R3)" }, state: "complete",
    producer: { pluginId: "media-download", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data: bundleData });
  await vault.commitHead(bundleRef, null);

  const { http, calls } = fixtureHttp(call => jsonResponse(okBody(costs[call]!), 200, `gen-chunk-${call}`));
  const { sql } = nodeSqlitePort();
  const meter = new SqlitePaidCounter(sql, "tenant-a", () => "2026-11-29");
  const adapter = new OpenRouterSpeechAdapter("tenant-a", "owner-openrouter", keyVault,
    new VaultSpeechAudio(vault, objects), http, async () => {}, { now: () => new Date(NOW) });
  const speech = guardedSpeechPort(adapter, meter, VERIFIED_SPEECH_PROFILES);
  const store = new MediaTranscribeStore({ vault, speech, now: () => NOW, release: "test", sleep: async () => {} });
  const input = { tenantId: "tenant-a", userId: "user-a", runId: "run-1", bundle: bundleRef, profile: MAI_TRANSCRIBE_PROFILE };

  const first = await store.transcribe(input);
  expectStatus(first, "completed");
  assert.deepEqual(first.chunks.map(c => c.status), ["completed", "completed"]);
  assert.ok(approx(first.accountedUSD, costs[0]! + costs[1]!));
  assert.equal(calls.length, 2);
  // Readback: the stored result keeps the word timestamps for U39's index.
  const stored = await vault.readRevision(first.chunks[0]!.result!);
  assert.ok(stored);
  const data = stored.data as ChunkTranscriptData;
  assert.deepEqual(data.words, [
    { text: "fixture", start: 0, end: 0.5, speaker: "0" },
    { text: "transcript", start: 0.5, end: 1.25, speaker: "0" },
  ]);
  assert.equal(data.profileId, MAI_TRANSCRIBE_PROFILE.id);
  assert.equal(data.providerRequestId, "gen-chunk-0");
  const rowAfterFirst = sql.rows("SELECT * FROM paid_counter WHERE tenant=?", "tenant-a")[0];
  assert.ok(approx(Number(rowAfterFirst?.used), costs[0]! + costs[1]!));

  // Resume: every chunk is skipped, nothing is dispatched or billed again.
  const second = await store.transcribe({ ...input, runId: "run-2" });
  expectStatus(second, "completed");
  assert.deepEqual(second.chunks.map(c => c.status), ["skipped", "skipped"]);
  assert.equal(second.accountedUSD, 0);
  assert.equal(calls.length, 2);
  const rowAfterSecond = sql.rows("SELECT * FROM paid_counter WHERE tenant=?", "tenant-a")[0];
  assert.ok(approx(Number(rowAfterSecond?.used), Number(rowAfterFirst?.used)));
});

// ---- Review findings on the merged unit (red first, then fixed) ----

test("a chunk whose whole-second billing would exceed its reserved bound is refused before any audio is sent", async () => {
  // The endpoint bills whole seconds: a 3.4 s tail is billed as 4 s =
  // $0.000111, above its bound 3.4 × rate × 1.1 = $0.000104. Sending it
  // would pay, lose the transcript, and freeze every paid call for the day.
  const { http, calls } = fixtureHttp(() => jsonResponse(okBody(4 * 0.10 / 3600)));
  const { meter, row } = counter();
  const speech = guardedSpeechPort(makeAdapter(http), meter, VERIFIED_SPEECH_PROFILES);
  await assert.rejects(speech.transcribe({ ...CHUNK, durationSeconds: 3.4 }, MAI_TRANSCRIBE_PROFILE), isFault("invalid_input"));
  assert.equal(calls.length, 0);
  assert.equal(Number(row()?.frozen), 0);
  // The measured rehearsal clip (3.98 s billed as 4 s) stays inside its bound.
  const short = await speech.transcribe({ ...CHUNK, durationSeconds: 3.98 }, MAI_TRANSCRIBE_PROFILE);
  assert.equal(short.text, "fixture transcript text");
  assert.equal(calls.length, 1);
  assert.equal(Number(row()?.frozen), 0);
});

test("after the recorded launch-price window the price is unverified: nothing is sent and the run waits", async () => {
  const { http, calls } = fixtureHttp(() => jsonResponse(okBody(0.0167)));
  // 2026-12-31 23:59 KST is still inside the window; 2027-01-01 00:00 KST is not.
  const lastDay = makeAdapter(http, { now: () => new Date("2026-12-31T14:59:00Z") });
  await lastDay.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
  assert.equal(calls.length, 1);
  const expired = makeAdapter(http, { now: () => new Date("2026-12-31T15:00:00Z") });
  await assert.rejects(expired.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), isFault("budget_wait"));
  assert.equal(calls.length, 1);
});

test("a reported charge of zero is an unknown charge: the full bound stays debited and the day freezes", async () => {
  const { http } = fixtureHttp(() => jsonResponse(okBody(0)));
  const { meter, row } = counter();
  const speech = guardedSpeechPort(makeAdapter(http), meter, VERIFIED_SPEECH_PROFILES);
  await assert.rejects(speech.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), isFault("budget_wait"));
  assert.ok(approx(Number(row()?.used), 600 * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND));
  assert.equal(Number(row()?.frozen), 1);
});

test("word timestamps must be chunk-relative seconds: empty, negative, reversed or out-of-chunk entries are invalid output", async () => {
  const bad: unknown[][] = [
    [],
    [{ word: "a", start: -0.1, end: 0.2 }],
    [{ word: "a", start: 2, end: 1 }],
    // Milliseconds, or offsets already shifted to the recording, land far outside the 600 s chunk.
    [{ word: "a", start: 1200, end: 1650 }],
  ];
  for (const words of bad) {
    const { http } = fixtureHttp(() => jsonResponse({ text: "a", words, usage: { cost: 0.01 } }));
    await assert.rejects(makeAdapter(http).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), isFault("invalid_output"),
      JSON.stringify(words));
  }
  const edge = fixtureHttp(() => jsonResponse({ text: "a", words: [{ word: "a", start: 599.5, end: 600.4 }], usage: { cost: 0.01 } }));
  assert.equal((await makeAdapter(edge.http).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE)).words.length, 1);
});

test("empty or oversized audio is refused before any request", async () => {
  const { http, calls } = fixtureHttp(() => jsonResponse(okBody(0.0167)));
  const withBytes = (bytes: Uint8Array): SpeechAudioPort => ({ async readChunkAudio() { return { bytes, format: "mp3" }; } });
  await assert.rejects(makeAdapter(http, undefined, undefined, withBytes(new Uint8Array(0)))
    .transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), isFault("invalid_input"));
  // 600 s at 64 kbps is 4.8 MB; the declared duration is what the bound was
  // reserved for, so a body far above it is not the chunk that was priced.
  await assert.rejects(makeAdapter(http, undefined, undefined, withBytes(new Uint8Array(MAX_CHUNK_AUDIO_BYTES + 1)))
    .transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), isFault("invalid_input"));
  assert.equal(calls.length, 0);
});

test("a transport failure after send keeps the reservation, and the key never reaches the fault", async () => {
  const transport = (async () => { throw new Error("socket reset while sending Bearer fixture-key"); }) as typeof fetch;
  const { meter, row } = counter();
  const speech = guardedSpeechPort(makeAdapter(transport), meter, VERIFIED_SPEECH_PROFILES);
  await assert.rejects(speech.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), (e: unknown) =>
    e instanceof ModelFault && e.code === "provider_failed" && !`${e.message} ${String(e.cause ?? "")}`.includes("fixture-key"));
  assert.ok(approx(Number(row()?.used), 600 * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND));
  assert.equal(Number(row()?.busy), 0);
  assert.equal(Number(row()?.frozen), 0);
});

test("definite non-charges (terra's status list, and failures before anything is sent) release the reservation; 500 keeps it", async () => {
  const notCharged = (e: unknown) => e instanceof SpeechNotCharged;
  for (const status of [400, 401, 403, 404, 422]) {
    const { http } = fixtureHttp(() => jsonResponse({ error: "no" }, status));
    const { meter, row } = counter();
    await assert.rejects(guardedSpeechPort(makeAdapter(http), meter, VERIFIED_SPEECH_PROFILES)
      .transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), notCharged);
    assert.equal(Number(row()!.used), 0, `HTTP ${status}`);
    assert.equal(Number(row()!.busy), 0);
  }
  // 429 is retried with the bounded backoff first, then released.
  const sleeps: number[] = [];
  const limited = fixtureHttp(() => jsonResponse({ error: "slow" }, 429));
  const first = counter();
  await assert.rejects(guardedSpeechPort(makeAdapter(limited.http, undefined, sleeps), first.meter, VERIFIED_SPEECH_PROFILES)
    .transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), notCharged);
  assert.equal(limited.calls.length, 3);
  assert.deepEqual(sleeps, [250, 1000]);
  assert.equal(Number(first.row()!.used), 0);
  // Missing chunk bytes: nothing is sent, nothing stays debited.
  const sent = fixtureHttp(() => jsonResponse(okBody(0.0167)));
  const second = counter();
  const noAudio = new OpenRouterSpeechAdapter("tenant-a", "owner-openrouter", keyVault,
    { readChunkAudio: async () => { throw new Error("audio chunk bytes not found: fixture"); } }, sent.http);
  await assert.rejects(guardedSpeechPort(noAudio, second.meter, VERIFIED_SPEECH_PROFILES)
    .transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), notCharged);
  assert.equal(sent.calls.length, 0);
  assert.equal(Number(second.row()!.used), 0);
  // Unknown outcome: the full bound stays debited (fail-closed).
  const boom = fixtureHttp(() => jsonResponse({ error: "boom" }, 500));
  const third = counter();
  await assert.rejects(guardedSpeechPort(makeAdapter(boom.http), third.meter, VERIFIED_SPEECH_PROFILES)
    .transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE), (e: unknown) => e instanceof ModelFault && !(e instanceof SpeechNotCharged));
  assert.ok(approx(Number(third.row()!.used), 600 * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND));
});

test("overrun: the paid result is returned with the freeze reason, and the overrun is recorded", async () => {
  const { http } = fixtureHttp(() => jsonResponse(okBody(0.05)));
  const { meter, row } = counter();
  const result = await guardedSpeechPort(makeAdapter(http), meter, VERIFIED_SPEECH_PROFILES)
    .transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
  assert.equal(result.text, "fixture transcript text");
  assert.match(result.budgetStop ?? "", /overrun recorded/);
  const settled = row()!;
  assert.ok(approx(Number(settled.used), 0.05));
  assert.ok(approx(Number(settled.overrun), 0.05 - 600 * MAI_TRANSCRIBE_UPPER_USD_PER_SECOND));
  assert.equal(Number(settled.frozen), 1);
});
test("a direct key reference that changes while audio loads cannot authorize the replacement credential", async () => {
  let value = "synthetic-first";
  const fake = fixtureHttp(() => jsonResponse(okBody(0.001)));
  const adapter = new OpenRouterSpeechAdapter("tenant-a", "fixture-ref", { resolve: async () => value },
    { readChunkAudio: async () => { value = "synthetic-next"; return { bytes: new Uint8Array([1]), format: "mp3" }; } },
    fake.http, async () => {}, { now: () => new Date("2026-11-29T00:00:00Z") });
  const { meter, row } = counter();
  await assert.rejects(guardedSpeechPort(adapter, meter, VERIFIED_SPEECH_PROFILES).transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE),
    (e: unknown) => e instanceof SpeechNotCharged && e.code === "reauth_required");
  assert.equal(fake.calls.length, 0);
  assert.equal(Number(row()!.used), 0);
});
