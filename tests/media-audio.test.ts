import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type {
  AudioCommandPort, AudioProbePort, CompleteDownloadInput, ExtractAudioInput,
  MediaBundleData, PrepareDownloadInput, VideoResolution,
} from "../packages/contracts/src/media.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { dispatchCommand, probeTools } from "../packages/runtime/src/dispatcher.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  completeDownloadAction, MediaDownloadStore, prepareDownloadAction,
} from "../workers/media/src/download.js";
import {
  AUDIO_SETTINGS, extractAudioAction, ffmpegAudioCommands, ffprobeAudioProbe,
  isExtractAudioInput, MediaAudioStore,
} from "../workers/media/src/extract-audio.js";

// Synthetic fixtures only — no real content IDs, tenant paths, course
// identifiers, or network access. The bundle under test is built through
// U36's own prepare/complete with a stub download port writing local clip
// bytes; the real-port tests generate tiny clips with ffmpeg itself.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";
const SOURCE_URL = "https://ssuin-object.commonscdn.com/ssu-contents/contents99/ssu9999999/SYNVID001/contents/media_files/mobile/ssmovie.mp4";
const FFMPEG_PRESENT = probeTools().find(t => t.tool === "ffmpeg")?.present ?? false;
const FFPROBE_PRESENT = probeTools().find(t => t.tool === "ffprobe")?.present ?? false;

const resolution = (): VideoResolution => ({
  itemId: "item-1", courseKey: COURSE, status: "resolved",
  contentId: "SYNVID001", tenantPath: "contents99/ssu9999999", sourceUrl: SOURCE_URL,
  candidates: [{ contentId: "SYNVID001", tenantPath: "contents99/ssu9999999", url: SOURCE_URL,
    evidence: [{ kind: "commons-embed", matched: "https://commons.ssu.ac.kr/em/SYNVID001" }] }],
  evidence: [{ kind: "commons-embed", matched: "https://commons.ssu.ac.kr/em/SYNVID001" }],
  reason: null,
});

// A tiny synthetic clip made by ffmpeg itself: testsrc video plus, unless
// `audio` is false, a 440 Hz sine — the silent fixture is the red case.
async function makeClip(audio: boolean, seconds: number): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), "lms-u37-clip-"));
  const path = join(dir, "clip.mp4");
  const args = ["-y", "-f", "lavfi", "-i", `testsrc=duration=${seconds}:size=128x96:rate=10`];
  if (audio) args.push("-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-shortest");
  args.push(path);
  const made = await dispatchCommand({ tenantId: "tenant-a", command: "ffmpeg", args });
  assert.ok(made.ok && made.exitCode === 0, "fixture clip generation failed");
  return new Uint8Array(readFileSync(path));
}

interface AudioPorts { commands: AudioCommandPort; probe: AudioProbePort;
  calls: { extract: number; chunk: number; probe: number } }
const countingRealPorts = (): AudioPorts => {
  const calls = { extract: 0, chunk: 0, probe: 0 };
  const realCommands = ffmpegAudioCommands("tenant-a");
  const realProbe = ffprobeAudioProbe("tenant-a");
  return { calls,
    commands: {
      extract: async (i, o) => { calls.extract += 1; return realCommands.extract(i, o); },
      extractChunk: async (i, o, s, d) => { calls.chunk += 1; return realCommands.extractChunk(i, o, s, d); },
    },
    probe: { probeAudio: async p => { calls.probe += 1; return realProbe.probeAudio(p); } } };
};
const stubPorts = (over: Partial<AudioPorts> = {}): AudioPorts => {
  const calls = { extract: 0, chunk: 0, probe: 0 };
  return { calls,
    commands: {
      extract: async (_i, out) => { calls.extract += 1; writeFileSync(out, new Uint8Array([1, 2, 3])); return { status: "ok" as const }; },
      extractChunk: async (_i, out) => { calls.chunk += 1; writeFileSync(out, new Uint8Array([4, 5])); return { status: "ok" as const }; },
    },
    probe: { probeAudio: async () => { calls.probe += 1;
      return { status: "ok" as const, durationSeconds: 61.5, channels: 1, sampleRateHz: 16000, formatName: "mp3" }; } },
    ...over };
};

// A clock that advances on every read, like production: a constant `now`
// makes a re-offered revision byte-identical and hides revision-identity bugs.
const advancingClock = (): (() => string) => {
  let at = Date.now();
  return () => new Date(at += 1000).toISOString();
};

