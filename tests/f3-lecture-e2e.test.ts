import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { artifactRef, type Artifact, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader, RawItem } from "../packages/contracts/src/collection.js";
import type { GatewayResult } from "../packages/contracts/src/gateway.js";
import type { RuntimeSlice } from "../packages/contracts/src/runtime.js";
import type { SpeechPort, SpeechProfile } from "../packages/contracts/src/speech.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound } from "../packages/core/src/collection.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";
import { startRuntimeService } from "../packages/runtime/src/lifecycle.js";
import { composeMediaHostActions, mediaHostPorts, type MediaHostAction, type MediaPlan } from "../packages/runtime/src/media-host.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { partBroker, R2_MIN_PART_BYTES } from "../packages/vault/src/object-parts.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { LectureMediaPipeline, type MediaHostPort } from "../workers/gateway/src/lecture-pipeline.js";
import { mediaService } from "../workers/media/src/index.js";
import { partedBytes } from "../workers/media/src/media-bytes.js";
import { RULES, json } from "./canvas-raw.js";
import { FakeMultipartBucket } from "./fake-multipart-bucket.js";
import { fixture, NOW } from "./student-lectures-fixture.js";

// LV08 — one committed synthetic video item travels the whole F3 path across the real boundaries, locally:
// Canvas source → collectRound → observed original → LV02 driver → media Worker (resolve, transcribe, stitch) and
// runtime media host over HTTP (download, audio, frames) → GET /api/student/lectures. Fakes: the download host,
// the ffprobe/ffmpeg ports and the speech provider behind the real metered gate. No network, no paid call.
const PROFILE: SpeechProfile = { id: "synthetic-profile", provider: "openai", model: "synthetic-model", evaluated: true,
  diarization: true, wordTimestamps: true, cleanedText: true, pricingRevision: "synthetic-2026-12-14" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/contents99/ssu9999999/SYNVID001/contents/media_files/thumbnail.jpg">`;
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

// U60: `durationSeconds` sets the lecture length (600 s chunks); `speak` gives a chunk's text (empty = the provider heard nothing).
async function journey(t: { after(fn: () => Promise<void>): void },
  { durationSeconds = 30, speak = () => "Synthetic lecture words." }: { durationSeconds?: number; speak?: (index: number) => string } = {}) {
  const f = await fixture();
  const owner = f.owner, authority = { ...owner, sessionDigest: "a".repeat(64), generation: 1 };
  const target: CourseTarget = { tenantId: owner.tenantId, courseKey: f.courseId, sourceId: "source01", service: "canvas" };
  // Collection: the real Canvas source and store commit the video item; the collector then observes it as an original.
  const header: ItemHeader = { itemId: "video-1", modifiedAt: NOW, kind: "video" };
  const fetch: CanvasFetchPort = { fetchPage: async () => json({ items: [header], nextCursor: null }),
    fetchBody: async () => json({ ...header, title: "Week 1 lecture", body: VIDEO_BODY, sourceLocator: "canvas:synthetic/video-1", attachments: [] }) };
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-1", day: NOW.slice(0, 10), targetCourses: [target] },
    { source: createCanvasSource(fetch, RULES), now: () => NOW, release: "synthetic", artifactNamespace: await collectionNamespace(owner),
      store: new PersistentCollectionStore(f.objects, owner, [target], { requestLimit: 10, current: async () => true }),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  const itemRef = snapshot.data.results[0]!.snapshot.newRevisionRefs[0]!;
  await f.originals.observe(owner, (await f.vault.readRevision(itemRef)) as Artifact<RawItem>, async () => true);
  const receipt: StudentCollectionResult = { roundId: "round-1", sequence: 1, snapshotRef: artifactRef(snapshot),
    status: snapshot.data.status, courses: [{ courseKey: f.courseId, status: "collected" }] };

  // Media Worker: the deployed composition over the same vault, with metered speech behind the real gate.
  const { sql, close } = nodeSqlitePort(); t.after(async () => close());
  const speechCalls: number[] = [];
  const inner: SpeechPort = { async transcribe(chunk) {
    speechCalls.push(chunk.index);
    const text = speak(chunk.index);
    return { chunk, text, words: text ? [{ text: "Synthetic", start: 0, end: 1 }] : [],
      accountedUSD: 0.001, providerRequestId: `synthetic-${chunk.index}` };
  } };
  const meter = new SqlitePaidCounter(sql, owner.tenantId, () => NOW.slice(0, 10), { capUSD: 5 * Math.ceil(durationSeconds / 30) });
  const mediaEnv = { OBJECTS: f.objects, AUDIT: f.audit, SPEECH: guardedSpeechPort(inner, meter, [{ profile: PROFILE, upperUSDPerSecond: 0.01 }]) };
  const mediaCalls: string[] = [];
  const media = { async fetch(request: Request) {
    mediaCalls.push((await request.clone().json() as { actionId: string }).actionId);
    return mediaService.fetch(request, mediaEnv);
  } };

  // Runtime media host: the real BA04.1 service with LV04 ports, media bytes in parts, fake commands.
  const scratchDir = await mkdtemp(join(tmpdir(), "lv08-")); t.after(() => rm(scratchDir, { recursive: true, force: true }));
  const bucket = new FakeMultipartBucket(), original = randomBytes(32 * 1024), downloads: string[] = [];
  const actions = composeMediaHostActions({ sandbox: { scratchDir, allowedHosts: [] }, objects: f.objects, now: () => NOW, release: "synthetic",
    bytes: partedBytes(partBroker(bucket, { partBytes: R2_MIN_PART_BYTES, requestBodyLimitBytes: 8 * 1024 * 1024 })(owner.tenantId), R2_MIN_PART_BYTES),
    commands: {
      download: { download: async (url, dest) => { downloads.push(url); await writeFile(dest, original); } },
      probe: { probeFile: async path => sha(await readFile(path)) === sha(original)
        ? { status: "ok", durationSeconds, formatName: "mp4" } : { status: "unreadable", reason: "not the original" } },
      audio: { extract: async (_i, o) => { await writeFile(o, "synthetic mp3"); return { status: "ok" }; },
        extractChunk: async (_i, o, start) => { await writeFile(o, `chunk ${start}`); return { status: "ok" }; } },
      audioProbe: { probeAudio: async () => ({ status: "ok", durationSeconds, channels: 1, sampleRateHz: 16000, formatName: "mp3" }) },
      frames: { capture: async (_i, o) => { await writeFile(o, PNG); return { status: "ok" }; } },
    } });
  const plans = new Map<string, MediaPlan>(), results = new Map<string, GatewayResult<unknown>>();
  const ports = mediaHostPorts({ actions, audit: f.audit, now: () => NOW, verify: async ({ requested }) => requested,
    plans: { read: async s => plans.get(s.attemptId) ?? null, complete: async (s, r) => { results.set(s.attemptId, r); } } });
  const service = await startRuntimeService({ host: "127.0.0.1", port: 0, ports }); t.after(() => service.close());
  // The gateway-side host adapter (LV05 builds the production one over BA13): issue a plan, admit its slice, read the result.
  let attempts = 0;
  const host: MediaHostPort = { async fetch(request) {
    const { actionId, input } = await request.json() as { actionId: MediaHostAction; input: unknown };
    const attemptId = `attempt-${++attempts}`;
    plans.set(attemptId, { tenantId: owner.tenantId, userId: owner.userId, attemptId, actionId, input });
    const slice: RuntimeSlice = { tenantId: owner.tenantId, userId: owner.userId, taskId: "lecture-video-1", service: "lms", attemptId,
      leaseId: "lease-1", checkpointRef: null, deadline: "2099-01-01T00:00:00Z", remainingActions: 0, remainingDecisionCalls: 0 };
    const admitted = await globalThis.fetch(`${service.url}/runtime/slices`, { method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer synthetic" }, body: JSON.stringify({ operation: "admit", slice }) });
    if (admitted.status !== 202) return Response.json({ ok: false, code: "not_admitted" }, { status: 409 });
    await ports.settled(attemptId);
    return Response.json(results.get(attemptId));
  } };
  // LV10: the timetable lists the course, so its video may be advanced
  const overview = { async readOverview() { return { ...owner, status: "ready", updatedAt: null,
    courses: [{ id: f.courseId, name: "합성 과목", schedule: null, room: null }] }; } };
  const pipeline = new LectureMediaPipeline(f.objects, media, async () => receipt, { host, speechProfile: async () => PROFILE, overview });
  return { f, owner, authority, receipt, itemRef, pipeline, host, mediaCalls, speechCalls, downloads, bucket };
}

const readback = async (j: Awaited<ReturnType<typeof journey>>) => {
  const response = await j.f.send();
  assert.equal(response.status, 200);
  return await response.json() as { status: string; lectures: { status: string; transcriptRef: ArtifactRef | null;
    gaps: { index: number; startSeconds: number; endSeconds: number }[];
    segments: { text: string; startSeconds: number; endSeconds: number }[]; highlights: { candidateId: string; playbackSeconds: number }[]; highlightStatus: string }[] };
};

test("a committed video item travels resolve → stitch → readback, and a second run duplicates nothing", async t => {
  const j = await journey(t);
  assert.equal((await readback(j)).lectures.length, 0, "nothing to read before the pipeline runs");
  await j.pipeline.run(j.authority, async () => {}, j.receipt);
  const cursor = await j.pipeline.read(j.owner, j.itemRef);
  assert.deepEqual([cursor?.step, cursor?.state], ["stitch", "completed"]);
  assert.deepEqual(j.mediaCalls, ["media-resolve.resolve", "media-transcribe.transcribe", "media-stitch.stitch"]);
  assert.deepEqual(j.downloads, ["https://ssuin-object.commonscdn.com/ssu-contents/contents99/ssu9999999/SYNVID001/contents/media_files/mobile/ssmovie.mp4"]);
  assert.deepEqual(j.speechCalls, [0], "one 30 s chunk, transcribed once through the metered gate");
  const page = await readback(j);
  assert.equal(page.lectures.length, 1);
  assert.equal(page.lectures[0]!.status, "complete");
  assert.deepEqual(page.lectures[0]!.segments.map(s => [s.startSeconds, s.endSeconds, s.text]), [[0, 30, "Synthetic lecture words."]]);

  // Committed vault artifacts and the cursor; queue bookkeeping (pending/completed/recovery markers) is not an artifact.
  const keys = async () => (await j.f.objects.list("")).filter(k => /^(head|manifest|obj)\//.test(k) || k.includes("/cursor/")).sort();
  const before = await keys(), stored = j.bucket.objects.size, cursorBefore = await j.pipeline.read(j.owner, j.itemRef);
  await j.pipeline.run(j.authority, async () => {}, j.receipt);
  await j.pipeline.run(j.authority, async () => {});
  assert.deepEqual(await keys(), before, "a second run commits no new artifact");
  assert.deepEqual(await j.pipeline.read(j.owner, j.itemRef), cursorBefore, "and leaves the completed cursor as it was");
  assert.equal(j.bucket.objects.size, stored, "and stages no new media bytes");
  assert.deepEqual(j.speechCalls, [0], "and buys no second transcription");
});

test("frames captured for an explicit selection are read back with their transcript span", async t => {
  const j = await journey(t);
  await j.pipeline.run(j.authority, async () => {}, j.receipt);
  const lecture = (await readback(j)).lectures[0]!;
  const cursor = (await j.pipeline.read(j.owner, j.itemRef))!;
  const bundleHead = await j.f.vault.readHead(j.owner.tenantId, `media-bundle/${j.f.courseId}/video-1`);
  const transcript = lecture.transcriptRef!;
  const captured = await j.host.fetch(new Request("https://host.internal/actions", { method: "POST", body: JSON.stringify({
    actionId: "media-highlights.capture", input: { ...j.owner, runId: cursor.runId, bundle: artifactRef(bundleHead!), transcript,
      selected: [{ candidate: { id: "moment-1", startSeconds: 5, endSeconds: 10,
        transcriptRef: { ...transcript, anchor: { kind: "time", startSeconds: 5, endSeconds: 10 } }, signals: [] },
        playbackSeconds: 6, selectionReason: "explicit synthetic selection" }] } }) }));
  const result = await captured.json() as { ok: boolean; value: { status: string } };
  assert.equal(result.value?.status, "captured");
  const after = (await readback(j)).lectures[0]!;
  assert.equal(after.highlightStatus, "ready");
  assert.deepEqual(after.highlights.map(h => [h.candidateId, h.playbackSeconds]), [["moment-1", 6]]);
});

test("U60: a chunk that stays empty past its retry limit is stitched as a partial transcript with its gap, not processing forever", async t => {
  // The transcribe pass paces chunks (3 s) and backs off after a failure (30 s); this test skips that waiting only.
  const wait = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", ((fn: () => void, ms?: number, ...rest: unknown[]) =>
    wait(fn, ms !== undefined && ms >= 3000 ? 0 : ms, ...rest)) as typeof setTimeout);
  // 1500 s → chunks 0–600, 600–1200, 1200–1500; the middle chunk always comes back empty.
  const j = await journey(t, { durationSeconds: 1500, speak: index => index === 1 ? "" : "Synthetic lecture words." });
  await j.pipeline.run(j.authority, async () => {}, j.receipt);
  for (let run = 0; run < 3 && (await j.pipeline.read(j.owner, j.itemRef))?.state !== "completed"; run++)
    await j.pipeline.run(j.authority, async () => {});
  const cursor = await j.pipeline.read(j.owner, j.itemRef);
  assert.deepEqual([cursor?.step, cursor?.state], ["stitch", "completed"], "the lecture moves on to stitch once chunk 1 is terminal");
  assert.deepEqual(j.speechCalls.filter(index => index === 1).length, 2, "the empty chunk is tried exactly up to its limit");
  assert.deepEqual(j.speechCalls.filter(index => index !== 1), [0, 2], "the good chunks are bought once");
  const lecture = (await readback(j)).lectures[0]!;
  assert.equal(lecture.status, "partial");
  assert.deepEqual(lecture.gaps.map(g => [g.index, g.startSeconds, g.endSeconds]), [[1, 600, 1200]]);
  assert.deepEqual(lecture.segments.map(s => [s.startSeconds, s.endSeconds]), [[0, 600], [1200, 1500]]);
  const calls = j.mediaCalls.length;
  await j.pipeline.run(j.authority, async () => {});
  assert.equal(j.mediaCalls.length, calls, "a finished partial lecture sends nothing more");
});

test("U76: one run sends a retryable empty chunk once; its retry waits for the next run", async t => {
  const wait = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", ((fn: () => void, ms?: number, ...rest: unknown[]) =>
    wait(fn, ms !== undefined && ms >= 3000 ? 0 : ms, ...rest)) as typeof setTimeout);
  const j = await journey(t, { durationSeconds: 1500, speak: index => index === 1 ? "" : "Synthetic lecture words." });
  await j.pipeline.run(j.authority, async () => {}, j.receipt);
  assert.equal(j.mediaCalls.filter(c => c === "media-transcribe.transcribe").length, 1, "the drain and the resume walk are one visit");
  assert.deepEqual(j.speechCalls, [0, 1, 2], "each chunk is sent once in the first run");
  const state = async () => { const c = await j.pipeline.read(j.owner, j.itemRef); return [c?.step, c?.state]; };
  assert.deepEqual(await state(), ["transcribe", "running"]);
  await j.pipeline.run(j.authority, async () => {});
  assert.deepEqual(j.speechCalls, [0, 1, 2, 1], "the next run retries only the empty chunk");
  assert.deepEqual(await state(), ["stitch", "completed"]);
});
