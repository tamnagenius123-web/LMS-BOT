import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound } from "../packages/core/src/collection.js";
import { MAI_TRANSCRIBE_PROFILE } from "../packages/providers/src/openrouter-speech.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { lectureCursorKey, SPEECH_ROUTE_REQUIRED, type MediaHostPort } from "../workers/gateway/src/lecture-pipeline.js";
import { lecturePipelineFor } from "../workers/gateway/src/lecture-pipeline-wiring.js";
import { mediaService } from "../workers/media/src/index.js";
import { RULES, json } from "./canvas-raw.js";
import { fixture as lecturesFixture } from "./student-lectures-fixture.js";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.js";

// LV02.1 — the lecture pipeline's transcribe step uses the student's own speech route: the
// real Secret authority, its 강의 전사 connection and funding window (the recording path, VX04).
// The provider is the fixture's fake OpenRouter endpoint and the media actions are scripted:
// nothing is transcribed or paid for. Synthetic only.
const day = "2026-12-02", now = () => day + "T00:00:00Z";
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/contents99/ssu9999999/SYNVID001/contents/media_files/thumbnail.jpg">`;
const audit = { async record() { return null; }, async complete() {} };
type Envelope = { actionId: string; input: Record<string, unknown> };

async function collect(objects: ReturnType<typeof r2ObjectStore>, owner: { tenantId: string; userId: string }) {
  const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2099-1/SYN-101/01", sourceId: "canvas/syn-101", service: "canvas" };
  const headers: ItemHeader[] = [{ itemId: "video-1", modifiedAt: now(), kind: "video" }];
  const fetch: CanvasFetchPort = {
    fetchPage: async () => json({ items: headers, nextCursor: null }),
    fetchBody: async (_t, h) => json({ ...h, title: h.itemId, body: VIDEO_BODY, sourceLocator: `canvas:synthetic/${h.itemId}`, attachments: [] }),
  };
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-1", day, targetCourses: [target] },
    { source: createCanvasSource(fetch, RULES), now, release: "synthetic", artifactNamespace: await collectionNamespace(owner),
      store: new PersistentCollectionStore(objects, owner, [target], { requestLimit: 10, current: async () => true }),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  const video = snapshot.data.results[0]!.snapshot.newRevisionRefs.find(r => r.artifactId.endsWith("/video-1"))!;
  const receipt: StudentCollectionResult = { roundId: "round-1", sequence: 1, snapshotRef: artifactRef(snapshot), status: snapshot.data.status,
    courses: [{ courseKey: target.courseKey, status: "collected" }] };
  return { receipt, video: video as ArtifactRef, courseKey: target.courseKey };
}

async function setup() {
  const f = await studentRecordingSpeechFixture();
  const owner = { tenantId: f.tenantId, userId: f.tenantId };
  const authority = { ...owner, sessionDigest: await sessionDigest(f.token),
    generation: (await f.env.STUDENT_CONNECTION.connectionStatus(f.tenantId, f.tenantId)).generation! };
  const objects = r2ObjectStore(f.env.VAULT);
  const { receipt, video, courseKey } = await collect(objects, owner);
  const ref = (artifactId: string): ArtifactRef => ({ tenantId: f.tenantId, artifactId, revisionId: "r-" + artifactId });
  const outputs: Record<string, object> = {
    "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
    "media-download.complete": { status: "completed", bundle: ref("bundle-1") },
    "media-audio.extract": { status: "extracted", bundle: ref("bundle-2") },
  };
  const LECTURE_MEDIA_HOST: MediaHostPort = { async fetch(request) {
    return Response.json({ ok: true, value: outputs[(await request.json() as Envelope).actionId] });
  } };
  const calls: string[] = [], profiles: unknown[] = [];
  const MEDIA = { async fetch(request: Request) {
    const envelope = await request.clone().json() as Envelope;
    calls.push(envelope.actionId);
    if (envelope.actionId === "media-transcribe.transcribe") {
      profiles.push(envelope.input.profile);
      return Response.json({ ok: true, value: { status: "completed", bundle: ref("bundle-3"), chunks: [], accountedUSD: 0 } });
    }
    if (envelope.actionId === "media-stitch.stitch") return Response.json({ ok: true, value: { status: "complete", transcript: ref("transcript") } });
    return mediaService.fetch(request, { OBJECTS: objects, AUDIT: audit });
  } };
  const overview = { readOverview: async (tenantId: string, userId: string) => ({ tenantId, userId, status: "ready", updatedAt: null,
    courses: [{ id: courseKey, name: "합성 과목", schedule: null, room: null }] }) };
  // An operator-held provider key in the environment must not stand in for the student's own route.
  const env = { ...f.env, MEDIA, LECTURE_MEDIA_HOST, OPENROUTER_API_KEY: "operator-fixture-not-a-real-key" };
  const pipeline = lecturePipelineFor(env, f.env.STUDENT_CONNECTION, overview)!;
  return { f, owner, authority, receipt, video, pipeline, calls, profiles };
}

test("without the student's own speech route the transcribe step parks with a readable reason, and sends nothing", async t => {
  const s = await setup(); t.after(s.f.close);
  await s.pipeline.run(s.authority, async () => {}, s.receipt);
  const cursor = await s.pipeline.read(s.owner, s.video);
  assert.deepEqual([cursor?.step, cursor?.state, cursor?.reason], ["transcribe", "blocked_source", SPEECH_ROUTE_REQUIRED]);
  assert.deepEqual(s.calls, ["media-resolve.resolve"], "no transcribe or stitch action is dispatched");
  assert.deepEqual(s.f.calls, [], "the provider is never called");
  await s.pipeline.run(s.authority, async () => {});
  assert.deepEqual(s.calls, ["media-resolve.resolve"], "a later run re-checks the route and still sends nothing");
});

test("once the student's route is ready, the parked lecture resumes with the pinned profile on a later run", async t => {
  const s = await setup(); t.after(s.f.close);
  await s.pipeline.run(s.authority, async () => {}, s.receipt);
  s.f.grant();
  await s.pipeline.run(s.authority, async () => {});
  assert.deepEqual(s.calls, ["media-resolve.resolve", "media-transcribe.transcribe"], "a resumed cursor advances one step per run");
  await s.pipeline.run(s.authority, async () => {});
  assert.deepEqual(s.calls, ["media-resolve.resolve", "media-transcribe.transcribe", "media-stitch.stitch"]);
  assert.deepEqual(s.profiles, [MAI_TRANSCRIBE_PROFILE], "transcription is requested with the recordings' pinned profile");
  const cursor = await s.pipeline.read(s.owner, s.video);
  assert.deepEqual([cursor?.step, cursor?.state], ["stitch", "completed"]);
});

test("a student whose session ended is not treated as having a speech route", async t => {
  const s = await setup(); t.after(s.f.close);
  s.f.grant(); s.f.revoke();
  await s.pipeline.run(s.authority, async () => {}, s.receipt);
  const cursor = await s.pipeline.read(s.owner, s.video);
  assert.deepEqual([cursor?.step, cursor?.state, cursor?.reason], ["transcribe", "blocked_source", SPEECH_ROUTE_REQUIRED]);
  assert.equal(s.calls.includes("media-transcribe.transcribe"), false);
});

test("the lecture view marks only a processing lecture whose cursor is parked for the speech route", async () => {
  const lectures = await lecturesFixture(), row = await lectures.seed("one", { transcript: "none" });
  const key = await lectureCursorKey(lectures.owner, artifactRef(row.source));
  const put = async (reason: string, tenantId = lectures.owner.tenantId) => {
    const stored = await lectures.objects.get(key);
    await lectures.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ tenantId, state: "blocked_source", reason })),
      stored?.etag ?? null);
  };
  const waiting = async () => (await (await lectures.send()).json()).lectures[0].waiting;
  assert.equal(await waiting(), undefined, "no cursor, no claim");
  await put(SPEECH_ROUTE_REQUIRED);
  assert.equal(await waiting(), "speech_route_required");
  await put("runtime host not bound");
  assert.equal(await waiting(), undefined, "another blocked reason is not the speech route");
  await put(SPEECH_ROUTE_REQUIRED, "app:" + "b".repeat(32));
  assert.equal(await waiting(), undefined, "a cursor naming another tenant is ignored");
});
