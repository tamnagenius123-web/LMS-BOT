import test from "node:test";
import assert from "node:assert/strict";
import { expectOk, expectStatus } from "./expect.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import type {
  AudioCommandPort, AudioProbePort, CompleteDownloadInput, ExtractAudioInput,
  MediaBundleData, PrepareDownloadInput, VideoResolution,
} from "../packages/contracts/src/media.js";
import { SpeechNotCharged } from "../packages/contracts/src/speech.js";
import type {
  ChunkTranscriptData, MeteredSpeechPort, SpeechPort, SpeechProfile, TranscribeChunksInput, VerifiedSpeechProfile,
} from "../packages/contracts/src/speech.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  completeDownloadAction, MediaDownloadStore, prepareDownloadAction,
} from "../workers/media/src/download.js";
import { extractAudioAction, MediaAudioStore } from "../workers/media/src/extract-audio.js";
import {
  INTER_CHUNK_SPACING_MS, isTranscribeChunksInput, MediaTranscribeStore, transcribeChunksAction,
} from "../workers/media/src/transcribe.js";

// Synthetic fixtures only — no real content IDs, tenant paths, course
// identifiers, network access, or paid calls. The speech profile, its
// rate, and every transcript are fixture labels (the evaluated live
// profile is recorded in ORIGINALS_FIELDS §8 and tested in
// tests/providers-openrouter-speech.test.ts), and the inner port is a
// local stub behind the real gate + the real shared paid counter.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";
const SOURCE_URL = "https://ssuin-object.commonscdn.com/ssu-contents/contents99/ssu9999999/SYNVID001/contents/media_files/mobile/ssmovie.mp4";
const PROFILE: SpeechProfile = {
  id: "synthetic-profile", provider: "openai", model: "synthetic-profile-model",
  evaluated: true, diarization: true, wordTimestamps: true, cleanedText: true,
  pricingRevision: "synthetic-2026-11-29",
};
const VERIFIED: readonly VerifiedSpeechProfile[] = [{ profile: PROFILE, upperUSDPerSecond: 0.01 }];

const resolution = (): VideoResolution => ({
  itemId: "item-1", courseKey: COURSE, status: "resolved",
  contentId: "SYNVID001", tenantPath: "contents99/ssu9999999", sourceUrl: SOURCE_URL,
  candidates: [{ contentId: "SYNVID001", tenantPath: "contents99/ssu9999999", url: SOURCE_URL,
    evidence: [{ kind: "commons-embed", matched: "https://commons.ssu.ac.kr/em/SYNVID001" }] }],
  evidence: [{ kind: "commons-embed", matched: "https://commons.ssu.ac.kr/em/SYNVID001" }],
  reason: null,
});

interface InnerOptions {
  fail?: ReadonlySet<number>; badAccounted?: ReadonlySet<number>;
  empty?: ReadonlySet<number>; overrun?: ReadonlySet<number>;
  notCharged?: ReadonlySet<number>; reauth?: ReadonlySet<number>;
}
function fixtureSpeech(options: InnerOptions = {}): { port: SpeechPort; calls: number[] } {
  const calls: number[] = [];
  const port: SpeechPort = {
    async transcribe(chunk) {
      calls.push(chunk.index);
      if (options.reauth?.has(chunk.index))
        throw new SpeechNotCharged("reauth_required", "fixture HTTP 401");
      if (options.notCharged?.has(chunk.index))
        throw new SpeechNotCharged("provider_failed", "fixture HTTP 429");
      if (options.fail?.has(chunk.index))
        throw new ModelFault("provider_failed", `fixture transport failure on chunk ${chunk.index}`);
      const empty = options.empty?.has(chunk.index) ?? false;
      return { chunk, text: empty ? "" : `fixture transcript ${chunk.index}`,
        words: empty ? [] : [{ text: "fixture", start: 0, end: 0.5 }],
        accountedUSD: options.badAccounted?.has(chunk.index) ? Number.NaN
          : chunk.durationSeconds * (options.overrun?.has(chunk.index) ? 0.02 : 0.005),
        providerRequestId: `fixture-req-${chunk.index}` };
    },
  };
  return { port, calls };
}

