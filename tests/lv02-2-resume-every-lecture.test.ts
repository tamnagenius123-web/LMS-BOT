import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound } from "../packages/core/src/collection.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { LectureMediaPipeline, RESUME_BUDGET, lectureCursorKey, SPEECH_ROUTE_REQUIRED, type MediaHostPort } from "../workers/gateway/src/lecture-pipeline.js";
import { mediaService } from "../workers/media/src/index.js";
import { RULES, json } from "./canvas-raw.js";

// LV02.2 — resume reaches every parked or part-run lecture over successive runs, within a per-run
// budget. Real collection, queue and media resolve; the runtime host and the transcribe/stitch
// actions are scripted, and the speech route is a fake (no provider, nothing paid). Synthetic only.
const owner = { tenantId: "synthetic", userId: "student" };
const authority = { ...owner, sessionDigest: "a".repeat(64), generation: 1 };
const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2099-1/SYN-101/01", sourceId: "canvas/syn-101", service: "canvas" };
const day = "2099-03-02", now = () => day + "T00:00:00Z";
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/contents99/ssu9999999/SYNVID001/contents/media_files/thumbnail.jpg">`;
const audit = { async record() { return null; }, async complete() {} };
type Envelope = { actionId: string; requestId: string; input: Record<string, unknown> };
const overview = { async readOverview() { return { ...owner, status: "ready", updatedAt: null,
  courses: [{ id: target.courseKey, name: "합성 과목", schedule: null, room: null }] }; } };

class CountingStore extends MemoryObjectStore {
  listings = 0;
  override async listPage(prefix: string, cursor: string | undefined, limit: number) {
    if (prefix.startsWith("student-lecture-media/cursor/")) this.listings++;
    return super.listPage(prefix, cursor, limit);
  }
}

async function setup(lectures: number) {
  const objects = new CountingStore();
  const headers: ItemHeader[] = Array.from({ length: lectures }, (_, i) => ({ itemId: "video-" + i, modifiedAt: now(), kind: "video" }));
  const fetch: CanvasFetchPort = {
    fetchPage: async () => json({ items: headers, nextCursor: null }),
    fetchBody: async (_t, h) => json({ ...h, title: h.itemId, body: VIDEO_BODY, sourceLocator: `canvas:synthetic/${h.itemId}`, attachments: [] }),
  };
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-1", day, targetCourses: [target] },
    { source: createCanvasSource(fetch, RULES), now, release: "synthetic", artifactNamespace: await collectionNamespace(owner),
      store: new PersistentCollectionStore(objects, owner, [target], { requestLimit: 100, current: async () => true }),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  const videos = snapshot.data.results[0]!.snapshot.newRevisionRefs.filter(r => /\/video-\d+$/.test(r.artifactId)) as ArtifactRef[];
  const receipt: StudentCollectionResult = { roundId: "round-1", sequence: 1, snapshotRef: artifactRef(snapshot), status: snapshot.data.status,
    courses: [{ courseKey: target.courseKey, status: "collected" }] };
  // Each item's outputs are named after its run, so every step consumes its own previous output.
  const out = (envelope: Envelope, name: string): ArtifactRef => ({ tenantId: owner.tenantId,
    artifactId: `${name}/${String(envelope.input.runId)}`, revisionId: "r1" });
  const LECTURE_MEDIA_HOST: MediaHostPort = { async fetch(request) {
    const e = await request.json() as Envelope;
    const value = { "media-download.prepare": { status: "prepared", prepare: out(e, "prepare") },
      "media-download.complete": { status: "completed", bundle: out(e, "bundle-1") },
      "media-audio.extract": { status: "extracted", bundle: out(e, "bundle-2") } }[e.actionId];
    return Response.json({ ok: true, value });
  } };
  const paid: string[] = [];
  let dispatches = 0;
  const media = { async fetch(request: Request) {
    const e = await request.clone().json() as Envelope;
    if (e.actionId !== "media-resolve.resolve") dispatches++;
    if (e.actionId === "media-transcribe.transcribe") {
      paid.push(e.requestId);
      return Response.json({ ok: true, value: { status: "completed", bundle: out(e, "bundle-3"), chunks: [], accountedUSD: 0 } });
    }
    if (e.actionId === "media-stitch.stitch") return Response.json({ ok: true, value: { status: "complete", transcript: out(e, "transcript") } });
    return mediaService.fetch(request, { OBJECTS: objects, AUDIT: audit });
  } };
  // The fake speech route: nothing is ready until a test says so.
  const route = { ready: false };
  const speechProfile = async () => route.ready ? { id: "synthetic-profile" } as never : null;
  const pipeline = new LectureMediaPipeline(objects, media, async () => receipt, { host: LECTURE_MEDIA_HOST, overview, speechProfile });
  const states = async () => Promise.all(videos.map(async v => { const c = await pipeline.read(owner, v); return `${c?.step}:${c?.state}`; }));
  // The queue drains 3 items per run: run until every lecture has its cursor (all park, nothing is transcribed).
  await pipeline.run(authority, async () => {}, receipt);
  for (let run = 0; (await states()).some(v => v === "undefined:undefined"); run++) {
    assert.ok(run < lectures, "the queue drains"); await pipeline.run(authority, async () => {});
  }
  return { objects, videos, receipt, pipeline, route, paid, states, dispatched: () => dispatches };
}

test("after the route is granted, every parked lecture resumes within a bounded number of runs, each paid step once", async () => {
  const s = await setup(9);
  assert.deepEqual(await s.states(), Array(9).fill("transcribe:blocked_source"));
  for (const v of s.videos) assert.equal((await s.pipeline.read(owner, v))?.reason, SPEECH_ROUTE_REQUIRED);
  // The first 4 cursors in listing order are finished lectures; the other 5 stay parked on the speech route.
  const keyed = await Promise.all(s.videos.map(async v => ({ v, key: await lectureCursorKey(owner, v) })));
  for (const { v, key } of keyed.sort((a, b) => a.key < b.key ? -1 : 1).slice(0, 4)) {
    const cursor = (await s.pipeline.read(owner, v))!, stored = await s.objects.get(key);
    await s.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ ...cursor, step: "stitch", state: "completed", reason: null })),
      stored!.etag);
    s.paid.push("done-before:" + v.artifactId);
  }

  s.route.ready = true;
  for (let run = 0; run < 3; run++) await s.pipeline.run(authority, async () => {});
  assert.deepEqual(await s.states(), Array(9).fill("stitch:completed"), "all 9 lectures finish within 3 later runs");
  assert.equal(s.paid.length, 9, "each lecture's transcribe is dispatched once");
  assert.equal(new Set(s.paid).size, 9);
});

