import assert from "node:assert/strict";
import test from "node:test";
import { readStudentLectureNotices } from "../workers/gateway/src/student-lecture-notices.js";
import { studentLectureNoticesFixture as fixture, DATE } from "./student-lecture-notices-fixture.js";
import { NOW, CANARY } from "./student-lectures-fixture.js";

test("normal inbox and calendar routes project stored spoken evidence without making it a written notice or confirmed event", async () => {
  const f = await fixture();
  for (const path of ["inbox", "calendar"]) {
    const response = await f.request(path); assert.equal(response.status, 200, path);
    const page = await response.json(), comparison = page.lectureComparisons;
    assert.equal(comparison.state, "ready"); assert.equal(comparison.cursor, null); assert.equal(comparison.items.length, 1);
    const row = comparison.items[0];
    assert.equal(row.status, "video_only_as_of"); assert.equal(row.quote, DATE); assert.equal(row.date, "2099-12-04");
    assert.equal(row.asOf, NOW); assert.deepEqual(row.transcript, f.lecture.transcript);
    assert.deepEqual([row.startSeconds, row.endSeconds], [0, 30]);
    assert.doesNotMatch(JSON.stringify(comparison), new RegExp(CANARY + "|fixture:source|objectKey|sourceLocator"));
    if (path === "inbox") assert.deepEqual(page.courses.flatMap((course: { items: unknown[] }) => course.items), []);
    else assert.deepEqual(page.events, []);
  }
});

test("a later written date replaces the same comparison id even when the lecture has no new raw revision", async () => {
  const f = await fixture(), first = await f.read();
  assert.equal(first.page.items.length, 1); const id = first.page.items[0]!.id;
  const next = await f.collect(true);
  assert.ok(!next.data.results[0]!.snapshot.newRevisionRefs.some(ref => ref.artifactId === f.source.artifactId));
  await f.compare();
  for (const path of ["inbox", "calendar"]) {
    const response = await f.request(path); assert.equal(response.status, 200, path);
    const rows = (await response.json()).lectureComparisons.items;
    assert.equal(rows.length, 1); assert.equal(rows[0].id, id); assert.equal(rows[0].status, "matched");
  }
});

test("an incomplete actual scan exposes saved pending evidence and an absent comparison remains empty", async () => {
  const f = await fixture({ incomplete: true }), result = await f.read();
  assert.equal(result.page.state, "ready"); assert.equal(result.page.items.length, 1);
  assert.equal(result.page.items[0]!.status, "comparison_pending"); assert.ok(await result.fence());
  const absent = await fixture({ saved: false });
  assert.deepEqual((await absent.read()).page, { items: [], cursor: null, state: "ready" });
});

test("comparison continuation scans sixteen latest raw candidates independently of the written inbox cursor", async () => {
  const f = await fixture({ materials: 16 });
  const first = await f.read(); assert.equal(first.page.items.length, 0); assert.ok(first.page.cursor);
  const next = await f.read(first.page.cursor); assert.equal(next.page.items.length, 1); assert.equal(next.page.cursor, null);
  const response = await f.request("inbox", { comparisonCursor: first.page.cursor }); assert.equal(response.status, 200);
  const page = await response.json(); assert.equal(page.lectureComparisons.items.length, 1);
  assert.ok(page.cursor); assert.equal(page.roundId, f.receipt().roundId); assert.equal(page.sequence, f.receipt().sequence);
  assert.equal((await f.read(first.page.cursor.slice(0, -2) + "zz")).page.state, "unavailable");
  await f.collect(); assert.equal((await f.read(first.page.cursor)).page.state, "unavailable");
});

test("final projection fences withhold a changed receipt, revoked original, changed head or current course binding", async () => {
  for (const change of ["receipt", "grant", "head", "binding"] as const) {
    const f = await fixture(), projection = await f.read(); assert.equal(projection.page.items.length, 1);
    if (change === "receipt") f.setReceipt({ ...f.receipt(), sequence: f.receipt().sequence! + 1 });
    if (change === "grant") for (const key of await f.objects.list("memory/")) await f.objects.delete(key);
    if (change === "head") await f.vault.deleteHead(f.owner.tenantId, f.lecture.transcript!.artifactId);
    if (change === "binding") await f.enroll(["01"], "changed-source");
    assert.equal(await projection.fence(), false);
    assert.equal((await f.read()).page.items.length, 0);
  }
});