function setup(options: { capUSD?: number } = {}) {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const workdir = mkdtempSync(join(tmpdir(), "lms-u38-"));
  const downloads = new MediaDownloadStore({ vault, objects,
    download: { download: async (_url, dest) => { writeFileSync(dest, new TextEncoder().encode("synthetic original bytes")); } },
    probe: { probeFile: async () => ({ status: "ok", durationSeconds: 61.5, formatName: "mov,mp4" }) },
    workdir, now: () => NOW, release: "test" });
  const commands: AudioCommandPort = {
    extract: async (_i, out) => { writeFileSync(out, new Uint8Array([1, 2, 3])); return { status: "ok" }; },
    extractChunk: async (_i, out) => { writeFileSync(out, new Uint8Array([4, 5])); return { status: "ok" }; },
  };
  const audioProbe: AudioProbePort = { probeAudio: async () =>
    ({ status: "ok", durationSeconds: 61.5, channels: 1, sampleRateHz: 16000, formatName: "mp3" }) };
  const audio = new MediaAudioStore({ vault, objects, commands, probe: audioProbe,
    workdir, now: () => NOW, release: "test", chunkSeconds: 30 });
  const prepare = prepareDownloadAction(downloads);
  const complete = completeDownloadAction(downloads);
  const extract = extractAudioAction(audio);
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const runPrepare = (input: PrepareDownloadInput, requestId: string) =>
    dispatchAction(AUTH, { tenantId: input.tenantId, pluginId: "media-download", actionId: prepare.id,
      requestId, resourceRefs: [input.resolution], input }, prepare, audit, () => NOW);
  const runComplete = (input: CompleteDownloadInput, requestId: string) =>
    dispatchAction(AUTH, { tenantId: input.tenantId, pluginId: "media-download", actionId: complete.id,
      requestId, resourceRefs: [input.prepare], input }, complete, audit, () => NOW);
  const runExtract = (input: ExtractAudioInput, requestId: string) =>
    dispatchAction(AUTH, { tenantId: input.tenantId, pluginId: "media-audio", actionId: extract.id,
      requestId, resourceRefs: [input.bundle], input }, extract, audit, () => NOW);
  // Build a U37 bundle with three chunks: [0,30), [30,60), [60,61.5).
  const chunkedBundle = async (): Promise<ArtifactRef> => {
    const detail = resolution();
    const contentHash = await hashValue(detail);
    const resRef: ArtifactRef = { tenantId: "tenant-a",
      artifactId: `video-resolution/${detail.courseKey}/${detail.itemId}`, revisionId: contentHash };
    await vault.putArtifact({ schemaVersion: "1", ...resRef, kind: "VideoResolution",
      courseKey: detail.courseKey, observedAt: NOW, contentHash,
      provenance: { state: "derived", method: "commons video resolution (F3-R2)" }, state: "complete",
      producer: { pluginId: "media-resolve", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data: detail });
    await vault.commitHead(resRef, null);
    const prepared = await runPrepare(
      { tenantId: "tenant-a", userId: "user-a", runId: "run-1", resolution: resRef }, "req-p1");
    assert.equal(prepared.ok, true); if (!prepared.ok || prepared.value.status !== "prepared")
      throw new Error("fixture prepare did not complete");
    const completed = await runComplete(
      { tenantId: "tenant-a", userId: "user-a", runId: "run-1", prepare: prepared.value.prepare }, "req-c1");
    assert.equal(completed.ok, true); if (!completed.ok || completed.value.status !== "completed")
      throw new Error("fixture complete did not complete");
    const extracted = await runExtract(
      { tenantId: "tenant-a", userId: "user-a", runId: "run-1", bundle: completed.value.bundle }, "req-e1");
    assert.equal(extracted.ok, true); if (!extracted.ok || extracted.value.status !== "extracted")
      throw new Error("fixture extract did not complete");
    return extracted.value.bundle;
  };
  const { sql } = nodeSqlitePort();
  const clock = { day: "2026-11-29" };
  const counterRow = () => sql.rows("SELECT * FROM paid_counter WHERE tenant=?", "tenant-a")[0];
  // Compose the production shape: fixture inner port behind the real gate
  // and the real shared counter. A fresh composition over the same store
  // stands in for a later process (e.g. the next day).
  const makeRun = (inner: SpeechPort, verified: readonly VerifiedSpeechProfile[]) => {
    const counter = new SqlitePaidCounter(sql, "tenant-a", () => clock.day,
      { capUSD: options.capUSD ?? 5 });
    const speech = guardedSpeechPort(inner, counter, verified);
    const sleeps: number[] = [];
    const store = new MediaTranscribeStore({ vault, speech, now: () => NOW, release: "test",
      sleep: async ms => { sleeps.push(ms); } });
    const action = transcribeChunksAction(store);
    const run = (input: TranscribeChunksInput, requestId: string, auth: AuthContext = AUTH) =>
      dispatchAction(auth, { tenantId: input.tenantId, pluginId: "media-transcribe", actionId: action.id,
        requestId, resourceRefs: [input.bundle], input }, action, audit, () => NOW);
    return { run, sleeps };
  };
  return { objects, vault, records, chunkedBundle, clock, counterRow, makeRun, sql };
}
const input = (bundle: ArtifactRef): TranscribeChunksInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", bundle, profile: PROFILE });
const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test("all chunks dispatch in order through the gate and meter, settle actuals, and store results", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech();
  const { run, sleeps } = h.makeRun(inner.port, VERIFIED);
  const result = await run(input(bundleRef), "req-t1");
  expectOk(result); expectStatus(result.value, "completed");
  assert.deepEqual(inner.calls, [0, 1, 2]);
  // The measured 3-second spacing is kept between dispatches, via the seam.
  assert.deepEqual(sleeps, [INTER_CHUNK_SPACING_MS, INTER_CHUNK_SPACING_MS]);
  assert.deepEqual(result.value.chunks.map(c => c.status), ["completed", "completed", "completed"]);
  // Settled actuals: duration × half the fixture upper rate, summed.
  assert.ok(approx(result.value.accountedUSD, 30 * 0.005 + 30 * 0.005 + 1.5 * 0.005));
  const row = h.counterRow();
  assert.ok(row);
  assert.ok(approx(Number(row.used), result.value.accountedUSD));
  // Readback: each stored result carries text, lecture offset, and usage,
  // revision-linked to the exact chunk it transcribed (F3-R5).
  const bundle = await h.vault.readRevision(bundleRef) as { data: MediaBundleData } | null;
  const chunkRefs = bundle!.data.audio!.chunks;
  for (const [i, state] of result.value.chunks.entries()) {
    assert.ok(state.result);
    const stored = await h.vault.readRevision(state.result);
    assert.ok(stored);
    assert.equal(stored.kind, "ChunkTranscript");
    const data = stored.data as ChunkTranscriptData;
    assert.equal(data.text, `fixture transcript ${i}`);
    assert.equal(data.index, i);
    assert.equal(data.offsetSeconds, chunkRefs[i]!.startSeconds);
    assert.equal(data.durationSeconds, chunkRefs[i]!.endSeconds - chunkRefs[i]!.startSeconds);
    assert.deepEqual(data.chunk, chunkRefs[i]!.chunk);
    assert.equal(data.profileId, PROFILE.id);
    assert.equal(data.providerRequestId, `fixture-req-${i}`);
    assert.ok(approx(data.accountedUSD, data.durationSeconds * 0.005));
  }
});