function setup(ports: AudioPorts, chunkSeconds?: number, clock: () => string = () => NOW) {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const workdir = mkdtempSync(join(tmpdir(), "lms-u37-"));
  const bytesBox: { current: Uint8Array } = { current: new Uint8Array() };
  const downloads = new MediaDownloadStore({ vault, objects,
    download: { download: async (_url, dest) => { writeFileSync(dest, bytesBox.current); } },
    probe: { probeFile: async () => ({ status: "ok", durationSeconds: 3, formatName: "mov,mp4" }) },
    workdir, now: clock, release: "test" });
  const audio = new MediaAudioStore({ vault, objects, commands: ports.commands, probe: ports.probe,
    workdir, now: clock, release: "test", ...(chunkSeconds !== undefined ? { chunkSeconds } : {}) });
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
  const runExtract = (input: ExtractAudioInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "media-audio", actionId: extract.id,
      requestId, resourceRefs: [input.bundle], input }, extract, audit, () => NOW);
  // Build a completed U36 bundle over the given original bytes.
  const completedBundle = async (bytes: Uint8Array): Promise<ArtifactRef> => {
    bytesBox.current = bytes;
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
    return completed.value.bundle;
  };
  return { objects, vault, records, completedBundle, runComplete, runExtract };
}
const extractInput = (bundle: ArtifactRef): ExtractAudioInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", bundle });

