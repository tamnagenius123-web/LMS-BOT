import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { mediaBytesKey, partBroker, R2_MIN_PART_BYTES } from "../packages/vault/src/object-parts.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { MediaFrameStore } from "../workers/media/src/capture-frames.js";
import { MediaAudioStore } from "../workers/media/src/extract-audio.js";
import { partedBytes } from "../workers/media/src/media-bytes.js";
import { FakeMultipartBucket } from "./fake-multipart-bucket.js";

// LV03 slice 4 — audio extraction and frame capture read the original back in bounded ranges and
// stage their outputs in parts; nothing passes through the whole-buffer object store. Synthetic
// bytes; the ffmpeg and probe ports are stubs.
const TENANT = "tenant-a", PART = R2_MIN_PART_BYTES, NOW = "2026-12-14T00:00:00Z";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const base = { schemaVersion: "1" as const, tenantId: TENANT, courseKey: "synthetic-course",
  provenance: { state: "derived" as const, method: "synthetic fixture" }, state: "complete" as const,
  producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "test" }, evidenceRefs: [] };

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const workdir = await mkdtemp(join(tmpdir(), "lv03-af-"));
  t.after(() => rm(workdir, { recursive: true, force: true }));
  const bucket = new FakeMultipartBucket(), objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const original = randomBytes(PART + 5), originalKey = mediaBytesKey(TENANT, sha(original));
  bucket.objects.set(originalKey, original);
  const bytes = partedBytes(partBroker(bucket, { partBytes: PART, requestBodyLimitBytes: 8 * 1024 * 1024 })(TENANT), PART);
  const bundleData: MediaBundleData = { itemId: "synthetic-item", courseKey: "synthetic-course", contentId: "synthetic-content",
    original: { objectKey: originalKey, sha256: sha(original), byteSize: original.length, durationSeconds: 1200, formatName: "mp4", probe: "ok" },
    audio: null, failure: null };
  const bundle = (await publishRevision(vault, { ...base, artifactId: "media-bundle/synthetic-course/synthetic-item",
    kind: "MediaBundle", inputRefs: [], data: bundleData }, () => NOW)).ref;
  return { workdir, bucket, objects, vault, bytes, original, bundle };
}

test("audio extraction reads the original in ranges and stages the audio and its chunks in parts", async t => {
  const h = await fixture(t);
  const seenOriginal: string[] = [];
  const store = new MediaAudioStore({ vault: h.vault, objects: h.objects, bytes: h.bytes, workdir: h.workdir, now: () => NOW, release: "test",
    commands: {
      extract: async (input, output) => { seenOriginal.push(sha(await readFile(input))); await writeFile(output, Buffer.from("synthetic mp3")); return { status: "ok" }; },
      extractChunk: async (_input, output, start) => { await writeFile(output, Buffer.from(`chunk at ${start}`)); return { status: "ok" }; },
    },
    probe: { probeAudio: async () => ({ status: "ok", durationSeconds: 1200, channels: 1, sampleRateHz: 16000, formatName: "mp3" }) } });
  const result = await store.extract({ tenantId: TENANT, userId: "u", runId: "r", bundle: h.bundle });
  assert.equal(result.status, "extracted");
  if (result.status !== "extracted") return;
  assert.deepEqual(seenOriginal, [sha(h.original)], "ffmpeg reads exactly the stored original");
  assert.ok(h.bucket.reads.length >= 2 && h.bucket.reads.every(r => r.length <= PART), "the original is read back in bounded ranges");
  const audio = result.detail.audio!;
  assert.equal(audio.chunks.length, 2);
  for (const key of [audio.objectKey, ...audio.chunks.map(c => c.objectKey)]) assert.ok(h.bucket.objects.has(key), `${key} staged through parts`);
  assert.equal((await h.objects.list("media-bytes/")).length, 0, "no media bytes pass through the whole-buffer store");
});

