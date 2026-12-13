import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { CollectionError } from "../packages/core/src/collection.js";
import { studentCollectionFixture, COLLECTION_TERM } from "./student-collection-fixture.js";

// U57: a notice or assignment the school deleted keeps its stored revision, but its dates stop being proposed.
type SchoolItem = Pick<RawItem, "itemId" | "kind" | "title" | "body" | "modifiedAt" | "dueAt">;
const course = COLLECTION_TERM + "/SYN-101/01";
interface DateSource { artifactId: string; revisionId: string; title: string; kind: string; dates: { text: string }[];
  lmsDeadline?: object; removed?: true }

function fixture(t: TestContext) {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("external network forbidden"); });
  const f = studentCollectionFixture({ courses: 1 }); t.after(f.close);
  const school: SchoolItem[] = [
    { itemId: "exam", kind: "notice", title: "합성 시험 공지", body: "중간고사는 2099년 3월 10일에 봅니다.", modifiedAt: "2099-01-01T00:00:00Z" },
    { itemId: "report", kind: "assignment", title: "합성 보고서", body: "보고서는 2099년 3월 12일까지 제출하세요.",
      modifiedAt: "2099-01-01T00:00:00Z", dueAt: "2099-03-12T14:59:59Z" },
    { itemId: "room", kind: "notice", title: "합성 강의실", body: "2099년 3월 11일부터 강의실이 바뀝니다.", modifiedAt: "2099-01-01T00:00:00Z" },
  ];
  let fault: CollectionError | null = null;
  const original = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await original.open(owner); assert.ok(source);
    return { ...source, source: {
      async list() {
        if (fault) throw fault;
        return { items: school.map(({ itemId, kind, modifiedAt }) => ({ itemId, kind, modifiedAt })), nextCursor: null };
      },
      async body(target, header) {
        const value = school.find(item => item.itemId === header.itemId); assert.ok(value);
        return { ...target, ...value, bodyFetched: true as const, attachments: [], sourceLocator: "https://school.synthetic.invalid/" + value.itemId };
      },
    } };
  } };
  const collect = async (cookie: string) => {
    const response = await f.request("/api/student/collect", cookie, {}); assert.equal(response.status, 200);
    return (await response.json()).collection.result as StudentCollectionResult;
  };
  const dates = async (cookie: string) => {
    const sources: DateSource[] = [];
    let cursor: string | undefined;
    do {
      const response = await f.request("/api/student/course-notices", cookie, { action: "dates", requestId: crypto.randomUUID(), courseKey: course, cursor });
      assert.equal(response.status, 200);
      const page = await response.json() as { sources: DateSource[]; cursor: string | null };
      sources.push(...page.sources); cursor = page.cursor ?? undefined;
    } while (cursor);
    return new Map(sources.map(source => [source.title, source]));
  };
  const remove = (itemId: string) => school.splice(school.findIndex(item => item.itemId === itemId), 1);
  return { ...f, school, collect, dates, remove, fail: (value: CollectionError | null) => { fault = value; } };
}

test("a deleted notice and a deleted assignment offer neither body dates nor an LMS 마감 row; the rest are unchanged", async t => {
  const f = fixture(t), cookie = await f.connect();
  await f.collect(cookie);
  const before = await f.dates(cookie);
  assert.equal(before.get("합성 시험 공지")!.dates.length, 1);
  assert.ok(before.get("합성 보고서")!.lmsDeadline);
  f.remove("exam"); f.remove("report");
  await f.collect(cookie);
  const after = await f.dates(cookie);
  for (const title of ["합성 시험 공지", "합성 보고서"]) {
    const source = after.get(title)!;
    assert.equal(source.removed, true, title + " is marked removed");
    assert.deepEqual(source.dates, [], title + " offers no body dates");
    assert.equal("lmsDeadline" in source, false, title + " offers no LMS 마감 row");
    assert.equal("cancellation" in source, false, title + " offers no stored 휴강 evidence");
    assert.equal(source.revisionId, before.get(title)!.revisionId, "the stored revision is kept and cited");
  }
  assert.deepEqual(after.get("합성 강의실"), before.get("합성 강의실"));
});

test("a later round that cannot list the course keeps the last complete scan's deletions", async t => {
  const f = fixture(t), cookie = await f.connect();
  await f.collect(cookie);
  f.remove("exam");
  await f.collect(cookie);
  f.fail(new CollectionError("reauth_required"));
  assert.equal((await f.collect(cookie)).status, "awaiting-auth");
  f.fail(new CollectionError("source_unavailable"));
  assert.notEqual((await f.collect(cookie)).status, "collected", "two rounds in a row could not list the course");
  const after = await f.dates(cookie);
  assert.equal(after.get("합성 시험 공지")!.removed, true);
  assert.deepEqual(after.get("합성 시험 공지")!.dates, []);
  assert.equal(after.get("합성 강의실")!.dates.length, 1);
});

test("a first collection marks nothing removed, so every stored date is still proposed", async t => {
  const f = fixture(t), cookie = await f.connect();
  await f.collect(cookie);
  const view = await f.dates(cookie);
  assert.ok([...view.values()].every(source => !source.removed));
});
