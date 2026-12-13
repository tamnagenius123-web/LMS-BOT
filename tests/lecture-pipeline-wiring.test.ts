import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound } from "../packages/core/src/collection.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import gateway from "../workers/gateway/src/index.js";
import { lecturePipelineFor, runLecturePipeline } from "../workers/gateway/src/lecture-pipeline-wiring.js";
import type { TaskRunInput } from "../packages/vault/src/task-telemetry.js";
import { mediaService } from "../workers/media/src/index.js";
import { RULES, json } from "./canvas-raw.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// LV09 — the collect route enqueues committed video items for the lecture
// pipeline and the driver advances them. Real gateway, real authorities over
// SQLite, real collection path and media resolve; no runtime host is bound.
const origin = "https://gateway.example";
const day = "2099-03-02", now = () => day + "T00:00:00Z";
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/contents99/ssu9999999/SYNVID001/contents/media_files/thumbnail.jpg">`;
const audit = { async record() { return null; }, async complete() {} };

async function collectFor(objects: ReturnType<typeof r2ObjectStore>, owner: { tenantId: string; userId: string }, sequence: number) {
  const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2099-1/SYN-101/01", sourceId: "canvas/syn-101", service: "canvas" };
  const headers: ItemHeader[] = [{ itemId: "video-1", modifiedAt: now(), kind: "video" }, { itemId: "notice-1", modifiedAt: now(), kind: "notice" }];
  const fetch: CanvasFetchPort = {
    fetchPage: async () => json({ items: headers, nextCursor: null }),
    fetchBody: async (_t, h) => json({ ...h, title: h.itemId, body: h.kind === "video" ? VIDEO_BODY : "Synthetic notice",
      sourceLocator: `canvas:synthetic/${h.itemId}`, attachments: [] }),
  };
  const roundId = "round-" + sequence;
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId, day, targetCourses: [target],
    ...(sequence > 1 ? { previousRoundId: "round-" + (sequence - 1) } : {}) },
    { source: createCanvasSource(fetch, RULES), now, release: "synthetic", artifactNamespace: await collectionNamespace(owner),
      store: new PersistentCollectionStore(objects, owner, [target], { requestLimit: 10, current: async () => true }),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  const video = snapshot.data.results[0]!.snapshot.newRevisionRefs.find(r => r.artifactId.endsWith("/video-1")) as ArtifactRef | undefined;
  const receipt: StudentCollectionResult = { roundId, sequence, snapshotRef: artifactRef(snapshot), status: snapshot.data.status,
    courses: [{ courseKey: target.courseKey, status: "collected" }] };
  return { receipt, video };
}

test("a committed collection queues its video item and the driver stops at the unbound runtime host", async t => {
  const f = authorityFixture(); t.after(f.close);
  const VAULT = fakeR2Bucket(), objects = r2ObjectStore(VAULT);
  const calls: string[] = [];
  const MEDIA = { async fetch(request: Request) {
    calls.push(((await request.clone().json()) as { actionId: string }).actionId);
    return mediaService.fetch(request, { OBJECTS: objects, AUDIT: audit });
  } };
  let rounds = 0, video: ArtifactRef | undefined;
  const env = {
    ...f.env, VAULT, MEDIA, LMS_VERIFY: { verify: async () => ({ status: "verified" as const }) },
    // LV10: the timetable lists the synthetic course, so its video may be advanced
    STUDENT_OVERVIEW: { readOverview: async (tenantId: string, userId: string) => ({ tenantId, userId, status: "ready",
      courses: [{ id: "2099-1/SYN-101/01", name: "합성 과목", schedule: null, room: null }], updatedAt: null }) },
    COLLECT_DISPATCH: async (tenantId: string, userId: string) => {
      const round = await collectFor(objects, { tenantId, userId }, ++rounds);
      video ??= round.video;
      return { ok: true as const, result: round.receipt };
    },
  };
  const post = (path: string, cookie: string, body: unknown) => gateway.fetch(new Request(origin + path, {
    method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(body) }), env as never);
  const connected = await post("/api/student/connect", "", { loginId: "fixture-student", password: "fixture-password-not-a-real-one" });
  const cookie = connected.headers.getSetCookie()[0]!.split(";")[0]!;
  const session = (await readAppSession(cookie.split("=")[1]!, authorityBrowserEnv(f.env).APP_SESSIONS!))!;
  const owner = { tenantId: session.tenantId, userId: session.userId };

  assert.equal((await post("/api/student/collect", cookie, {})).status, 200);
  assert.deepEqual(calls, ["media-resolve.resolve"], "only the video item reaches media, once");
  const driver = lecturePipelineFor(env, authorityStudentConnectionEnv(f.env), env.STUDENT_OVERVIEW)!;
  const cursor = await driver.read(owner, video!);
  assert.deepEqual([cursor?.step, cursor?.state, cursor?.reason], ["download.prepare", "blocked_source", "runtime host not bound"]);

  assert.equal((await post("/api/student/collect", cookie, {})).status, 200);
  assert.deepEqual(calls, ["media-resolve.resolve"], "a later collection replays nothing for a blocked cursor");
});

test("a pipeline failure before any cursor exists becomes one content-free run record", async () => {
  const runs: TaskRunInput[] = [];
  const receipt = { roundId: "round-9", sequence: 9, snapshotRef: { tenantId: "t", artifactId: "a", revisionId: "r" },
    status: "collected", courses: [] } as unknown as StudentCollectionResult;
  const authority = { tenantId: "t", userId: "t", sessionDigest: "a".repeat(64), generation: 1 };
  await runLecturePipeline({ run: async () => { throw new Error("vault unreadable: secret-ish detail"); } }, authority,
    async () => {}, receipt, async run => void runs.push(run));
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0]!.taskType, runs[0]!.outcome, runs[0]!.failureCause, runs[0]!.attemptId],
    ["lecture-media", "failure", "unknown_outcome", "lecture-media:round-9:9"]);
  assert.equal(JSON.stringify(runs).includes("secret-ish"), false);
  await runLecturePipeline({ run: async () => {} }, authority, async () => {}, receipt, async run => void runs.push(run));
  assert.equal(runs.length, 1, "a successful run records nothing; its cursors carry the state");
  await runLecturePipeline({ run: async () => { throw new Error("x"); } }, authority, async () => {}, receipt,
    async () => { throw new Error("telemetry down"); });
});