test("a resume run never exceeds its budget, and the continuation carries the rest to later runs", async () => {
  const s = await setup(20);
  assert.equal((await s.states()).filter(v => v === "transcribe:blocked_source").length, 20, "every lecture parks without a route");
  s.route.ready = true;
  let runs = 0;
  while ((await s.states()).some(v => v !== "stitch:completed")) {
    assert.ok(++runs <= 20, "the parked lectures drain in a bounded number of runs");
    const listed = s.objects.listings, sent = s.dispatched();
    await s.pipeline.run(authority, async () => {});
    assert.ok(s.objects.listings - listed <= RESUME_BUDGET.pages, `run ${runs} listed ${s.objects.listings - listed} pages`);
    assert.ok(s.dispatched() - sent <= RESUME_BUDGET.cursors * 2, `run ${runs} sent ${s.dispatched() - sent} steps`);
  }
  assert.ok(runs >= Math.ceil(20 / RESUME_BUDGET.cursors), "the budget really bounded each run");
  assert.equal(new Set(s.paid).size, 20); assert.equal(s.paid.length, 20);
});

test("parked lectures send nothing while the route is still missing, however many runs pass", async () => {
  const s = await setup(9);
  const sent = s.dispatched();
  for (let run = 0; run < 5; run++) await s.pipeline.run(authority, async () => {});
  assert.equal(s.dispatched(), sent);
  assert.deepEqual(await s.states(), Array(9).fill("transcribe:blocked_source"));
});

test("lectures parked on an unbound runtime host resume once a later request binds one, and send nothing before", async () => {
  const s = await setup(6);
  s.route.ready = true;
  // An earlier deployment without a host: every lecture stops before the first host step.
  const hostless = new LectureMediaPipeline(s.objects, { fetch: async () => Response.json({ ok: false, code: "unused" }) },
    async () => s.receipt, { overview, speechProfile: async () => ({ id: "synthetic-profile" }) as never });
  for (const v of s.videos) {
    const key = await lectureCursorKey(owner, v), stored = (await s.objects.get(key))!;
    const cursor = JSON.parse(new TextDecoder().decode(stored.body));
    await s.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ ...cursor, step: "download.prepare",
      input: cursor.item, state: "blocked_source", reason: "runtime host not bound" })), stored.etag);
  }
  const sent = s.dispatched();
  for (let run = 0; run < 3; run++) await hostless.run(authority, async () => {});
  assert.equal(s.dispatched(), sent, "no host, no dispatch");
  assert.deepEqual(await s.states(), Array(6).fill("download.prepare:blocked_source"));
  for (let run = 0; run < 3; run++) await s.pipeline.run(authority, async () => {});
  assert.deepEqual(await s.states(), Array(6).fill("stitch:completed"), "a bound host resumes every parked lecture");
  assert.equal(new Set(s.paid).size, 6); assert.equal(s.paid.length, 6);
});