test("real round-trip: a tiny clip extracts to mono 16 kHz MP3 and cuts into offset chunks", async () => {
  if (!FFMPEG_PRESENT || !FFPROBE_PRESENT) {
    // Where the bundled tools are absent the honest contract is
    // capability_absent from the production port — never a fabricated run.
    assert.deepEqual(await ffmpegAudioCommands("tenant-a").extract("in.bin", "out.mp3"),
      { status: "capability_absent", tool: "ffmpeg" });
    return;
  }
  const ports = countingRealPorts();
  const h = setup(ports, 2);
  const clip = await makeClip(true, 3);
  const bundleRef = await h.completedBundle(clip);
  const result = await h.runExtract(extractInput(bundleRef), "req-e1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "extracted"); if (result.value.status !== "extracted") return;
  const detail: MediaBundleData = result.value.detail;
  assert.equal(detail.failure, null);
  assert.ok(detail.original);
  assert.ok(detail.audio);
  assert.deepEqual(detail.audio.settings, AUDIO_SETTINGS);
  assert.equal(detail.audio.probe, "ok");
  const duration = detail.audio.durationSeconds ?? 0;
  assert.ok(duration > 2.5 && duration < 3.6, `audio duration ${duration}`);
  // Readback: the stored audio object probes back as mono 16 kHz MP3
  // (acceptance criterion 2, F3-R4), and its hash matches the bundle.
  const audioObject = await h.objects.get(detail.audio.objectKey);
  assert.ok(audioObject);
  assert.equal(audioObject.etag, detail.audio.sha256);
  assert.equal(audioObject.body.length, detail.audio.byteSize);
  const probeDir = mkdtempSync(join(tmpdir(), "lms-u37-probe-"));
  const probePath = join(probeDir, "audio.mp3");
  writeFileSync(probePath, audioObject.body);
  const probed = await ffprobeAudioProbe("tenant-a").probeAudio(probePath);
  assert.equal(probed.status, "ok"); if (probed.status !== "ok") return;
  assert.equal(probed.channels, 1);
  assert.equal(probed.sampleRateHz, 16000);
  // Chunks: 2-second policy over ~3 s → two chunks covering [0,2) and
  // [2, duration), each a stored artifact pointing back at the input
  // bundle revision, each object hash-verified.
  assert.equal(detail.audio.chunks.length, 2);
  assert.equal(detail.audio.chunks[0]!.startSeconds, 0);
  assert.equal(detail.audio.chunks[0]!.endSeconds, 2);
  assert.equal(detail.audio.chunks[1]!.startSeconds, 2);
  assert.ok(Math.abs(detail.audio.chunks[1]!.endSeconds - duration) < 0.01);
  for (const [i, chunkRef] of detail.audio.chunks.entries()) {
    const storedChunk = await h.vault.readRevision(chunkRef.chunk);
    assert.ok(storedChunk);
    assert.equal(storedChunk.kind, "AudioChunk");
    assert.deepEqual(storedChunk.inputRefs, [bundleRef]);
    const data = storedChunk.data as { index: number; sha256: string; objectKey: string };
    assert.equal(data.index, i);
    const chunkObject = await h.objects.get(data.objectKey);
    assert.ok(chunkObject);
    assert.equal(chunkObject.etag, data.sha256);
    assert.equal(createHash("sha256").update(chunkObject.body).digest("hex"), chunkRef.sha256);
  }
  // The bundle head advanced on the same chain, still partial (no
  // transcript yet, F3-R1), and the original remains accessible.
  const storedBundle = await h.vault.readHead("tenant-a", result.value.bundle.artifactId);
  assert.equal(storedBundle?.state, "partial");
  assert.deepEqual(storedBundle?.data, detail);
  const originalObject = await h.objects.get(detail.original.objectKey);
  assert.deepEqual(originalObject?.body, clip);
});

test("red: a silent video fixture is not reported as extracted — the failure is stored", async () => {
  if (!FFMPEG_PRESENT) {
    assert.deepEqual(await ffmpegAudioCommands("tenant-a").extract("in.bin", "out.mp3"),
      { status: "capability_absent", tool: "ffmpeg" });
    return;
  }
  const ports = countingRealPorts();
  const h = setup(ports, 2);
  const bundleRef = await h.completedBundle(await makeClip(false, 2));
  const result = await h.runExtract(extractInput(bundleRef), "req-e1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "failed"); if (result.value.status !== "failed") return;
  assert.equal(result.value.detail.audio, null);
  assert.ok(result.value.detail.original, "the verified original stays on the failed record");
  assert.match(result.value.reason, /ffmpeg|audio/i);
  const stored = await h.vault.readHead("tenant-a", result.value.bundle.artifactId);
  assert.equal(stored?.state, "failed");
  assert.deepEqual(stored?.data, result.value.detail);
});

test("extraction is idempotent: a re-run returns the same bundle revision and runs nothing", async () => {
  if (!FFMPEG_PRESENT || !FFPROBE_PRESENT) return;
  const ports = countingRealPorts();
  const h = setup(ports, 2);
  const bundleRef = await h.completedBundle(await makeClip(true, 3));
  const first = await h.runExtract(extractInput(bundleRef), "req-e1");
  assert.equal(first.ok, true); if (!first.ok || first.value.status !== "extracted") return;
  const second = await h.runExtract(extractInput(bundleRef), "req-e2");
  assert.equal(second.ok, true); if (!second.ok || second.value.status !== "extracted") return;
  assert.deepEqual(second.value.bundle, first.value.bundle);
  assert.deepEqual(second.value.detail, first.value.detail);
  assert.equal(ports.calls.extract, 1);
  assert.equal(ports.calls.chunk, first.value.detail.audio?.chunks.length);
});

test("re-running complete after audio extraction is a no-op: the audio head stays, the committed bundle is returned", async () => {
  const ports = stubPorts();
  const h = setup(ports, undefined, advancingClock());
  const bundleRef = await h.completedBundle(new TextEncoder().encode("synthetic original bytes"));
  const extracted = await h.runExtract(extractInput(bundleRef), "req-e1");
  assert.ok(extracted.ok && extracted.value.status === "extracted");
  const prepare = (await h.vault.readRevision(bundleRef))!.inputRefs[0]!;
  const again = await h.runComplete({ tenantId: "tenant-a", userId: "user-a", runId: "run-2", prepare }, "req-c2");
  assert.ok(again.ok, again.ok ? "" : again.reason);
  assert.equal(again.value.status, "completed");
  assert.deepEqual(again.value.bundle, bundleRef);
  // The head still carries the audio — the re-run neither threw nor rolled it back.
  const head = await h.vault.readHeadEntry("tenant-a", bundleRef.artifactId);
  assert.equal(head!.sequence, 1);
  assert.equal(head!.artifact.revisionId, extracted.value.bundle.revisionId);
  assert.notEqual((head!.artifact.data as MediaBundleData).audio, null);
  // And the bundle it returned still leads to that audio without extracting again.
  const reExtract = await h.runExtract(extractInput(again.value.bundle), "req-e2");
  assert.ok(reExtract.ok && reExtract.value.status === "extracted");
  assert.deepEqual(reExtract.value.bundle, extracted.value.bundle);
  assert.equal(ports.calls.extract, 1);
});

test("capability_absent is recorded on the bundle when ffmpeg is unavailable", async () => {
  const ports = stubPorts({ commands: {
    extract: async () => ({ status: "capability_absent", tool: "ffmpeg" }),
    extractChunk: async () => ({ status: "capability_absent", tool: "ffmpeg" }),
  } });
  const h = setup(ports);
  const bundleRef = await h.completedBundle(new TextEncoder().encode("synthetic original bytes"));
  const result = await h.runExtract(extractInput(bundleRef), "req-e1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "capability_absent"); if (result.value.status !== "capability_absent") return;
  assert.equal(result.value.tool, "ffmpeg");
  assert.equal(result.value.detail.audio, null);
  assert.match(result.value.detail.failure ?? "", /capability_absent/);
  const stored = await h.vault.readHead("tenant-a", result.value.bundle.artifactId);
  assert.equal(stored?.state, "failed");
});

test("a probe that cannot run still stores the audio, with null duration and no invented chunks", async () => {
  const ports = stubPorts({ probe: { probeAudio: async () => ({ status: "capability_absent", tool: "ffprobe" }) } });
  const h = setup(ports);
  const bundleRef = await h.completedBundle(new TextEncoder().encode("synthetic original bytes"));
  const result = await h.runExtract(extractInput(bundleRef), "req-e1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status !== "extracted") return;
  assert.equal(result.value.detail.audio?.probe, "capability_absent");
  assert.equal(result.value.detail.audio?.durationSeconds, null);
  assert.deepEqual(result.value.detail.audio?.chunks, []);
  assert.equal(ports.calls.chunk, 0);
});

test("extracted audio that violates the measured settings fails the stage visibly", async () => {
  const ports = stubPorts({ probe: { probeAudio: async () =>
    ({ status: "ok" as const, durationSeconds: 10, channels: 2, sampleRateHz: 44100, formatName: "mp3" }) } });
  const h = setup(ports);
  const bundleRef = await h.completedBundle(new TextEncoder().encode("synthetic original bytes"));
  const result = await h.runExtract(extractInput(bundleRef), "req-e1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "failed"); if (result.value.status !== "failed") return;
  assert.match(result.value.reason, /16000|mono|settings/i);
  assert.equal(result.value.detail.audio, null);
});

test("a bundle without a verified original is refused, and nothing runs", async () => {
  const ports = stubPorts();
  const h = setup(ports);
  const failedRef: ArtifactRef = { tenantId: "tenant-a",
    artifactId: "media-bundle/2099-1/SYN-101/01/item-9", revisionId: "rev-failed" };
  const data: MediaBundleData = { itemId: "item-9", courseKey: COURSE, contentId: "SYNVID001",
    original: null, audio: null, failure: "staged bytes hash mismatch" };
  const contentHash = await hashValue(data);
  await h.vault.putArtifact({ schemaVersion: "1", ...failedRef, revisionId: contentHash, kind: "MediaBundle",
    courseKey: COURSE, observedAt: NOW, contentHash,
    provenance: { state: "derived", method: "media download complete (F3-R3)" }, state: "failed",
    producer: { pluginId: "media-download", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data });
  const ref = { ...failedRef, revisionId: contentHash };
  await h.vault.commitHead(ref, null);
  const result = await h.runExtract(extractInput(ref), "req-e1");
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.status, "refused");
  assert.equal(ports.calls.extract, 0);
});

test("cross-tenant dispatch is denied; foreign refs fail exact-shape validation", async () => {
  const ports = stubPorts();
  const h = setup(ports);
  const bundleRef = await h.completedBundle(new TextEncoder().encode("synthetic original bytes"));
  const foreign: ExtractAudioInput = { ...extractInput(bundleRef), tenantId: "tenant-b",
    bundle: { ...bundleRef, tenantId: "tenant-b" } };
  const denied = await h.runExtract(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  assert.equal(ports.calls.extract, 0);
  const input = extractInput(bundleRef);
  assert.equal(isExtractAudioInput(input), true);
  assert.equal(isExtractAudioInput({ ...input, bundle: { ...bundleRef, tenantId: "tenant-b" } }), false);
  assert.equal(isExtractAudioInput({ ...input, extra: 1 }), false);
  assert.equal(isExtractAudioInput({ ...input, runId: "" }), false);
});