test("red: with no verified speech profile the pass returns speech_provider_required and dispatches nothing", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech();
  const { run } = h.makeRun(inner.port, []);
  const result = await run(input(bundleRef), "req-t1");
  expectOk(result);
  assert.equal(result.value.status, "speech_provider_required");
  assert.deepEqual(inner.calls, []);
  // The meter was never entered and no chunk result exists.
  assert.equal(h.counterRow(), undefined);
  assert.equal(await h.vault.readHead("tenant-a", `chunk-transcript/${COURSE}/item-1/0`), null);
});

test("the daily cap stops the pass as waiting_budget; the rest stay pending and finish on a later day", async () => {
  const h = setup({ capUSD: 0.35 });
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech();
  const first = h.makeRun(inner.port, VERIFIED);
  const stopped = await first.run(input(bundleRef), "req-t1");
  expectOk(stopped); expectStatus(stopped.value, "waiting_budget");
  assert.deepEqual(stopped.value.chunks.map(c => c.status), ["completed", "pending", "pending"]);
  assert.deepEqual(inner.calls, [0]);
  assert.ok(approx(stopped.value.accountedUSD, 30 * 0.005));
  // Next day: a fresh composition over the same stores. The completed
  // chunk is skipped (not re-dispatched, not re-billed); the pending
  // chunks dispatch and the pass completes.
  h.clock.day = "2026-11-30";
  const second = h.makeRun(inner.port, VERIFIED);
  const done = await second.run(input(bundleRef), "req-t2");
  expectOk(done); expectStatus(done.value, "completed");
  assert.deepEqual(done.value.chunks.map(c => c.status), ["skipped", "completed", "completed"]);
  assert.deepEqual(inner.calls, [0, 1, 2]);
  assert.ok(approx(done.value.accountedUSD, 30 * 0.005 + 1.5 * 0.005));
});

