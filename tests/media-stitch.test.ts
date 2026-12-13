import test from "node:test";
import assert from "node:assert/strict";
import { expectNotStatus, expectOk, expectStatus } from "./expect.js";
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
import { NoticeDigestStore } from "../workers/digest/src/notice-digest.js";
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
  // The lineage U35/U36 store above a bundle: collected item → resolution
  // → download prepare, each naming its parent in inputRefs. `occurredAt`
  // is the collected item's own recorded occurrence time, when it has one.
  const publishLineage = async (occurredAt: string | null): Promise<{ item: ArtifactRef; prepare: ArtifactRef }> => {
    const link = (artifactId: string, kind: string, inputRefs: ArtifactRef[], data: unknown,
      extra: Partial<Artifact<unknown>> = {}): Promise<ArtifactRef> =>
      publish({ schemaVersion: "1", tenantId: "tenant-a", artifactId, revisionId: `rev-${kind}`, kind,
        courseKey: COURSE, observedAt: NOW, contentHash: `rev-${kind}`,
        provenance: { state: "derived", method: "fixture" }, state: "complete",
        producer: { pluginId: "fixture", version: "0.1.0", runId: "fixture", release: "test" },
        inputRefs, evidenceRefs: [], data, ...extra });
    // modifiedAt is deliberately a different day: it must never be read as the lecture's time.
    const item = await link("raw/src/item-1", "RawItem", [], { itemId: "item-1", modifiedAt: "2026-11-27T09:00:00+09:00",
      kind: "video", tenantId: "tenant-a", sourceId: "src", courseKey: COURSE, body: "fixture", title: "fixture",
      sourceLocator: "fixture://item-1", bodyFetched: true, attachments: [] },
      { provenance: { state: "original", sourceLocator: "fixture://item-1" },
        ...(occurredAt ? { sourceOccurredAt: occurredAt } : {}) });
    const resolution = await link(`video-resolution/${COURSE}/item-1`, "VideoResolution", [item], {});
    const prepare = await link(`download-prepare/${COURSE}/item-1`, "DownloadPrepare", [resolution], {});
    return { item, prepare };
  };
  // A U37-shaped bundle: verified original + extracted audio with chunks.
  const bundleWithChunks = async (parent?: ArtifactRef, ranges: readonly { index: number; startSeconds: number; endSeconds: number }[] = RANGES):
  Promise<{ bundle: ArtifactRef; chunks: readonly ArtifactRef[] }> => {
    const chunkRefs: ArtifactRef[] = [];
    for (const range of ranges) {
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
        chunks: ranges.map((range, i) => ({ index: range.index, startSeconds: range.startSeconds,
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
      inputRefs: parent ? [parent] : [], evidenceRefs: [], data });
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
  const digest = new NoticeDigestStore({ vault, now: () => NOW, release: "test" });
  return { vault, records, run, bundleWithChunks, publishLineage, publishResult, digest };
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
  expectOk(result); expectNotStatus(result.value, "refused");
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
  // A word that lines up with the chunk text also carries its character span.
  assert.deepEqual(detail.segments[0]!.words, [{ text: "fixture", start: 0, end: 0.5, span: { start: 0, end: 7 } }]);
  assert.deepEqual(detail.completeness, { expected: 3, present: [0, 1, 2], missing: [] });
  assert.deepEqual(detail.wordTimeFlags, []);
  // This fixture bundle has no lineage to a collected item: no occurrence time is invented.
  assert.equal(detail.occurrence, null);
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
  expectOk(result); expectNotStatus(result.value, "refused");
  assert.equal(result.value.status, "partial");
  const detail: TranscriptData = result.value.detail;
  // The present chunks still assemble, verbatim and in order; the missing
  // chunk contributes no fabricated text.
  assert.equal(detail.text, "fixture transcript 0\n\nfixture transcript 2");
  assert.deepEqual(detail.segments.map(s => s.index), [0, 2]);
  assert.deepEqual(detail.completeness, { expected: 3, present: [0, 2], missing: [1] });
  // A consumer sees the difference: the digest of a partial transcript is itself partial.
  const digested = await h.digest.extract({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", source: result.value.transcript });
  expectStatus(digested, "extracted");
  assert.equal(digested.detail.sourceStatus, "partial");
  assert.equal((await h.vault.readRevision(digested.digest))?.state, "partial");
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
  expectOk(result); expectNotStatus(result.value, "refused");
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
  expectOk(result); expectNotStatus(result.value, "refused");
  assert.equal(result.value.status, "partial");
  assert.deepEqual(result.value.detail.gaps.map(g => g.index), [1]);
  assert.deepEqual(result.value.detail.segments.map(s => s.index), [0, 2]);
});

test("re-running a complete stitch reuses its timestamp index without reading chunk transcript bodies", async t => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  for (const fixture of FIXTURE_TEXTS) await h.publishResult(bundle, chunks[fixture.index]!, fixture);
  const first = await h.run(input(bundle), "req-s1");
  expectOk(first); expectNotStatus(first.value, "refused");
  const get = h.vault.readHeadEntry.bind(h.vault);
  t.mock.method(h.vault, "readHeadEntry", (tenant: string, id: string) => {
    assert.ok(!id.startsWith("chunk-transcript/"), "chunk result body read on warm stitch");
    return get(tenant, id);
  });
  const revision = h.vault.readRevision.bind(h.vault);
  t.mock.method(h.vault, "readRevision", (ref: ArtifactRef) => {
    assert.ok(!ref.artifactId.startsWith("chunk-transcript/"), "chunk result revision read on warm stitch");
    return revision(ref);
  });
  const second = await h.run(input(bundle), "req-s2");
  expectOk(second); expectNotStatus(second.value, "refused");
  assert.deepEqual(second.value.transcript, first.value.transcript);
  assert.deepEqual(second.value.detail, first.value.detail);
  const head = await h.vault.readHeadEntry("tenant-a", first.value.transcript.artifactId);
  assert.equal(head?.sequence, 0); // the head never advanced: nothing was re-published
});

test("a withdrawn audio chunk invalidates its previously complete transcript", async () => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  for (const fixture of FIXTURE_TEXTS) await h.publishResult(bundle, chunks[fixture.index]!, fixture);
  const first = await h.run(input(bundle), "first");
  expectOk(first); expectNotStatus(first.value, "refused"); assert.equal(first.value.status, "complete");
  await h.vault.deleteHead(chunks[1]!.tenantId, chunks[1]!.artifactId);
  const after = await h.run(input(bundle), "after");
  expectOk(after); expectNotStatus(after.value, "refused"); assert.equal(after.value.status, "partial");
  assert.deepEqual(after.value.detail.completeness.missing, [1]);
  assert.equal(after.value.detail.accountedUSD, null);
});

test("a revised result rebuilds the index and a withdrawn occurrence is removed", async () => {
  const h = setup();
  const { item, prepare } = await h.publishLineage("2026-11-23T10:00:00+09:00");
  const { bundle, chunks } = await h.bundleWithChunks(prepare);
  const [firstResult] = await Promise.all(FIXTURE_TEXTS.map(f => h.publishResult(bundle, chunks[f.index]!, f)));
  const first = await h.run(input(bundle), "first");
  expectOk(first); expectNotStatus(first.value, "refused"); assert.equal(first.value.status, "complete");
  const original = await h.vault.readRevision(firstResult!) as Artifact<ChunkTranscriptData>;
  const data = { ...original.data, words: [{ text: "fixture", start: 2, end: 3 }] };
  const revisionId = await hashValue(data);
  const revised = await h.vault.putArtifact({ ...original, revisionId, contentHash: revisionId, data });
  await h.vault.commitHead(revised, original.revisionId);
  const next = await h.run(input(bundle), "revised");
  expectOk(next); expectNotStatus(next.value, "refused"); assert.equal(next.value.status, "complete");
  assert.notDeepEqual(next.value.transcript, first.value.transcript);
  assert.equal(next.value.detail.segments[0]?.words[0]?.start, 2);
  await h.vault.deleteHead(item.tenantId, item.artifactId);
  const withdrawn = await h.run(input(bundle), "withdrawn");
  expectOk(withdrawn); expectNotStatus(withdrawn.value, "refused"); assert.equal(withdrawn.value.status, "complete");
  assert.equal(withdrawn.value.detail.occurrence, null);
  assert.notDeepEqual(withdrawn.value.transcript, next.value.transcript);
});

test("a result withdrawn during assembly prevents the obsolete transcript from becoming head", async t => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  for (const fixture of FIXTURE_TEXTS) await h.publishResult(bundle, chunks[fixture.index]!, fixture);
  const put = h.vault.putArtifact.bind(h.vault);
  t.mock.method(h.vault, "putArtifact", async (artifact: Artifact<unknown>) => {
    if (artifact.kind === "Transcript") await h.vault.deleteHead(bundle.tenantId, resultArtifactId(1));
    return put(artifact);
  });
  const first = await h.run(input(bundle), "racing");
  expectOk(first); expectStatus(first.value, "refused");
  assert.equal(await h.vault.readHead(bundle.tenantId, `transcript/${COURSE}/item-1`), null);
  const retry = await h.run(input(bundle), "retry");
  expectOk(retry); expectNotStatus(retry.value, "refused"); assert.equal(retry.value.status, "partial");
  assert.deepEqual(retry.value.detail.completeness.missing, [1]);
});