test("frame capture verifies the original from ranged reads, stages frames in parts and reuses them by readback", async t => {
  const h = await fixture(t);
  const transcriptData: TranscriptData = { itemId: "synthetic-item", courseKey: "synthetic-course", contentId: "synthetic-content",
    status: "complete", text: "synthetic transcript", segments: [{ index: 0, chunk: h.bundle, result: h.bundle,
      startSeconds: 0, endSeconds: 3, text: "synthetic transcript", words: [], accountedUSD: 0 }],
    gaps: [], accountedUSD: 0, completeness: { expected: 1, present: [0], missing: [] }, occurrence: null, wordTimeFlags: [] };
  const transcript: ArtifactRef = (await publishRevision(h.vault, { ...base, artifactId: "transcript/synthetic-course/synthetic-item",
    kind: "Transcript", inputRefs: [h.bundle], data: transcriptData }, () => NOW)).ref;
  let captures = 0;
  const store = new MediaFrameStore({ vault: h.vault, objects: h.objects, bytes: h.bytes, workdir: h.workdir, now: () => NOW, release: "test",
    commands: { capture: async (input, output) => {
      assert.equal(sha(await readFile(input)), sha(h.original)); captures++; await writeFile(output, PNG); return { status: "ok" };
    } } });
  const input = { tenantId: TENANT, userId: "u", runId: "r", bundle: h.bundle, transcript,
    selected: [{ candidate: { id: "c1", startSeconds: 0.5, endSeconds: 2,
      transcriptRef: { ...transcript, anchor: { kind: "time" as const, startSeconds: 0.5, endSeconds: 2 } }, signals: [] },
      playbackSeconds: 1, selectionReason: "explicit synthetic selection" }] };
  const first = await store.capture(input);
  assert.equal(first.status, "captured");
  if (first.status !== "captured") return;
  const frame = first.detail.frames[0]!;
  assert.deepEqual(h.bucket.objects.get(frame.objectKey), new Uint8Array(PNG), "the frame is staged through parts");
  assert.equal((await h.objects.list("media-bytes/")).length, 0);
  const again = await store.capture(input);
  assert.equal(again.status, "captured");
  assert.equal(captures, 1, "a saved selection is reused after reading its frame back");
  h.bucket.objects.set(frame.objectKey, randomBytes(PNG.length));
  assert.equal((await store.capture(input)).status, "refused", "a frame whose stored bytes changed is not reused");
});

test("audio extraction refuses an original whose stored bytes changed", async t => {
  const h = await fixture(t);
  const key = mediaBytesKey(TENANT, sha(h.original));
  h.bucket.objects.set(key, randomBytes(h.original.length));
  let commands = 0;
  const audio = new MediaAudioStore({ vault: h.vault, objects: h.objects, bytes: h.bytes, workdir: h.workdir, now: () => NOW, release: "test",
    commands: { extract: async () => { commands++; return { status: "ok" }; }, extractChunk: async () => { commands++; return { status: "ok" }; } },
    probe: { probeAudio: async () => ({ status: "ok", durationSeconds: 1, channels: 1, sampleRateHz: 16000, formatName: "mp3" }) } });
  const extracted = await audio.extract({ tenantId: TENANT, userId: "u", runId: "r", bundle: h.bundle });
  assert.equal(extracted.status, "failed");
  assert.match(extracted.status === "failed" ? extracted.reason : "", /original object integrity mismatch/);
  assert.equal(commands, 0, "no ffmpeg command runs on unverified bytes");
});

test("frame capture refuses an original whose stored bytes changed", async t => {
  const h = await fixture(t);
  h.bucket.objects.set(mediaBytesKey(TENANT, sha(h.original)), randomBytes(h.original.length));
  let commands = 0;
  const transcript: ArtifactRef = (await publishRevision(h.vault, { ...base, artifactId: "transcript/synthetic-course/synthetic-item",
    kind: "Transcript", inputRefs: [h.bundle], data: { itemId: "synthetic-item", courseKey: "synthetic-course", contentId: "synthetic-content",
      status: "complete", text: "t", segments: [{ index: 0, chunk: h.bundle, result: h.bundle, startSeconds: 0, endSeconds: 3, text: "t", words: [], accountedUSD: 0 }],
      gaps: [], accountedUSD: 0, completeness: { expected: 1, present: [0], missing: [] }, occurrence: null, wordTimeFlags: [] } satisfies TranscriptData }, () => NOW)).ref;
  const frames = new MediaFrameStore({ vault: h.vault, objects: h.objects, bytes: h.bytes, workdir: h.workdir, now: () => NOW, release: "test",
    commands: { capture: async () => { commands++; return { status: "ok" }; } } });
  const captured = await frames.capture({ tenantId: TENANT, userId: "u", runId: "r", bundle: h.bundle, transcript,
    selected: [{ candidate: { id: "c1", startSeconds: 0.5, endSeconds: 2,
      transcriptRef: { ...transcript, anchor: { kind: "time", startSeconds: 0.5, endSeconds: 2 } }, signals: [] },
      playbackSeconds: 1, selectionReason: "explicit synthetic selection" }] });
  assert.equal(captured.status, "refused");
  assert.equal(commands, 0, "no ffmpeg command runs on unverified bytes");
});
