// DP04.29 follow-up (F2-R1: no course is watched without a timetable binding). A course dropped from the timetable may keep
// its stored data, but no server path may spend for it after the drop. The lecture media pipeline advances a collected video
// (resolve → … → paid transcription) from the collection queue and resumes cursors left running or waiting for budget,
// without asking whether the course is still on the student's timetable.
import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, refKey, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader } from "../packages/contracts/src/collection.js";
import type { StudentCollectionAuthority, StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound, hashValue } from "../packages/core/src/collection.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { LectureMediaPipeline, OFF_TIMETABLE } from "../workers/gateway/src/lecture-pipeline.js";
import { RULES, json } from "./canvas-raw.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

const day = "2099-03-02", now = () => day + "T00:00:00Z";
const owner = { tenantId: "app:synthetic-owner", userId: "app:synthetic-owner" };
const authority: StudentCollectionAuthority = { ...owner, sessionDigest: "a".repeat(64), generation: 1 };
const DROPPED = "2099-1/SYN-101/01", KEPT = "2099-1/SYN-202/01";
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>`;

async function collect(objects: ReturnType<typeof r2ObjectStore>, courseKey: string) {
  const target: CourseTarget = { tenantId: owner.tenantId, courseKey, sourceId: "canvas/" + courseKey.split("/")[1], service: "canvas" };
  const headers: ItemHeader[] = [{ itemId: "video-1", modifiedAt: now(), kind: "video" }];
  const fetch: CanvasFetchPort = {
    fetchPage: async () => json({ items: headers, nextCursor: null }),
    fetchBody: async (_t, h) => json({ ...h, title: h.itemId, body: VIDEO_BODY, sourceLocator: `canvas:synthetic/${h.itemId}`, attachments: [] }),
  };
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-1", day, targetCourses: [target] },
    { source: createCanvasSource(fetch, RULES), now, release: "synthetic", artifactNamespace: await collectionNamespace(owner),
      store: new PersistentCollectionStore(objects, owner, [target], { requestLimit: 10, current: async () => true }),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  const video = snapshot.data.results[0]!.snapshot.newRevisionRefs.find(r => r.artifactId.endsWith("/video-1")) as ArtifactRef;
  const receipt: StudentCollectionResult = { roundId: "round-1", sequence: 1, snapshotRef: artifactRef(snapshot), status: snapshot.data.status,
    courses: [{ courseKey, status: "collected" }] };
  return { receipt, video };
}
/** The collector overview after the drop: the timetable lists only KEPT. */
const overview = { async readOverview() {
  return { ...owner, status: "ready", updatedAt: now(), courses: [{ id: KEPT, name: "남은 과목", schedule: null, room: null }] };
} };
function media() {
  const calls: string[] = [];
  return { calls, port: { async fetch(request: Request) {
    calls.push(((await request.clone().json()) as { actionId: string }).actionId);
    return Response.json({ ok: true, value: { status: "waiting_paid_call" } });
  } } };
}
const authorize = async () => {};

test("a queued video of a course dropped from the timetable is not advanced (no media dispatch)", async () => {
  const objects = r2ObjectStore(fakeR2Bucket());
  const { receipt } = await collect(objects, DROPPED);
  const m = media();
  const pipeline = new LectureMediaPipeline(objects, m.port, async () => receipt, { overview });
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual(m.calls, [], "nothing may be dispatched for a course the timetable no longer lists");
});

test("a video cursor waiting for budget is not resumed once its course is dropped", async () => {
  const objects = r2ObjectStore(fakeR2Bucket());
  const { video } = await collect(objects, DROPPED);
  const m = media();
  // a host and a speech profile are bound, so the parked transcription would really be sent
  const pipeline = new LectureMediaPipeline(objects, m.port, async () => null,
    { overview, host: m.port, speechProfile: async () => ({ provider: "synthetic" }) as never });
  // a cursor parked at waiting_budget from before the drop
  const cursor = { ...owner, runId: "synthetic-run", item: video, step: "transcribe", input: video, state: "waiting_budget", reason: null };
  const key = `student-lecture-media/cursor/${await collectionNamespace(owner)}/${await hashValue(refKey(video))}`;
  await objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify(cursor)), null);
  await pipeline.run(authority, authorize);
  assert.deepEqual(m.calls, [], "a parked paid step of a dropped course stays parked");
});

test("a course still on the timetable is advanced as before", async () => {
  const objects = r2ObjectStore(fakeR2Bucket());
  const { receipt } = await collect(objects, KEPT);
  const m = media();
  const pipeline = new LectureMediaPipeline(objects, m.port, async () => receipt, { overview });
  await pipeline.run(authority, authorize, receipt);
  assert.ok(m.calls.length > 0, "the kept course's video is dispatched");
});

async function parkedTranscription(objects: ReturnType<typeof r2ObjectStore>, courseKey: string, state: string, reason: string | null) {
  const { video } = await collect(objects, courseKey);
  const cursor = { ...owner, runId: "synthetic-run", item: video, step: "transcribe", input: video, state, reason };
  const key = `student-lecture-media/cursor/${await collectionNamespace(owner)}/${await hashValue(refKey(video))}`;
  await objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify(cursor)), null);
  const read = async () => JSON.parse(new TextDecoder().decode((await objects.get(key))!.body));
  return { read };
}

test("a dropped course's cursor is parked with its reason, kept, and runs again once the course is back", async () => {
  const objects = r2ObjectStore(fakeR2Bucket());
  const { read } = await parkedTranscription(objects, DROPPED, "waiting_budget", null);
  const m = media();
  let listed = [KEPT];
  const timetable = { async readOverview() { return { ...owner, status: "ready", updatedAt: now(),
    courses: listed.map(id => ({ id, name: "과목", schedule: null, room: null })) }; } };
  const pipeline = new LectureMediaPipeline(objects, m.port, async () => null,
    { overview: timetable, host: m.port, speechProfile: async () => ({ provider: "synthetic" }) as never });
  await pipeline.run(authority, authorize);
  assert.deepEqual([(await read()).state, (await read()).reason], ["blocked_source", OFF_TIMETABLE]);
  assert.deepEqual(m.calls, []);
  listed = [KEPT, DROPPED]; // re-added at add/drop
  await pipeline.run(authority, authorize);
  assert.equal(m.calls.length, 1, "the parked transcription is sent again, once");
});

test("an unreadable timetable, or none at all, sends nothing and leaves the cursor as it was", async () => {
  for (const port of [{ async readOverview() { throw new Error("synthetic outage"); } }, undefined]) {
    const objects = r2ObjectStore(fakeR2Bucket());
    const { read } = await parkedTranscription(objects, KEPT, "waiting_budget", null);
    const m = media();
    const pipeline = new LectureMediaPipeline(objects, m.port, async () => null,
      { ...(port ? { overview: port } : {}), host: m.port, speechProfile: async () => ({ provider: "synthetic" }) as never });
    await pipeline.run(authority, authorize);
    assert.deepEqual(m.calls, []);
    assert.deepEqual([(await read()).state, (await read()).reason], ["waiting_budget", null]);
  }
});
