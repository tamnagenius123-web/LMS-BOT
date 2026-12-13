import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { digestService } from "../workers/digest/src/index.js";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound } from "../packages/core/src/collection.js";
import { collectionNamespace, PersistentCollectionStore } from "../packages/vault/src/collection-store.js";
import type { StudentConnectionPorts } from "../workers/gateway/src/durable/user-runtime-do.js";
import { fixture, NOW, CANARY } from "./student-lectures-fixture.js";
import { studentLectureNoticesFixture } from "./student-lecture-notices-fixture.js";

const DATE = "2099년 12월 4일";
async function comparisonFixture(writtenCount = 1) {
  const f = await fixture(), target = { tenantId: f.owner.tenantId, courseKey: f.courseId, sourceId: "source01", service: "canvas" as const };
  const namespace = await collectionNamespace(f.owner), runsKey = `student-collection-runs/${encodeURIComponent(f.owner.tenantId)}/${namespace}`;
  const collection = new PersistentCollectionStore(f.objects, f.owner, [target], { requestLimit: 100, current: async () => true });
  let sequence = 0, sealed = true, receipt: StudentCollectionResult;
  const collect = async (written = false, incomplete = false) => {
    const roundId = "synthetic-round-" + ++sequence;
    const snapshot = await collectRound({ tenantId: f.owner.tenantId, roundId, day: NOW.slice(0, 10), targetCourses: [target] }, {
      store: collection, artifactNamespace: namespace, release: "synthetic", now: () => NOW,
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 4 },
      observedOriginal: raw => f.originals.observe(f.owner, raw, async () => true),
      source: { list: async () => ({ nextCursor: null, items: [
        { itemId: "one", kind: "video" as const, modifiedAt: NOW },
        ...(written ? Array.from({ length: writtenCount }, (_, index) => ({ itemId: index ? "notice-" + index : "notice",
          kind: "notice" as const, modifiedAt: NOW })) : []),
        ...(incomplete ? [{ itemId: "unread", kind: "notice" as const, modifiedAt: NOW }] : []),
      ] }), body: async (_target, item) => {
        if (item.itemId === "unread") throw new Error("synthetic unread notice");
        return ({ ...item, tenantId: f.owner.tenantId, courseKey: f.courseId,
        sourceId: target.sourceId, title: "합성 강의 자료", bodyFetched: true,
        body: item.kind === "video" ? CANARY : DATE + " 시험 공지입니다.", sourceLocator: "fixture:source", attachments: [] });
      } },
    });
    assert.equal(snapshot.data.status, incomplete ? "partial" : "collected", "the synthetic producer must record actual coverage");
    await f.objects.put(runsKey, new TextEncoder().encode(JSON.stringify({ owner: f.owner, sequence,
      last: { roundId, sequence, generation: 1, targets: [target] }, active: null })));
    receipt = { roundId, sequence, snapshotRef: artifactRef(snapshot), status: snapshot.data.status,
      courses: snapshot.data.results.map(result => ({ courseKey: result.target.courseKey, status: result.status })) };
    return snapshot;
  };
  await collect();
  const source = await f.vault.readHead(f.owner.tenantId, `${namespace}/raw/source01/one`) as Artifact<RawItem>;
  const lecture = await f.seed("one", { source, text: DATE + " 합성 시험입니다. " + CANARY });
  const connections = { connectionStatus: async () => ({ sealed, loginId: null, record: {
    verificationStatus: "verified", verificationReason: null, collectionStatus: "committed", collectionReason: null,
    collectionResult: receipt, updatedAt: NOW,
  } }) } as unknown as StudentConnectionPorts;
  const env = { ...f.env, AUDIT: f.audit, STUDENT_CONNECTION: connections };
  const post = (input: unknown = { courseId: f.courseId, transcript: lecture.transcript }) => gateway.fetch(
    new Request("https://fixture.invalid/api/student/lecture-notice-comparison", { method: "POST",
      headers: { origin: "https://fixture.invalid", "content-type": "application/json", cookie: "__Host-lms-session=" + "q".repeat(43) },
      body: JSON.stringify(input) }), env);
  return { ...f, env, lecture, post, collect, seal: (value: boolean) => { sealed = value; },
    receipt: () => receipt, replaceReceipt: (value: StudentCollectionResult) => { receipt = value; } };
}

