import test from "node:test";
import assert from "node:assert/strict";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import type {
  ChunkTranscriptData, StitchTranscriptInput, TranscriptData,
} from "../packages/contracts/src/speech.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  isStitchTranscriptInput, MediaStitchStore, stitchTranscriptAction,
} from "../workers/media/src/stitch.js";

// Synthetic fixtures only — no real content IDs, course identifiers, or
// lecture text. The bundle and chunk transcripts are published in the
// exact shapes U37/U38 produce (same artifact IDs, same inputRefs), so
// the stitch consumes what the real chain would have stored.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";
// Three chunks, as U37 would cut a 61.5 s fixture at 30 s: [0,30), [30,60), [60,61.5).
const RANGES = [
  { index: 0, startSeconds: 0, endSeconds: 30 },
  { index: 1, startSeconds: 30, endSeconds: 60 },
  { index: 2, startSeconds: 60, endSeconds: 61.5 },
] as const;
const RATE = 0.005; // fixture accounted USD per second, as in the U38 fixtures

const chunkArtifactId = (index: number): string => `audio-chunk/${COURSE}/item-1/${index}`;
const resultArtifactId = (index: number): string => `chunk-transcript/${COURSE}/item-1/${index}`;

interface FixtureChunk { index: number; text: string; words: ChunkTranscriptData["words"] }
const FIXTURE_TEXTS: readonly FixtureChunk[] = [
  { index: 0, text: "fixture transcript 0", words: [{ text: "fixture", start: 0, end: 0.5 }] },
  { index: 1, text: "fixture transcript 1", words: [{ text: "middle", start: 1, end: 1.5, speaker: "fixture-speaker" }] },
  { index: 2, text: "fixture transcript 2", words: [] },
];

