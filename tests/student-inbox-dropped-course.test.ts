// U90: 수강정정 drops a course, and the next round re-reads the timetable before it fails at the school or is refused
// for a newly added course whose LMS link is not resolved yet. Until a round over the new course set commits, the
// last stored round still holds the dropped course. 수집함 keeps reading that round: the courses still in the
// timetable keep their items, and the dropped course is left out instead of making the whole inbox unreadable.
import assert from "node:assert/strict";
import test from "node:test";
import { CollectionError } from "../packages/core/src/collection.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

type Inbox = { courses: { courseKey: string; state: string; items: unknown[] }[] };
const code = (courseKey: string) => courseKey.split("/")[1];

async function droppedAfterRound(t: import("node:test").TestContext) {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect();
  const inbox = async () => {
    const response = await f.request("/api/student/inbox", cookie, { requestId: crypto.randomUUID() });
    return { status: response.status, body: await response.json().catch(() => null) as Inbox | null };
  };
  const first = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(first.collection.status, "committed");
  const before = await inbox();
  assert.equal(before.status, 200);
  return { f, cookie, inbox, before: before.body! };
}

function assertKeepsLastRound(after: { status: number; body: Inbox | null }, before: Inbox) {
  assert.equal(after.status, 200, "수집함 still reads the last stored round");
  const courses = after.body!.courses.map(c => [code(c.courseKey), c.state, c.items.length]);
  assert.ok(!courses.some(([c]) => c === "SYN-102"), `the dropped course is left out: ${JSON.stringify(courses)}`);
  const kept = before.courses.find(c => code(c.courseKey) === "SYN-101")!;
  assert.deepEqual(courses.find(([c]) => c === "SYN-101"), ["SYN-101", kept.state, kept.items.length],
    "the course still in the timetable keeps its items");
  assert.ok(kept.items.length > 0, "the kept course had items to keep");
}

test("a dropped course and a round that fails at the school after the timetable re-read: 수집함 keeps the last round", async t => {
  const { f, cookie, inbox, before } = await droppedAfterRound(t);
  f.enroll([101]);
  const open = f.collectorEnv.STUDENT_COLLECTION_SOURCE!.open;
  let checks = 0;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await open(owner);
    return source && { ...source, current: async () => { if (++checks > 2) throw new CollectionError("source_unavailable"); return source.current(); } };
  } };
  const second = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(second.collection.status, "blocked");
  assert.deepEqual((await (await f.request("/api/student/overview", cookie)).json()).courses.map((c: { name: string }) => c.name),
    ["합성 자료구조"], "the timetable was re-read before the round failed");
  assertKeepsLastRound(await inbox(), before);
});

test("a dropped course and a round refused for an added course whose LMS link is unresolved: 수집함 keeps the last round", async t => {
  const { f, cookie, inbox, before } = await droppedAfterRound(t);
  f.enroll([101, 103]);
  const open = f.collectorEnv.STUDENT_COLLECTION_SOURCE!.open;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await open(owner);
    return source && { ...source, async timetable() {
      const value = await source.timetable!();
      return { ...value, mappings: value.mappings.filter(m => m.courseCode !== "SYN-103") };
    } };
  } };
  const second = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.match(second.collection.reason, /정확한 학교 자료 연결을 확인하지 못했어요/);
  assertKeepsLastRound(await inbox(), before);
});

test("a course still in the timetable but bound to another LMS source still refuses the stored round", async t => {
  const { f, cookie, inbox } = await droppedAfterRound(t);
  const owner = await f.owner(cookie), capture = f.capture(owner.tenantId, owner.userId);
  const rebound = await f.timetables.sync({ ...capture, mappings: capture.mappings.map(m =>
    m.courseCode === "SYN-101" ? { ...m, sourceId: "synthetic-source-101-moved" } : m) });
  assert.ok(rebound, "the timetable re-sync published");
  const after = await inbox();
  assert.equal(after.status, 409, "U90 leaves out only courses that left the timetable; a re-bound course is not read");
});