test("normal comparison command rejects cross-origin and malformed requests before storage", async () => {
  const url = "https://fixture.invalid/api/student/lecture-notice-comparison";
  assert.equal((await gateway.fetch(new Request(url, { method: "POST", body: "{}" }))).status, 403);
  assert.equal((await gateway.fetch(new Request(url, { method: "POST", body: "{}",
    headers: { origin: "https://fixture.invalid", "content-type": "application/json" } }))).status, 400);
});

test("normal explicit command persists comparison and GET replaces the spoken-date badge after written evidence arrives", async () => {
  const f = await comparisonFixture();
  assert.equal((await f.post()).status, 200);
  const first = (await (await f.send()).json()).lectures[0].noticeComparison;
  assert.equal(first.status, "ready"); assert.equal(first.entries[0].status, "video_only_as_of");
  assert.equal(first.entries[0].asOf, NOW); assert.equal(first.entries[0].quote, DATE);
  assert.equal(first.entries[0].startSeconds, 0); assert.equal(first.entries[0].endSeconds, 30);
  assert.equal((await f.post()).status, 200);
  await f.collect(true);
  assert.equal((await f.post()).status, 200);
  const second = (await (await f.send()).json()).lectures[0].noticeComparison;
  assert.equal(second.entries.length, 1); assert.equal(second.entries[0].id, first.entries[0].id);
  assert.equal(second.entries[0].status, "matched");
  await f.collect(false, true);
  assert.equal((await f.post()).status, 200);
  const pending = (await (await f.send()).json()).lectures[0].noticeComparison;
  assert.equal(pending.status, "pending");
  assert.equal(pending.entries[0].status, "comparison_pending");
  assert.equal(pending.entries[0].id, first.entries[0].id);
  assert.equal(pending.entries[0].asOf, null);
  assert.equal(typeof pending.pendingReason, "string", "#1060: the pending reason reaches the student");
  assert.equal(pending.entries[0].pendingReason, pending.pendingReason);
  assert.deepEqual(pending.unresolvedNotices, []);
  assert.doesNotMatch(JSON.stringify([f.records, f.completions]), new RegExp(CANARY + "|" + DATE));
});

test("comparison refuses unsealed, mismatched receipt, foreign transcript and changed owner without leaking content", async () => {
  const f = await comparisonFixture();
  f.seal(false); assert.equal((await f.post()).status, 409); f.seal(true);
  assert.equal((await f.post({ courseId: f.courseId, transcript: { ...f.lecture.transcript, tenantId: "peer" } })).status, 403);
  f.replaceReceipt({ ...f.receipt(), snapshotRef: { ...f.receipt().snapshotRef, revisionId: "stale" } });
  assert.equal((await f.post()).status, 409);
  f.state.actor = f.peer;
  const changed = await f.post(); assert.notEqual(changed.status, 200);
  assert.doesNotMatch(await changed.text(), new RegExp(CANARY + "|" + DATE));
});

test("normal comparison command cannot survive a receipt or account change during audited execution", async () => {
  for (const change of ["receipt", "owner"] as const) {
    const f = await comparisonFixture();
    f.audit.complete = async () => {
      if (change === "owner") f.state.actor = f.peer;
      else f.replaceReceipt({ ...f.receipt(), sequence: f.receipt().sequence! + 1 });
    };
    const result = await f.post(); assert.notEqual(result.status, 200);
    assert.doesNotMatch(await result.text(), new RegExp(CANARY + "|" + DATE));
  }
});