test("a failed chunk is recorded and retried alone on re-run; completed chunks are never re-dispatched", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const failing = fixtureSpeech({ fail: new Set([1]) });
  const first = h.makeRun(failing.port, VERIFIED);
  const partial = await first.run(input(bundleRef), "req-t1");
  expectOk(partial); expectStatus(partial.value, "partial");
  assert.deepEqual(partial.value.chunks.map(c => c.status), ["completed", "failed", "completed"]);
  assert.match(partial.value.chunks[1]!.reason ?? "", /^provider_failed:/);
  assert.doesNotMatch(JSON.stringify(partial), /fixture transport failure/);
  assert.equal(await h.vault.readHead("tenant-a", `chunk-transcript/${COURSE}/item-1/1`), null);
  const fixed = fixtureSpeech();
  const second = h.makeRun(fixed.port, VERIFIED);
  const done = await second.run(input(bundleRef), "req-t2");
  expectOk(done); expectStatus(done.value, "completed");
  assert.deepEqual(done.value.chunks.map(c => c.status), ["skipped", "completed", "skipped"]);
  assert.deepEqual(fixed.calls, [1]);
});

test("an unknown billing outcome keeps the full bound, freezes the day, and claims no result", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech({ badAccounted: new Set([0]) });
  const { run } = h.makeRun(inner.port, VERIFIED);
  const result = await run(input(bundleRef), "req-t1");
  expectOk(result); expectStatus(result.value, "waiting_budget");
  assert.deepEqual(result.value.chunks.map(c => c.status), ["pending", "pending", "pending"]);
  assert.deepEqual(inner.calls, [0]);
  // Shared-counter semantics, unchanged: the full bound (30 s × fixture
  // upper rate) stays debited and the day is frozen.
  const row = h.counterRow();
  assert.ok(row);
  assert.ok(approx(Number(row.used), 30 * 0.01));
  assert.equal(Number(row.frozen), 1);
  assert.equal(await h.vault.readHead("tenant-a", `chunk-transcript/${COURSE}/item-1/0`), null);
});

test("a re-run over a completed bundle skips every chunk and bills nothing", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech();
  const { run } = h.makeRun(inner.port, VERIFIED);
  const first = await run(input(bundleRef), "req-t1");
  expectOk(first); expectStatus(first.value, "completed");
  const second = await run(input(bundleRef), "req-t2");
  expectOk(second); expectStatus(second.value, "completed");
  assert.deepEqual(second.value.chunks.map(c => c.status), ["skipped", "skipped", "skipped"]);
  assert.deepEqual(second.value.chunks.map(c => c.result), first.value.chunks.map(c => c.result));
  assert.equal(second.value.accountedUSD, 0);
  assert.deepEqual(inner.calls, [0, 1, 2]);
});

test("a bundle without stored chunks is refused and nothing is dispatched", async () => {
  const h = setup();
  const data: MediaBundleData = { itemId: "item-9", courseKey: COURSE, contentId: "SYNVID001",
    original: null, audio: null, failure: "SYNTHETIC_STORED_FAILURE_CANARY" };
  const contentHash = await hashValue(data);
  const ref: ArtifactRef = { tenantId: "tenant-a",
    artifactId: `media-bundle/${COURSE}/item-9`, revisionId: contentHash };
  await h.vault.putArtifact({ schemaVersion: "1", ...ref, kind: "MediaBundle",
    courseKey: COURSE, observedAt: NOW, contentHash,
    provenance: { state: "derived", method: "media download complete (F3-R3)" }, state: "failed",
    producer: { pluginId: "media-download", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data });
  await h.vault.commitHead(ref, null);
  const inner = fixtureSpeech();
  const { run } = h.makeRun(inner.port, VERIFIED);
  const result = await run(input(ref), "req-t1");
  expectOk(result);
  assert.equal(result.value.status, "refused");
  assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_STORED_FAILURE_CANARY/);
  assert.deepEqual(inner.calls, []);
});

