import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound } from "../packages/core/src/collection.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { LectureMediaPipeline, type MediaHostPort } from "../workers/gateway/src/lecture-pipeline.js";
import { mediaService } from "../workers/media/src/index.js";
import { RULES, json } from "./canvas-raw.js";

// LV02 — the gateway lecture pipeline driver. The collection path, the queue and media
// resolution are real; the runtime host and the paid steps are scripted fakes. Synthetic only.
const owner = { tenantId: "synthetic", userId: "student" };
const authority = { ...owner, sessionDigest: "a".repeat(64), generation: 1 };
const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2099-1/SYN-101/01", sourceId: "canvas/syn-101", service: "canvas" };
const day = "2099-03-02", now = () => day + "T00:00:00Z";
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/contents99/ssu9999999/SYNVID001/contents/media_files/thumbnail.jpg">`;
const authorize = async () => {};

async function collect(objects: MemoryObjectStore): Promise<{ receipt: StudentCollectionResult; video: ArtifactRef }> {
  const headers: ItemHeader[] = [{ itemId: "video-1", modifiedAt: now(), kind: "video" }, { itemId: "notice-1", modifiedAt: now(), kind: "notice" }];
  const fetch: CanvasFetchPort = {
    fetchPage: async () => json({ items: headers, nextCursor: null }),
    fetchBody: async (_t, h) => json({ ...h, title: h.itemId, body: h.kind === "video" ? VIDEO_BODY : "Synthetic notice",
      sourceLocator: `canvas:synthetic/${h.itemId}`, attachments: [] }),
  };
  const namespace = await collectionNamespace(owner);
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-1", day, targetCourses: [target] },
    { source: createCanvasSource(fetch, RULES), now, release: "synthetic", artifactNamespace: namespace,
      store: new PersistentCollectionStore(objects, owner, [target], { requestLimit: 10, current: async () => true }),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  const video = snapshot.data.results[0]!.snapshot.newRevisionRefs.find(r => r.artifactId.endsWith("/video-1"))!;
  return { video, receipt: { roundId: "round-1", sequence: 1, snapshotRef: artifactRef(snapshot), status: snapshot.data.status,
    courses: [{ courseKey: target.courseKey, status: "collected" }] } };
}

const audit = { async record() { return null; }, async complete() {} };
type Envelope = { actionId: string; input: Record<string, unknown> };
// The real media Worker for resolve; scripted outcomes for the steps a test names.
function mediaBinding(objects: MemoryObjectStore, scripted: Record<string, (e: Envelope) => object> = {}) {
  const calls: string[] = [];
  return { calls, binding: { async fetch(request: Request) {
    const envelope = await request.clone().json() as Envelope;
    calls.push(envelope.actionId);
    const script = scripted[envelope.actionId];
    if (script) return Response.json({ ok: true, value: script(envelope) });
    return mediaService.fetch(request, { OBJECTS: objects, AUDIT: audit });
  } } };
}
// LV10: the student's timetable lists the synthetic course, so its video may be advanced.
const overview = { async readOverview() { return { ...owner, status: "ready", updatedAt: null,
  courses: [{ id: target.courseKey, name: "합성 과목", schedule: null, room: null }] }; } };
const ref = (artifactId: string): ArtifactRef => ({ tenantId: owner.tenantId, artifactId, revisionId: "r-" + artifactId });

test("a collected video item resolves for real and stops at the unbound runtime host; other items start nothing", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const media = mediaBinding(objects);
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { overview });
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual(media.calls, ["media-resolve.resolve"], "only the video item reaches media, once");
  const cursor = await pipeline.read(owner, video);
  assert.equal(cursor?.step, "download.prepare");
  assert.equal(cursor?.state, "blocked_source");
  assert.equal(cursor?.reason, "runtime host not bound");
  assert.match(cursor!.input.artifactId, /^video-resolution\//, "the next step's input is the stored resolution");
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual(media.calls, ["media-resolve.resolve"], "a replay dispatches nothing new");
});