test("enrollment and source binding changes at audit completion withhold a stored comparison", async () => {
  for (const change of ["enrollment", "binding"] as const) {
    const f = await comparisonFixture(), record = f.audit.record; let comparing = false;
    f.audit.record = async row => { comparing = row.actionId === "student.lecture-notices.compare"; return record(row); };
    f.audit.complete = async () => {
      if (comparing) await (change === "enrollment" ? f.enroll([]) : f.enroll(["01"], "replacement-source"));
    };
    assert.equal((await f.post()).status, 409);
  }
});

test("composed private digest action rechecks evidence after its audit completion", async () => {
  for (const revoke of [false, true]) {
    const f = await comparisonFixture();
    if (revoke) f.audit.complete = async () => {
      for (const key of await f.objects.list("memory/")) if (key.includes("/observed-originals/")) await f.objects.delete(key);
    };
    const response = await digestService.fetch(new Request("https://digest.internal/actions", {
      method: "POST", body: JSON.stringify({ ...f.owner, actionId: "lecture-notice.compare", requestId: "synthetic-comparison",
        input: { ...f.owner, runId: "synthetic", courseKey: f.courseId, snapshot: f.receipt().snapshotRef, transcript: f.lecture.transcript } }),
    }), { OBJECTS: f.objects, AUDIT: f.audit });
    assert.equal(response.status, revoke ? 403 : 200);
    const value = await response.json();
    if (revoke) assert.doesNotMatch(JSON.stringify(value), new RegExp(CANARY + "|" + DATE));
    else assert.equal(value.value.detail.entries[0].comparison.status, "video_only_as_of");
    assert.doesNotMatch(JSON.stringify(f.completions), new RegExp(CANARY + "|" + DATE));
  }
});

test("lecture GET withholds comparison if written evidence or the committed round changes during final enrollment read", async () => {
  for (const change of ["notice-grant", "round"] as const) {
    const f = await comparisonFixture();
    await f.collect(true); assert.equal((await f.post()).status, 200);
    const read = f.env.STUDENT_OVERVIEW.readOverview; let reads = 0;
    f.env.STUDENT_OVERVIEW.readOverview = async (...args) => {
      const result = await read(...args);
      if (++reads === 2) {
        if (change === "round") await f.collect(true);
        else for (const key of await f.objects.list("memory/")) {
          if (!key.includes("/observed-originals/")) continue;
          const row = await f.objects.get(key);
          if (row && JSON.parse(new TextDecoder().decode(row.body)).ref.artifactId.endsWith("/notice")) await f.objects.delete(key);
        }
      }
      return result;
    };
    const response = await f.send();
    assert.equal(response.status, 409);
    assert.doesNotMatch(await response.text(), new RegExp(CANARY + "|" + DATE));
  }
});

test("normal student comparison and readback remain within the remote budget with sixteen written notices", async () => {
  const f = await comparisonFixture(16); await f.collect(true);
  assert.equal((await f.post()).status, 200);
  assert.equal((await f.post()).status, 200);
  const response = await f.send(); assert.equal(response.status, 200);
  assert.equal((await response.json()).lectures[0].noticeComparison.entries[0].status, "matched");
});

test("normal lecture pages can reopen multiple saved comparisons without exhausting one request budget", async () => {
  const f = await studentLectureNoticesFixture({ videos: 2, notices: 16 });
  const seen: string[] = []; let cursor: string | null = null;
  do {
    const url = new URL("https://fixture.invalid/api/student/lectures"); url.searchParams.set("courseId", f.courseId);
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await gateway.fetch(new Request(url, { headers: { cookie: "__Host-lms-session=" + "q".repeat(43) } }), f.env);
    assert.equal(response.status, 200);
    const page = await response.json();
    for (const row of page.lectures) { assert.equal(row.noticeComparison.status, "ready"); seen.push(row.transcriptRef.artifactId); }
    cursor = page.cursor;
  } while (cursor);
  assert.equal(seen.length, 2); assert.equal(new Set(seen).size, 2);
});
