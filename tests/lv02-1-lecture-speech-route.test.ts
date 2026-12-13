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
import { lectureCursorKey, SPEECH_KEY_REJECTED, SPEECH_ROUTE_REQUIRED, type MediaHostPort } from "../workers/gateway/src/lecture-pipeline.js";
import { domainPaidGateway } from "../workers/gateway/src/domain-paid.js";
import gateway from "../workers/gateway/src/index.js";
import { recordingChunk } from "../workers/gateway/src/student-recording-wav.js";
import { planRollingWindows } from "../packages/providers/src/rolling-transcription.js";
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

type Fixture = Awaited<ReturnType<typeof studentRecordingSpeechFixture>>;
type Authority = { tenantId: string; userId: string; sessionDigest: string; generation: number };
// U62: `transcribe` replaces the scripted transcribe outcome (it may dispatch through the real Secret authority).
async function setup(transcribe?: (f: Fixture, authority: Authority, bundle: ArtifactRef) => Promise<object>) {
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
      if (transcribe) return Response.json({ ok: true, value: await transcribe(f, authority, ref("bundle-3")) });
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

// U62: a speech dispatch through the real Secret authority, for a stored 4 s WAV recording, as the media worker's
// transcribe pass sends it; a refused key comes back as the pass's own reauth_required outcome.
async function realDispatch(f: Fixture, authority: Authority, bundle: ArtifactRef) {
  const wav = new Uint8Array(44 + 4 * 16000), v = new DataView(wav.buffer);
  for (const [at, tag] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const) wav.set(new TextEncoder().encode(tag), at);
  v.setUint32(4, wav.length - 8, true); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); v.setUint32(40, wav.length - 44, true);
  const upload = await gateway.fetch(new Request(f.origin + "/api/student/recordings", { method: "POST",
    headers: { origin: f.origin, cookie: "__Host-lms-session=" + f.token, "content-type": "audio/wav" }, body: wav }), f.env);
  const { recording } = await upload.json() as { recording: ArtifactRef };
  const reply = await domainPaidGateway(f.env).transcribe(authority, recordingChunk(recording, planRollingWindows(4)[0]!), MAI_TRANSCRIBE_PROFILE, 1);
  if (reply.ok) return { status: "completed", bundle, chunks: [], accountedUSD: 0 };
  return reply.code === "reauth_required" ? { status: "reauth_required", bundle, chunks: [], accountedUSD: 0, reason: "reauth_required: key refused" }
    : { status: "waiting_budget", bundle, chunks: [], accountedUSD: 0, reason: reply.code };
}

test("U62: a refused speech key stops the lecture under its own reason and is not sent again", async t => {
  const s = await setup(realDispatch); t.after(s.f.close);
  s.f.grant(); s.f.reject(true);
  await s.pipeline.run(s.authority, async () => {}, s.receipt);
  const stopped = await s.pipeline.read(s.owner, s.video);
  assert.deepEqual([stopped?.step, stopped?.state, stopped?.reason], ["transcribe", "blocked_source", SPEECH_KEY_REJECTED]);
  assert.equal(s.f.calls.length, 1, "the refused key was tried once");
  const sent = s.calls.length;
  for (let run = 0; run < 3; run++) await s.pipeline.run(s.authority, async () => {});
  assert.equal(s.f.calls.length, 1, "the refused key is not sent again on later runs");
  assert.equal(s.calls.length, sent, "no transcribe pass is dispatched again");
  assert.deepEqual(await s.pipeline.read(s.owner, s.video), stopped, "the lecture keeps saying the key was refused");
});

test("U79: a lecture stopped on a refused key resumes once the student's key is replaced and its funding is re-pinned", async t => {
  const s = await setup(realDispatch); t.after(s.f.close);
  s.f.grant(); s.f.reject(true);
  await s.pipeline.run(s.authority, async () => {}, s.receipt);
  assert.equal((await s.pipeline.read(s.owner, s.video))?.reason, SPEECH_KEY_REJECTED);
  assert.equal(s.f.connectionStatus(), "reauth_required", "the refused key is marked on the student's connection");
  for (let run = 0; run < 2; run++) await s.pipeline.run(s.authority, async () => {});
  assert.equal(s.f.calls.length, 1, "re-checked, but the refused key is never sent again");
  assert.equal((await s.pipeline.read(s.owner, s.video))?.reason, SPEECH_KEY_REJECTED, "and the lecture keeps saying why");
  // The student saves a new key in 설정; the operator re-pins the funding window to it (an owner step outside this code).
  s.f.reject(false); s.f.grant(s.f.replaceKey());
  await s.pipeline.run(s.authority, async () => {});
  const cursor = await s.pipeline.read(s.owner, s.video);
  assert.deepEqual([cursor?.step, cursor?.state], ["stitch", "completed"]);
  assert.equal(s.f.calls.length, 2, "the replaced key sends the window once");
});