test("provider faults expose static reasons while keeping dispatch and paid-state classification", async () => {
  const canary = "SYNTHETIC_PROVIDER_DIAGNOSTIC_CANARY";
  const cases: Array<{ fault: unknown; status: string; code: string; calls: number }> = [
    { fault: new ModelFault("speech_provider_required", canary), status: "speech_provider_required", code: "speech_provider_required", calls: 1 },
    { fault: new ModelFault("budget_wait", canary), status: "waiting_budget", code: "budget_wait", calls: 1 },
    { fault: new SpeechNotCharged("reauth_required", canary), status: "reauth_required", code: "reauth_required", calls: 1 },
    { fault: new ModelFault("invalid_output", canary), status: "partial", code: "invalid_output", calls: 2 },
    { fault: new ModelFault("provider_failed", canary), status: "partial", code: "provider_failed", calls: 2 },
    { fault: new Error(canary), status: "partial", code: "execution_failed", calls: 2 },
    { fault: canary, status: "partial", code: "execution_failed", calls: 2 },
  ];
  for (const item of cases) {
    const h = setup(), bundle = await h.chunkedBundle();
    let calls = 0;
    const inner: SpeechPort = { async transcribe() { calls++; throw item.fault; } };
    const result = await h.makeRun(inner, VERIFIED).run(input(bundle), "safe-provider-failure");
    expectOk(result);
    assert.equal(result.value.status, item.status);
    assert.equal(calls, item.calls);
    assert.equal(JSON.stringify(result).includes(canary), false);
    const reason = "reason" in result.value ? result.value.reason : "chunks" in result.value ? result.value.chunks[0]!.reason : null;
    assert.ok(reason?.includes(item.code + ":"));
    assert.equal(Number(h.counterRow()!.used), item.fault instanceof SpeechNotCharged ? 0 : 0.3 * item.calls);
  }
});

test("cross-tenant dispatch is denied; foreign refs and malformed profiles fail exact-shape validation", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech();
  const { run } = h.makeRun(inner.port, VERIFIED);
  const foreign: TranscribeChunksInput = { ...input(bundleRef), tenantId: "tenant-b",
    bundle: { ...bundleRef, tenantId: "tenant-b" } };
  const denied = await run(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  assert.deepEqual(inner.calls, []);
  const good = input(bundleRef);
  assert.equal(isTranscribeChunksInput(good), true);
  assert.equal(isTranscribeChunksInput({ ...good, bundle: { ...bundleRef, tenantId: "tenant-b" } }), false);
  assert.equal(isTranscribeChunksInput({ ...good, extra: 1 }), false);
  assert.equal(isTranscribeChunksInput({ ...good, profile: { ...PROFILE, provider: "bogus" } }), false);
  assert.equal(isTranscribeChunksInput({ ...good, profile: { ...PROFILE, evaluated: "yes" } }), false);
  const { pricingRevision: _dropped, ...profileMissing } = PROFILE;
  assert.equal(isTranscribeChunksInput({ ...good, profile: profileMissing }), false);
});

// Billing correctness (review of the transcribe path). ORIGINALS_FIELDS §4:
// an empty chunk FAILS; DESIGN §7.3/§7.4: bounded retry, overruns recorded.
const headData = async (h: ReturnType<typeof setup>, index: number): Promise<ChunkTranscriptData | null> => {
  const head = await h.vault.readHead("tenant-a", `chunk-transcript/${COURSE}/item-1/${index}`);
  return head ? head.data as ChunkTranscriptData : null;
};

test("an empty transcript fails the chunk with its charge accounted, and a later pass retries exactly that chunk", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const blank = fixtureSpeech({ empty: new Set([1]) });
  const partial = await h.makeRun(blank.port, VERIFIED).run(input(bundleRef), "req-t1");
  expectOk(partial); expectStatus(partial.value, "partial");
  assert.deepEqual(partial.value.chunks.map(c => c.status), ["completed", "failed", "completed"]);
  assert.match(partial.value.chunks[1]!.reason ?? "", /empty transcript/);
  // The empty attempt was paid for: its charge stays in the pass total and the counter.
  assert.ok(approx(partial.value.accountedUSD, 61.5 * 0.005));
  assert.ok(approx(Number(h.counterRow()!.used), 61.5 * 0.005));
  const fixed = fixtureSpeech();
  const done = await h.makeRun(fixed.port, VERIFIED).run(input(bundleRef), "req-t2");
  expectOk(done); expectStatus(done.value, "completed");
  assert.deepEqual(done.value.chunks.map(c => c.status), ["skipped", "completed", "skipped"]);
  assert.deepEqual(fixed.calls, [1]);
  // Per-chunk cost covers both paid attempts (ORIGINALS_FIELDS §4 cost accounting).
  const stored = await headData(h, 1);
  assert.ok(stored);
  assert.equal(stored.text, "fixture transcript 1");
  assert.ok(approx(stored.accountedUSD, 2 * 30 * 0.005));
});