function setup() {
  const vault = new VaultStore(new MemoryObjectStore());
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const store = new MediaStitchStore({ vault, now: () => NOW, release: "test" });
  const action = stitchTranscriptAction(store);
  const run = (input: StitchTranscriptInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "media-stitch", actionId: action.id,
      requestId, resourceRefs: [input.bundle], input }, action, audit, () => NOW);

  const publish = async (artifact: Artifact<unknown>): Promise<ArtifactRef> => {
    const ref = await vault.putArtifact(artifact);
    await vault.commitHead(ref, null);
    return ref;
  };
  // A U37-shaped bundle: verified original + extracted audio with chunks.
  const bundleWithChunks = async (): Promise<{ bundle: ArtifactRef; chunks: readonly ArtifactRef[] }> => {
    const chunkRefs: ArtifactRef[] = [];
    for (const range of RANGES) {
      const data = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001",
        index: range.index, startSeconds: range.startSeconds, endSeconds: range.endSeconds,
        objectKey: `media-bytes/tenant-a/fixture-chunk-${range.index}`, sha256: `fixture-sha-${range.index}`, byteSize: 100 + range.index };
      const contentHash = await hashValue(data);
      const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: chunkArtifactId(range.index), revisionId: contentHash };
      await publish({ schemaVersion: "1", ...ref, kind: "AudioChunk", courseKey: COURSE,
        observedAt: NOW, contentHash,
        provenance: { state: "derived", method: "fixed-command audio extraction (F3-R4)" }, state: "complete",
        producer: { pluginId: "media-audio", version: "0.1.0", runId: "fixture", release: "test" },
        inputRefs: [], evidenceRefs: [], data });
      chunkRefs.push(ref);
    }
    const data: MediaBundleData = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001",
      original: { objectKey: "media-bytes/tenant-a/fixture-original", sha256: "fixture-sha-original",
        byteSize: 4096, durationSeconds: 61.5, formatName: "mov,mp4", probe: "ok" },
      audio: { objectKey: "media-bytes/tenant-a/fixture-audio", sha256: "fixture-sha-audio",
        byteSize: 2048, durationSeconds: 61.5, formatName: "mp3", probe: "ok",
        settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" },
        chunks: RANGES.map((range, i) => ({ index: range.index, startSeconds: range.startSeconds,
          endSeconds: range.endSeconds, chunk: chunkRefs[i]!,
          objectKey: `media-bytes/tenant-a/fixture-chunk-${range.index}`,
          sha256: `fixture-sha-${range.index}`, byteSize: 100 + range.index })) },
      failure: null };
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a",
      artifactId: `media-bundle/${COURSE}/item-1`, revisionId: contentHash };
    await publish({ schemaVersion: "1", ...ref, kind: "MediaBundle", courseKey: COURSE,
      observedAt: NOW, contentHash,
      provenance: { state: "derived", method: "fixed-command audio extraction (F3-R4)" }, state: "partial",
      producer: { pluginId: "media-audio", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data });
    return { bundle: ref, chunks: chunkRefs };
  };
  // A U38-shaped chunk transcript: inputRefs [chunk, bundle], revision =
  // content hash. `chunkOverride` publishes a result bound to a different
  // chunk revision (the stale-resume case).
  const publishResult = async (bundle: ArtifactRef, chunk: ArtifactRef,
    fixture: FixtureChunk, chunkOverride?: ArtifactRef): Promise<ArtifactRef> => {
    const range = RANGES[fixture.index]!;
    const durationSeconds = range.endSeconds - range.startSeconds;
    const data: ChunkTranscriptData = { chunk: chunkOverride ?? chunk, index: fixture.index,
      offsetSeconds: range.startSeconds, durationSeconds, text: fixture.text, words: fixture.words,
      profileId: "synthetic-profile", providerRequestId: `fixture-req-${fixture.index}`,
      accountedUSD: durationSeconds * RATE };
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: resultArtifactId(fixture.index), revisionId: contentHash };
    return publish({ schemaVersion: "1", ...ref, kind: "ChunkTranscript", courseKey: COURSE,
      observedAt: NOW, contentHash,
      provenance: { state: "derived", method: "metered chunk STT dispatch (F3-R5)" }, state: "complete",
      producer: { pluginId: "media-transcribe", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [chunkOverride ?? chunk, bundle], evidenceRefs: [], data });
  };
  return { vault, records, run, bundleWithChunks, publishResult };
}
const input = (bundle: ArtifactRef): StitchTranscriptInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", bundle });
const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test("stitching joins chunk texts verbatim in order, re-bases word times to lecture offsets, and sums usage", async () => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  const results: ArtifactRef[] = [];
  for (const fixture of FIXTURE_TEXTS) results.push(await h.publishResult(bundle, chunks[fixture.index]!, fixture));
  const result = await h.run(input(bundle), "req-s1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "refused") return;
  assert.equal(result.value.status, "complete");
  const detail = result.value.detail;
  // Verbatim join, chunks separated by a blank line (F3-R6) — no edits.
  assert.equal(detail.text, "fixture transcript 0\n\nfixture transcript 1\n\nfixture transcript 2");
  assert.deepEqual(detail.gaps, []);
  assert.equal(detail.segments.length, 3);
  // Segment ranges are the chunks' lecture offsets, in order.
  assert.deepEqual(detail.segments.map(s => [s.index, s.startSeconds, s.endSeconds]),
    [[0, 0, 30], [1, 30, 60], [2, 60, 61.5]]);
  // Word times are re-based: chunk-relative 1–1.5 s in chunk 1 is 31–31.5 s in the lecture.
  assert.deepEqual(detail.segments[0]!.words, [{ text: "fixture", start: 0, end: 0.5 }]);
  assert.deepEqual(detail.segments[1]!.words,
    [{ text: "middle", start: 31, end: 31.5, speaker: "fixture-speaker" }]);
  // Each segment names the exact chunk and result revisions it came from.
  for (const [i, segment] of detail.segments.entries()) {
    assert.deepEqual(segment.chunk, chunks[i]);
    assert.deepEqual(segment.result, results[i]);
    assert.ok(approx(segment.accountedUSD, (RANGES[i]!.endSeconds - RANGES[i]!.startSeconds) * RATE));
  }
  // Usage is the sum over the chunk records.
  assert.ok(detail.accountedUSD !== null && approx(detail.accountedUSD, 61.5 * RATE));
  // Readback: the stored Transcript artifact carries the same data and
  // references the bundle and the three result revisions it consumed.
  const stored = await h.vault.readRevision(result.value.transcript);
  assert.ok(stored);
  assert.equal(stored.kind, "Transcript");
  assert.equal(stored.state, "complete");
  assert.deepEqual(stored.data, detail);
  assert.deepEqual(stored.inputRefs, [bundle, ...results]);
});

test("red: a missing chunk transcript keeps the transcript partial and names the gap — never complete", async () => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  await h.publishResult(bundle, chunks[0]!, FIXTURE_TEXTS[0]!);
  await h.publishResult(bundle, chunks[2]!, FIXTURE_TEXTS[2]!);
  const result = await h.run(input(bundle), "req-s1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "refused") return;
  assert.equal(result.value.status, "partial");
  const detail: TranscriptData = result.value.detail;
  // The present chunks still assemble, verbatim and in order; the missing
  // chunk contributes no fabricated text.
  assert.equal(detail.text, "fixture transcript 0\n\nfixture transcript 2");
  assert.deepEqual(detail.segments.map(s => s.index), [0, 2]);
  // The gap names the exact lecture range left uncovered.
  assert.equal(detail.gaps.length, 1);
  assert.equal(detail.gaps[0]!.index, 1);
  assert.equal(detail.gaps[0]!.startSeconds, 30);
  assert.equal(detail.gaps[0]!.endSeconds, 60);
  assert.deepEqual(detail.gaps[0]!.chunk, chunks[1]);
  assert.match(detail.gaps[0]!.reason, /no stored chunk transcript/);
  // The usage total is unknown while a chunk is missing — never zero.
  assert.equal(detail.accountedUSD, null);
  const stored = await h.vault.readRevision(result.value.transcript);
  assert.equal(stored?.state, "partial");
});

