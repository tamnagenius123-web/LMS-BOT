import assert from "node:assert/strict";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, RawItem } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound, diffRounds } from "../packages/core/src/collection.js";
import { collectionNamespace, PersistentCollectionStore } from "../packages/vault/src/collection-store.js";
import { LectureNoticeStore } from "../workers/digest/src/lecture-notice.js";
import { digestService } from "../workers/digest/src/index.js";
import gateway from "../workers/gateway/src/index.js";
import type { StudentConnectionPorts } from "../workers/gateway/src/durable/user-runtime-do.js";
import { readStudentLectureNotices } from "../workers/gateway/src/student-lecture-notices.js";
import type { R2BucketLike } from "../packages/vault/src/r2-object-store.js";
import { fixture as lectureFixture, NOW, CANARY } from "./student-lectures-fixture.js";

export const DATE = "2099년 12월 4일";
export async function studentLectureNoticesFixture(options: { materials?: number; notices?: number; videos?: number; incomplete?: boolean; saved?: boolean } = {}) {
  const base = await lectureFixture();
  // The older two-key fake ignores the requested page size; the calendar consumes one queue item.
  const bucket: R2BucketLike = { ...base.bucket, async list(options) {
    const page = await base.bucket.list(options), objects = page.objects.slice(0, options?.limit ?? page.objects.length);
    const truncated = page.truncated || objects.length < page.objects.length;
    return { objects, truncated, ...(truncated ? { cursor: objects.at(-1)!.key } : {}) };
  } };
  const f = { ...base, bucket, env: { ...base.env, VAULT: bucket } };
  const target = { tenantId: f.owner.tenantId, courseKey: f.courseId, sourceId: "source01", service: "canvas" as const };
  const namespace = await collectionNamespace(f.owner), collection = new PersistentCollectionStore(f.objects, f.owner, [target], {
    requestLimit: 1000, current: async () => true,
  });
  let sequence = 0, receipt: StudentCollectionResult, previous: Artifact<CollectionSnapshot> | null = null;
  const collect = async (written = false) => {
    const roundId = "projection-round-" + ++sequence;
    const snapshot = await collectRound({ tenantId: f.owner.tenantId, roundId, day: NOW.slice(0, 10), targetCourses: [target] }, {
      store: collection, artifactNamespace: namespace, now: () => NOW, release: "synthetic",
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 1 },
      observedOriginal: source => f.originals.observe(f.owner, source, async () => true),
      source: { list: async () => ({ nextCursor: options.incomplete ? "next-page" : null, items: [
        ...Array.from({ length: options.materials ?? 0 }, (_, index) => ({ itemId: `material-${index}`, kind: "material" as const, modifiedAt: NOW })),
        { itemId: "video", kind: "video" as const, modifiedAt: NOW },
        ...Array.from({ length: Math.max(0, (options.videos ?? 1) - 1) }, (_, index) => ({ itemId: `video-${index + 2}`, kind: "video" as const, modifiedAt: NOW })),
        ...Array.from({ length: options.notices ?? 0 }, (_, index) => ({ itemId: `notice-${index}`, kind: "notice" as const, modifiedAt: NOW })),
        ...(written ? [{ itemId: "notice", kind: "notice" as const, modifiedAt: NOW }] : []),
      ] }), body: async (_target, item) => ({ ...item, ...target, title: "합성 강의", bodyFetched: true,
        body: item.kind === "notice" ? DATE + " 시험 안내" : CANARY, sourceLocator: "fixture:source", attachments: [] }) },
    });
    const diff = diffRounds(previous?.data ?? null, snapshot.data);
    receipt = { roundId, sequence, snapshotRef: artifactRef(snapshot), status: snapshot.data.status, startedAt: NOW, finishedAt: NOW,
      ...(previous ? { baselineRoundId: previous.data.roundId } : {}), courses: snapshot.data.results.map((result, index) => ({
        courseKey: result.target.courseKey, status: result.status, ...(result.fault ? { fault: result.fault } : {}),
        added: diff.courses[index]!.added.length, changed: diff.courses[index]!.changed.length,
      })) };
    await f.objects.put(`student-collection-runs/${encodeURIComponent(f.owner.tenantId)}/${namespace}`, new TextEncoder().encode(JSON.stringify({
      owner: f.owner, sequence, active: null, last: { roundId, sequence, generation: 1, targets: [target] },
    })));
    previous = snapshot; return snapshot;
  };
  await collect();
  const source = await f.vault.readHead(f.owner.tenantId, `${namespace}/raw/source01/video`) as Artifact<RawItem>;
  const lecture = await f.seed("video", { source, text: DATE + " 시험입니다." }); assert.ok(lecture.transcript);
  const lectures = [lecture];
  for (let index = 1; index < (options.videos ?? 1); index++) {
    const itemId = `video-${index + 1}`;
    const video = await f.vault.readHead(f.owner.tenantId, `${namespace}/raw/source01/${itemId}`) as Artifact<RawItem>;
    lectures.push(await f.seed(itemId, { source: video, text: DATE + " 시험입니다." }));
  }
  const compare = async () => {
    const results = [];
    for (const video of lectures) {
      const result = await new LectureNoticeStore({ objects: f.objects, vault: f.vault, now: () => NOW, release: "synthetic" }).compare({
        ...f.owner, runId: crypto.randomUUID(), courseKey: f.courseId, snapshot: receipt.snapshotRef, transcript: video.transcript!,
      });
      assert.equal(result.status, "compared"); results.push(result);
    }
    return results[0]!;
  };
  if (options.saved !== false) await compare();
  const authorize = async () => { if (!f.state.valid || !f.state.read || !f.state.verified || f.state.actor.userId !== f.owner.userId) throw Error("authority changed"); };
  const read = (cursor?: string) => readStudentLectureNotices({ bucket: f.bucket, owner: f.owner, overview: f.env.STUDENT_OVERVIEW,
    receipt: async () => receipt, authorize, cursor, generation: 1 });
  const connections = { connectionStatus: async () => ({ sealed: true, generation: 1, loginId: null, record: {
    verificationStatus: "verified", verificationReason: null, collectionStatus: "committed", collectionReason: null,
    collectionResult: receipt, updatedAt: NOW,
  } }) } as unknown as StudentConnectionPorts;
  const env = { ...f.env, AUDIT: f.audit, STUDENT_CONNECTION: connections,
    DIGEST: { fetch: (request: Request) => digestService.fetch(request, { OBJECTS: f.objects, AUDIT: f.audit }) } };
  const request = (path: string, extra: object = {}) => gateway.fetch(new Request("https://fixture.invalid/api/student/" + path, {
    method: "POST", headers: { origin: "https://fixture.invalid", "content-type": "application/json", cookie: "__Host-lms-session=" + "q".repeat(43) },
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...(path === "calendar" ? { action: "list" } : {}), ...extra }),
  }), env);
  return { ...f, env, source, lecture, lectures, compare, collect, read, request, receipt: () => receipt,
    setReceipt: (value: StudentCollectionResult) => { receipt = value; } };
}