test("a chunk that keeps coming back empty stops being dispatched after a bounded number of paid attempts", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const blank = fixtureSpeech({ empty: new Set([1]) });
  for (const requestId of ["req-t1", "req-t2", "req-t3", "req-t4"]) {
    const pass = await h.makeRun(blank.port, VERIFIED).run(input(bundleRef), requestId);
    expectOk(pass); expectStatus(pass.value, "partial");
    assert.equal(pass.value.chunks[1]!.status, "failed");
  }
  assert.deepEqual(blank.calls, [0, 1, 2, 1]);
});

test("U60: a partial pass is exhausted only once every unfinished chunk has used up its empty-transcript attempts", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const blank = fixtureSpeech({ empty: new Set([1]) });
  const flags = [];
  for (const requestId of ["req-t1", "req-t2", "req-t3"]) {
    const pass = await h.makeRun(blank.port, VERIFIED).run(input(bundleRef), requestId);
    expectOk(pass); expectStatus(pass.value, "partial");
    flags.push(pass.value.exhausted ?? false);
  }
  assert.deepEqual(flags, [false, true, true], "one empty attempt can still retry; the second reaches the limit");
  assert.deepEqual(blank.calls, [0, 1, 2, 1], "an exhausted chunk is not sent again");
  // A provider failure stores no result and can be retried, so it never exhausts the pass.
  const g = setup();
  const failing = fixtureSpeech({ fail: new Set([1]) });
  for (const requestId of ["req-f1", "req-f2", "req-f3"]) {
    const pass = await g.makeRun(failing.port, VERIFIED).run(input(await g.chunkedBundle()), requestId);
    expectOk(pass); expectStatus(pass.value, "partial");
    assert.equal(pass.value.exhausted, undefined);
  }
});

test("U135: a bundle that is no longer the head is refused before any chunk is sent", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  // A newer revision of the same bundle chain (the professor replaced the video and it was downloaded again).
  const old = (await h.vault.readRevision(bundleRef))!;
  const data = { ...(old.data as object), failure: "superseded fixture" };
  const contentHash = await hashValue(data), next = { ...bundleRef, revisionId: contentHash };
  await h.vault.putArtifact({ ...old, revisionId: contentHash, contentHash, data, inputRefs: [bundleRef] });
  await h.vault.commitHead(next, bundleRef.revisionId);
  const speech = fixtureSpeech();
  const result = await h.makeRun(speech.port, VERIFIED).run(input(bundleRef), "req-stale");
  expectOk(result); expectStatus(result.value, "refused");
  assert.match(result.value.reason, /no longer current/);
  assert.deepEqual(speech.calls, [], "nothing is sent for the replaced bundle");
});

test("an overrun keeps the paid result: it is stored, the day freezes, and the chunk is never sent again", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech({ overrun: new Set([0]) });
  const stopped = await h.makeRun(inner.port, VERIFIED).run(input(bundleRef), "req-t1");
  expectOk(stopped); expectStatus(stopped.value, "waiting_budget");
  assert.deepEqual(stopped.value.chunks.map(c => c.status), ["completed", "pending", "pending"]);
  assert.match(stopped.value.reason, /overrun/);
  assert.deepEqual(inner.calls, [0]);
  const row = h.counterRow()!;
  assert.equal(Number(row.frozen), 1);
  assert.ok(approx(Number(row.overrun), 30 * 0.02 - 30 * 0.01));
  assert.ok(approx(Number(row.used), 30 * 0.02));
  const stored = await headData(h, 0);
  assert.ok(stored);
  assert.ok(approx(stored.accountedUSD, 30 * 0.02));
  h.clock.day = "2026-11-30";
  const next = fixtureSpeech();
  const done = await h.makeRun(next.port, VERIFIED).run(input(bundleRef), "req-t2");
  expectOk(done); expectStatus(done.value, "completed");
  assert.deepEqual(done.value.chunks.map(c => c.status), ["skipped", "completed", "completed"]);
  assert.deepEqual(next.calls, [1, 2]);
});