test("a chunk withdrawal during transcript commit leaves the visible head without stale text", async t => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  for (const fixture of FIXTURE_TEXTS) await h.publishResult(bundle, chunks[fixture.index]!, fixture);
  const commit = h.vault.commitHead.bind(h.vault);
  t.mock.method(h.vault, "commitHead", async (ref: ArtifactRef, parent: string | null) => {
    if (!parent && ref.artifactId.startsWith("transcript/")) await h.vault.deleteHead(bundle.tenantId, resultArtifactId(0));
    return commit(ref, parent);
  });
  const racing = await h.run(input(bundle), "racing");
  expectOk(racing); expectStatus(racing.value, "refused");
  const visible = await h.vault.readHead(bundle.tenantId, `transcript/${COURSE}/item-1`);
  assert.equal(visible?.state, "partial");
  assert.equal((visible?.data as TranscriptData).text, "");
  const retry = await h.run(input(bundle), "retry");
  expectOk(retry); expectNotStatus(retry.value, "refused");
  assert.deepEqual(retry.value.detail.completeness.missing, [0]);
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
  expectOk(refused1);
  assert.equal(refused1.value.status, "refused");
  const noChunks = await publishBundle({ itemId: "item-8", courseKey: COURSE, contentId: "SYNVID001",
    original: { objectKey: "k", sha256: "s", byteSize: 1, durationSeconds: null, formatName: null, probe: "capability_absent" },
    audio: { objectKey: "k", sha256: "s", byteSize: 1, durationSeconds: null, formatName: null,
      probe: "capability_absent", settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" },
      chunks: [] },
    failure: null });
  const refused2 = await h.run(input(noChunks), "req-s2");
  expectOk(refused2);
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

// The lecture was given on Monday 2026-11-23 (KST); the stitch runs on the 29th (NOW).
const SPOKEN: FixtureChunk = { index: 0, text: "과제는 내일까지 제출하세요.", words: [
  { text: "과제는", start: 1, end: 1.5 }, { text: "내일까지", start: 2, end: 2.6 }, { text: "제출하세요.", start: 2.7, end: 3.2 }] };
async function stitchAndDigest(occurredAt: string | null) {
  const h = setup();
  const { item, prepare } = await h.publishLineage(occurredAt);
  const { bundle, chunks } = await h.bundleWithChunks(prepare);
  for (const fixture of [SPOKEN, FIXTURE_TEXTS[1]!, FIXTURE_TEXTS[2]!]) await h.publishResult(bundle, chunks[fixture.index]!, fixture);
  const result = await h.run(input(bundle), "req-o1");
  expectOk(result); expectNotStatus(result.value, "refused");
  assert.equal(result.value.status, "complete");
  const stored = await h.vault.readRevision(result.value.transcript);
  const digested = await h.digest.extract({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", source: result.value.transcript });
  expectStatus(digested, "extracted");
  const evidence = (await h.vault.readRevision(digested.digest))!.evidenceRefs;
  return { item, detail: result.value.detail, stored, digest: digested.detail, evidence };
}

test("end to end: 내일까지 제출 in a lecture given on a known date resolves to that date + 1 day, anchored to the spoken word", async () => {
  const occurredAt = "2026-11-23T10:00:00+09:00";
  const { item, detail, stored, digest, evidence } = await stitchAndDigest(occurredAt);
  // The occurrence time is the collected item's own, traceable to its exact revision.
  assert.equal(stored?.sourceOccurredAt, occurredAt);
  assert.deepEqual(detail.occurrence, { occurredAt, basis: "item-source-occurred-at", item });
  assert.equal(digest.referenceBasis, "source-occurred-at");
  assert.equal(digest.sourceStatus, "complete");
  assert.deepEqual(digest.candidates.map(c => [c.text, c.status, c.basis, c.date]),
    [["내일", "resolved", "relative", "2026-11-24"]]);
  // The time anchor is the word containing the phrase (2–2.6 s), not the whole chunk [0, 30).
  assert.deepEqual(evidence.filter(r => r.anchor.kind === "time").map(r => r.anchor),
    [{ kind: "time", startSeconds: 2, endSeconds: 2.6 }]);
});

test("end to end: without a recorded occurrence time the same transcript leaves 내일 unresolved — never the edit or stitch time", async () => {
  const { detail, stored, digest } = await stitchAndDigest(null);
  assert.equal(stored?.sourceOccurredAt, undefined);
  assert.equal(detail.occurrence, null);
  assert.equal(digest.referenceBasis, "observed-at");
  assert.deepEqual(digest.candidates.map(c => [c.text, c.status, c.date]), [["내일", "unresolved", null]]);
  assert.match(digest.candidates[0]!.reason ?? "", /occurrence time/);
});

test("word times outside their chunk are clamped or left out, counted, and the index stays monotonic", async () => {
  const h = setup();
  const { bundle, chunks } = await h.bundleWithChunks();
  await h.publishResult(bundle, chunks[0]!, FIXTURE_TEXTS[0]!);
  await h.publishResult(bundle, chunks[1]!, FIXTURE_TEXTS[1]!);
  // Chunk 2 covers [60, 61.5): relative times must lie in [0, 1.5].
  await h.publishResult(bundle, chunks[2]!, { index: 2, text: "fixture transcript 2", words: [
    { text: "before", start: -2, end: -1 },       // wholly before the chunk: left out
    { text: "edge", start: -0.2, end: 0.3 },      // straddles the start: clamped
    { text: "inside", start: 0.5, end: 0.9 },
    { text: "backwards", start: 0.4, end: 0.6 },  // starts before the previous word: left out
    { text: "far", start: 45, end: 50 },          // wholly past the chunk end: left out
    { text: "tail", start: 1.2, end: 2 },         // straddles the end: clamped
  ] });
  const result = await h.run(input(bundle), "req-b1");
  expectOk(result); expectNotStatus(result.value, "refused");
  assert.equal(result.value.status, "complete");
  const detail = result.value.detail;
  assert.deepEqual(detail.segments[2]!.words.map(w => [w.text, w.start, w.end]),
    [["edge", 60, 60.3], ["inside", 60.5, 60.9], ["tail", 61.2, 61.5]]);
  assert.deepEqual(detail.wordTimeFlags, [{ index: 2, clamped: 2, rejected: 3 }]);
  assert.equal(detail.text.endsWith("fixture transcript 2"), true); // the verbatim text is untouched
  let last = 0;
  for (const segment of detail.segments) for (const word of segment.words) {
    assert.ok(word.start >= last && word.end >= word.start, `non-monotonic word ${word.text}`);
    assert.ok(word.start >= segment.startSeconds && word.end <= segment.endSeconds, `word outside its chunk: ${word.text}`);
    last = word.start;
  }
});

test("a bundle whose chunk ranges overlap or run backwards is refused — no index is built over it", async () => {
  const h = setup();
  const { bundle } = await h.bundleWithChunks(undefined,
    [{ index: 0, startSeconds: 0, endSeconds: 30 }, { index: 1, startSeconds: 20, endSeconds: 50 }]);
  const result = await h.run(input(bundle), "req-r1");
  expectOk(result); expectStatus(result.value, "refused");
  assert.match(result.value.reason, /chunk ranges/);
});