test("an empty chunk transcript aborts complete assembly: the range is a gap and the transcript stays partial", async () => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  await h.publishResult(bundle, chunks[0]!, FIXTURE_TEXTS[0]!);
  await h.publishResult(bundle, chunks[1]!, { ...FIXTURE_TEXTS[1]!, text: "" });
  await h.publishResult(bundle, chunks[2]!, FIXTURE_TEXTS[2]!);
  const result = await h.run(input(bundle), "req-s1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "refused") return;
  assert.equal(result.value.status, "partial");
  assert.equal(result.value.detail.gaps.length, 1);
  assert.equal(result.value.detail.gaps[0]!.index, 1);
  assert.match(result.value.detail.gaps[0]!.reason, /empty/);
  assert.equal(result.value.detail.text, "fixture transcript 0\n\nfixture transcript 2");
});

test("a result stored for a stale chunk revision does not count — the chunk is a gap", async () => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  await h.publishResult(bundle, chunks[0]!, FIXTURE_TEXTS[0]!);
  const staleChunk: ArtifactRef = { ...chunks[1]!, revisionId: "stale-revision" };
  await h.publishResult(bundle, chunks[1]!, FIXTURE_TEXTS[1]!, staleChunk);
  await h.publishResult(bundle, chunks[2]!, FIXTURE_TEXTS[2]!);
  const result = await h.run(input(bundle), "req-s1");
  assert.equal(result.ok, true); if (!result.ok || result.value.status === "refused") return;
  assert.equal(result.value.status, "partial");
  assert.deepEqual(result.value.detail.gaps.map(g => g.index), [1]);
  assert.deepEqual(result.value.detail.segments.map(s => s.index), [0, 2]);
});

test("re-running the stitch over the same chunk results is a no-op returning the same transcript revision", async () => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  for (const fixture of FIXTURE_TEXTS) await h.publishResult(bundle, chunks[fixture.index]!, fixture);
  const first = await h.run(input(bundle), "req-s1");
  assert.equal(first.ok, true); if (!first.ok || first.value.status === "refused") return;
  const second = await h.run(input(bundle), "req-s2");
  assert.equal(second.ok, true); if (!second.ok || second.value.status === "refused") return;
  assert.deepEqual(second.value.transcript, first.value.transcript);
  assert.deepEqual(second.value.detail, first.value.detail);
  const head = await h.vault.readHeadEntry("tenant-a", first.value.transcript.artifactId);
  assert.equal(head?.sequence, 0); // the head never advanced: nothing was re-published
});

test("a bundle without extracted audio, or with no stored chunks, is refused", async () => {
  const h = setup();
  const publishBundle = async (data: MediaBundleData): Promise<ArtifactRef> => {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a",
      artifactId: `media-bundle/${COURSE}/${data.itemId}`, revisionId: contentHash };
    await h.vault.putArtifact({ schemaVersion: "1", ...ref, kind: "MediaBundle", courseKey: COURSE,
      observedAt: NOW, contentHash,
      provenance: { state: "derived", method: "fixture" }, state: "failed",
      producer: { pluginId: "media-download", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data });
    await h.vault.commitHead(ref, null);
    return ref;
  };
  const noAudio = await publishBundle({ itemId: "item-9", courseKey: COURSE, contentId: "SYNVID001",
    original: null, audio: null, failure: "staged bytes hash mismatch" });
  const refused1 = await h.run(input(noAudio), "req-s1");
  assert.equal(refused1.ok, true); if (!refused1.ok) return;
  assert.equal(refused1.value.status, "refused");
  const noChunks = await publishBundle({ itemId: "item-8", courseKey: COURSE, contentId: "SYNVID001",
    original: { objectKey: "k", sha256: "s", byteSize: 1, durationSeconds: null, formatName: null, probe: "capability_absent" },
    audio: { objectKey: "k", sha256: "s", byteSize: 1, durationSeconds: null, formatName: null,
      probe: "capability_absent", settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" },
      chunks: [] },
    failure: null });
  const refused2 = await h.run(input(noChunks), "req-s2");
  assert.equal(refused2.ok, true); if (!refused2.ok) return;
  assert.equal(refused2.value.status, "refused");
});

test("cross-tenant dispatch is denied and malformed inputs fail exact-shape validation", async () => {
  const h = setup();
  const { bundle } = await h.bundleWithChunks();
  const foreign: StitchTranscriptInput = { ...input(bundle), tenantId: "tenant-b",
    bundle: { ...bundle, tenantId: "tenant-b" } };
  const denied = await h.run(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  const good = input(bundle);
  assert.equal(isStitchTranscriptInput(good), true);
  assert.equal(isStitchTranscriptInput({ ...good, bundle: { ...bundle, tenantId: "tenant-b" } }), false);
  assert.equal(isStitchTranscriptInput({ ...good, extra: 1 }), false);
  const { runId: _dropped, ...missingRun } = good;
  assert.equal(isStitchTranscriptInput(missingRun), false);
  assert.equal(isStitchTranscriptInput({ ...good, bundle: { tenantId: "tenant-a", artifactId: "x" } }), false);
});