test("consecutive provider failures back off, then stop the pass with the rest pending and resumable", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const down = fixtureSpeech({ fail: new Set([0, 1, 2]) });
  const first = h.makeRun(down.port, VERIFIED);
  const stopped = await first.run(input(bundleRef), "req-t1");
  expectOk(stopped); expectStatus(stopped.value, "partial");
  assert.deepEqual(stopped.value.chunks.map(c => c.status), ["failed", "failed", "pending"]);
  assert.deepEqual(down.calls, [0, 1]);
  assert.deepEqual(first.sleeps, [30_000]);
  assert.match(stopped.value.chunks[2]!.reason ?? "", /consecutive/);
  // Unknown outcomes keep their bounds (fail-closed) — but only for what was dispatched.
  assert.ok(approx(Number(h.counterRow()!.used), 2 * 30 * 0.01));
  const up = fixtureSpeech();
  const done = await h.makeRun(up.port, VERIFIED).run(input(bundleRef), "req-t2");
  expectOk(done); expectStatus(done.value, "completed");
  assert.deepEqual(up.calls, [0, 1, 2]);
});

test("definite non-charges release their bounds; the pass still stops after the bounded run of failures", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const limited = fixtureSpeech({ notCharged: new Set([0, 1, 2]) });
  const stopped = await h.makeRun(limited.port, VERIFIED).run(input(bundleRef), "req-t1");
  expectOk(stopped); expectStatus(stopped.value, "partial");
  assert.deepEqual(stopped.value.chunks.map(c => c.status), ["failed", "failed", "pending"]);
  assert.deepEqual(limited.calls, [0, 1]);
  const row = h.counterRow()!;
  assert.equal(Number(row.used), 0);
  assert.equal(Number(row.busy), 0);
  assert.equal(Number(row.frozen), 0);
});

test("refused credentials stop the pass at once: no further chunk is dispatched and nothing stays debited", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const denied = fixtureSpeech({ reauth: new Set([0, 1, 2]) });
  const stopped = await h.makeRun(denied.port, VERIFIED).run(input(bundleRef), "req-t1");
  // U62: a refused key is its own outcome, so the driver parks the lecture instead of retrying the pass forever.
  expectOk(stopped); expectStatus(stopped.value, "reauth_required");
  assert.deepEqual(stopped.value.chunks.map(c => c.status), ["failed", "pending", "pending"]);
  assert.match(stopped.value.chunks[1]!.reason ?? "", /credentials/);
  assert.deepEqual(denied.calls, [0]);
  assert.equal(Number(h.counterRow()!.used), 0);
});

test("a held reservation is reported as waiting_paid_call, not as an exhausted budget", async () => {
  const h = setup();
  const bundleRef = await h.chunkedBundle();
  const inner = fixtureSpeech();
  const { run } = h.makeRun(inner.port, VERIFIED);
  // A hung paid call from another worker: the reservation is open and not yet stale.
  h.sql.run("INSERT INTO paid_counter(tenant,day,used,busy,frozen,overrun,reservation,bound,since) VALUES(?,?,?,1,0,0,?,?,?)",
    "tenant-a", h.clock.day, 0.3, "fixture-hung-call", 0.3, Date.now());
  const waiting = await run(input(bundleRef), "req-t1");
  expectOk(waiting); expectStatus(waiting.value, "waiting_paid_call");
  assert.deepEqual(waiting.value.chunks.map(c => c.status), ["pending", "pending", "pending"]);
  assert.match(waiting.value.reason, /not exhausted/);
  assert.deepEqual(inner.calls, []);
  assert.ok(approx(Number(h.counterRow()!.used), 0.3));
});

test("the dispatch store accepts only the guarded port: a raw port fails the type check and construction", () => {
  const h = setup();
  const raw = fixtureSpeech();
  // @ts-expect-error a raw SpeechPort is not a MeteredSpeechPort — only guardedSpeechPort produces one
  assert.throws(() => new MediaTranscribeStore({ vault: h.vault, speech: raw.port, now: () => NOW, release: "test" }),
    /guarded, metered speech port/);
  // A cast gets past the compiler but not the constructor.
  assert.throws(() => new MediaTranscribeStore({ vault: h.vault, speech: raw.port as unknown as MeteredSpeechPort,
    now: () => NOW, release: "test" }), /guarded, metered speech port/);
  assert.deepEqual(raw.calls, []);
});