test("with a host bound, the cursor walks every step to the stitched transcript", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const hostCalls: string[] = [];
  const outputs: Record<string, object> = {
    "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
    "media-download.complete": { status: "completed", bundle: ref("bundle-1") },
    "media-audio.extract": { status: "extracted", bundle: ref("bundle-2") },
  };
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    hostCalls.push(actionId);
    return Response.json({ ok: true, value: outputs[actionId] });
  } };
  const seen: Record<string, unknown>[] = [];
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": e => { seen.push(e.input); return { status: "completed", bundle: ref("bundle-3"), chunks: [], accountedUSD: 0 }; },
    "media-stitch.stitch": e => { seen.push(e.input); return { status: "complete", transcript: ref("transcript") }; },
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt,
    { host, speechProfile: async () => ({ id: "synthetic-profile" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual(hostCalls, ["media-download.prepare", "media-download.complete", "media-audio.extract"]);
  assert.deepEqual(media.calls, ["media-resolve.resolve", "media-transcribe.transcribe", "media-stitch.stitch"]);
  assert.deepEqual(seen.map(input => (input.bundle as ArtifactRef).artifactId), ["bundle-2", "bundle-3"], "each step consumes the previous output");
  const cursor = await pipeline.read(owner, video);
  assert.deepEqual([cursor?.step, cursor?.state, cursor?.input.artifactId], ["stitch", "completed", "transcript"]);
});

test("a budget wait maps to the OR05 waiting_budget state and resumes on a later run", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  let budget = false;
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    const value = { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId];
    return Response.json({ ok: true, value });
  } };
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": () => budget ? { status: "completed", bundle: ref("bundle") }
      : { status: "waiting_budget", bundle: ref("bundle"), chunks: [], accountedUSD: 0, reason: "daily cap reached" },
    "media-stitch.stitch": () => ({ status: "complete", transcript: ref("transcript") }),
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { host, speechProfile: async () => ({ id: "p" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  const waiting = await pipeline.read(owner, video);
  assert.deepEqual([waiting?.step, waiting?.state, waiting?.reason], ["transcribe", "waiting_budget", "waiting_budget: daily cap reached"]);
  budget = true;
  await pipeline.run(authority, authorize);
  // LV02.2: a resumed cursor walks on as far as it can in one visit, like a freshly drained one.
  assert.equal((await pipeline.read(owner, video))?.state, "completed", "the next run resumes transcription and reaches the stitched transcript");
});

test("an unbound media action blocks instead of failing, and a refused dispatch fails", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const unbound = { fetch: async () => Response.json({ ok: false, code: "worker_unavailable" }, { status: 503 }) };
  const pipeline = new LectureMediaPipeline(objects, unbound, async () => receipt, { overview });
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual([(await pipeline.read(owner, video))?.state, (await pipeline.read(owner, video))?.reason],
    ["blocked_source", "media-resolve.resolve: worker_unavailable"]);
  const objects2 = new MemoryObjectStore();
  const second = await collect(objects2);
  const refused = { fetch: async () => Response.json({ ok: false, code: "forbidden" }, { status: 403 }) };
  await new LectureMediaPipeline(objects2, refused, async () => second.receipt, { overview }).run(authority, authorize, second.receipt);
  assert.equal((await new LectureMediaPipeline(objects2, refused, async () => null).read(owner, second.video))?.state, "failed");
});

// U60: a transcribe pass whose unfinished chunks are all terminal moves on to stitch; one that can still retry keeps running.
for (const exhausted of [true, false]) test(`a partial transcribe pass ${exhausted ? "with every unfinished chunk terminal is stitched as a partial transcript" : "that can still retry keeps the step running"}`, async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    return Response.json({ ok: true, value: { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId] });
  } };
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": () => ({ status: "partial", bundle: ref("bundle"), accountedUSD: 0, ...(exhausted ? { exhausted: true } : {}),
      chunks: [{ index: 0, status: "completed", result: ref("r0"), accountedUSD: 0, reason: null },
        { index: 1, status: "failed", result: ref("r1"), accountedUSD: null, reason: "invalid_output: empty transcript retry limit reached" }] }),
    "media-stitch.stitch": () => ({ status: "partial", transcript: ref("transcript") }),
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { host, speechProfile: async () => ({ id: "p" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  const cursor = await pipeline.read(owner, video);
  if (exhausted) {
    assert.deepEqual(media.calls, ["media-resolve.resolve", "media-transcribe.transcribe", "media-stitch.stitch"]);
    assert.deepEqual([cursor?.step, cursor?.state, cursor?.input.artifactId], ["stitch", "completed", "transcript"]);
  } else {
    assert.equal(media.calls.includes("media-stitch.stitch"), false, "nothing is stitched while a chunk can still be retried");
    assert.deepEqual([cursor?.step, cursor?.state], ["transcribe", "running"]);
  }
});

// U76: the drain and the resume walk are two visits in one run. A retryable partial transcribe pass is dispatched once
// per run (its failed or empty chunks are not re-sent at once), and the next run still reaches the cursor.
test("a run with a retryable partial transcribe pass dispatches the step once; the next run reaches it again", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    return Response.json({ ok: true, value: { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId] });
  } };
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": () => ({ status: "partial", bundle: ref("bundle"), accountedUSD: 0,
      chunks: [{ index: 0, status: "completed", result: ref("r0"), accountedUSD: 0, reason: null },
        { index: 1, status: "failed", result: ref("r1"), accountedUSD: null, reason: "invalid_output: empty transcript" }] }),
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { host, speechProfile: async () => ({ id: "p" }) as never, overview });
  const transcribes = () => media.calls.filter(c => c === "media-transcribe.transcribe").length;
  await pipeline.run(authority, authorize, receipt);
  assert.equal(transcribes(), 1, "one run sends the paid step once");
  const cursor = await pipeline.read(owner, video);
  assert.deepEqual([cursor?.step, cursor?.state], ["transcribe", "running"]);
  await pipeline.run(authority, authorize);
  assert.equal(transcribes(), 2, "the next run's resume walk still reaches the cursor");
});