test("projection reads never write artifacts and another owner or an over-budget snapshot receives no comparison", async () => {
  const f = await fixture(); let writes = 0;
  const bucket = { ...f.bucket, async put(...args: Parameters<typeof f.bucket.put>) { writes++; return f.bucket.put(...args); } };
  const args = { bucket, owner: f.owner, overview: f.env.STUDENT_OVERVIEW, receipt: async () => f.receipt(), authorize: async () => {}, generation: 1 };
  const projection = await readStudentLectureNotices(args); assert.equal(projection.page.items.length, 1); assert.ok(await projection.fence());
  assert.equal(writes, 0);
  assert.equal((await readStudentLectureNotices({ ...args, owner: f.peer })).page.items.length, 0);
  const oversized = { ...bucket, async head(key: string) { const head = await bucket.head(key); return head && { ...head, size: 2_000_001 }; } };
  assert.deepEqual((await readStudentLectureNotices({ ...args, bucket: oversized })).page, { items: [], cursor: null, state: "unavailable" });
});

test("a notice grant revoked by the final receipt read cannot disclose its saved comparison", async () => {
  const f = await fixture(); await f.collect(true); await f.compare();
  let receipts = 0;
  const projection = await readStudentLectureNotices({ bucket: f.bucket, owner: f.owner, overview: f.env.STUDENT_OVERVIEW,
    authorize: async () => {}, receipt: async () => {
      if (++receipts === 3) {
        for (const key of await f.objects.list("memory/")) {
          const value = await f.objects.get(key);
          if (value && new TextDecoder().decode(value.body).includes("/raw/source01/notice")) await f.objects.delete(key);
        }
      }
      return f.receipt();
    } });
  assert.equal(projection.page.items.length, 1);
  assert.equal(await projection.fence(), false);
});

test("a source binding replaced by the final receipt read invalidates the prepared comparison", async () => {
  const f = await fixture(); let receipts = 0;
  const projection = await readStudentLectureNotices({ bucket: f.bucket, owner: f.owner, overview: f.env.STUDENT_OVERVIEW,
    authorize: async () => {}, receipt: async () => {
      if (++receipts === 3) await f.enroll(["01"], "replacement-source");
      return f.receipt();
    } });
  assert.equal(projection.page.items.length, 1);
  assert.equal(await projection.fence(), false);
});

test("two saved lectures with sixteen written notices progress through bounded comparison pages", async () => {
  const f = await fixture({ videos: 2, notices: 16 });
  for (const path of ["inbox", "calendar"]) {
    const found = new Set<string>(); let cursor: string | undefined, pages = 0;
    do {
      const response = await f.request(path, cursor ? { comparisonCursor: cursor } : {}); assert.equal(response.status, 200, path);
      const page = (await response.json()).lectureComparisons;
      assert.equal(page.state, "ready"); assert.ok(page.items.length <= 1);
      for (const row of page.items) { assert.ok(!found.has(row.id)); found.add(row.id); }
      cursor = page.cursor ?? undefined;
      assert.ok(++pages <= 3);
    } while (cursor);
    assert.equal(found.size, 2); assert.equal(pages, 3);
  }
});

test("inbox rechecks written original grants after comparison receipt and evidence reads", async () => {
  const f = await fixture(); await f.collect(true); await f.compare();
  const connection = f.env.STUDENT_CONNECTION, original = connection.connectionStatus.bind(connection); let reads = 0;
  connection.connectionStatus = async (...args) => {
    const value = await original(...args);
    if (++reads === 5) for (const key of await f.objects.list("memory/")) {
      const grant = await f.objects.get(key);
      if (grant && new TextDecoder().decode(grant.body).includes("/raw/source01/notice")) await f.objects.delete(key);
    }
    return value;
  };
  const response = await f.request("inbox");
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {});
});
