import assert from "node:assert/strict";
import test from "node:test";
import { studentCollectionFixture, COLLECTION_NOTICE } from "./student-collection-fixture.js";

test("the normal student collect route persists partial originals and retries only the failed course", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  assert.deepEqual(await f.vault.listHeads(owner.tenantId), []);
  assert.deepEqual(await f.originals.listRefs(owner), { refs: [], cursor: null });
  f.faults.set("synthetic-source-102", "unavailable");
  const first = await f.request("/api/student/collect", cookie, {});
  assert.equal(first.status, 200);
  const view = await first.json();
  assert.equal(view.collection.status, "blocked");
  assert.equal(view.collection.result.status, "partial");
  assert.deepEqual(view.collection.result.courses.map((c: { status: string }) => c.status), ["collected", "failed"]);
  const snapshot = await f.vault.readRevision(view.collection.result.snapshotRef);
  assert.ok(snapshot);
  assert.equal(view.collection.result.finishedAt, snapshot.observedAt);
  assert.ok(Date.parse(view.collection.result.startedAt) <= Date.parse(snapshot.observedAt));
  assert.equal(view.collection.result.baselineRoundId, undefined);
  assert.equal(view.collection.result.courses[0].added, 1);
  const observed = await f.originals.listRefs(owner);
  assert.equal(observed.refs.length, 1);
  assert.equal((await f.originals.readObserved(owner, observed.refs[0]!))!.data.body, COLLECTION_NOTICE);
  f.reopen(); f.faults.clear(); f.calls.length = 0;
  const second = await f.request("/api/student/collect", cookie, {});
  assert.equal(second.status, 200);
  const next = await second.json();
  assert.equal(next.collection.status, "committed");
  assert.equal(next.collection.result.status, "collected");
  assert.equal(next.collection.result.baselineRoundId, view.collection.result.roundId);
  // U94: the retry did not read SYN-101, so its counts are 모름 (null), not 0.
  assert.deepEqual(next.collection.result.courses.map((c: { added: number | null; changed: number | null }) => [c.added, c.changed]), [[null, null], [1, 0]]);
  const readback = await f.request("/api/student/connection", cookie);
  assert.deepEqual((await readback.json()).collection.result, next.collection.result);
  assert.deepEqual([...new Set(f.calls.map(c => c.target.sourceId))], ["synthetic-source-102"]);
  assert.equal((await f.originals.listRefs(owner)).refs.length, 2);
  assert.ok(await f.vault.readRevision(next.collection.result.snapshotRef));
});

test("school authentication resumes only after reconnect and preserves already collected courses", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  f.faults.set("synthetic-source-102", "auth-required");
  const first = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(first.collection.result.status, "partial");
  assert.deepEqual(first.collection.result.courses.map((c: { status: string }) => c.status), ["collected", "awaiting-auth"]);
  f.faults.clear(); f.calls.length = 0;
  const refused = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(refused.collection.status, "blocked");
  assert.match(refused.collection.reason, /학교 로그인을 다시 확인/);
  assert.equal(f.calls.length, 0);
  assert.equal(refused.collection.result.sequence, first.collection.result.sequence);
  const replacement = await f.connect(cookie);
  assert.deepEqual(await f.owner(replacement), owner);
  const resumed = await (await f.request("/api/student/collect", replacement, {})).json();
  assert.equal(resumed.collection.result.status, "collected");
  assert.ok(resumed.collection.result.sequence > first.collection.result.sequence);
  assert.deepEqual([...new Set(f.calls.map(c => c.target.sourceId))], ["synthetic-source-102"]);
  assert.equal((await f.originals.listRefs(owner)).refs.length, 2);
});

// U53: 수강정정 or a new term changes the course set. A completed round is not a scope to continue, so a changed
// set starts a fresh round: courses in both rounds keep their diff baseline, an added course has none (not
// diffable, so its first notices are not counted as 새로), and a dropped course is no longer collected but keeps
// its stored originals.
type Counted = { courseKey: string; added: number | null; changed: number | null };
const counts = (result: { courses: Counted[] }) => result.courses.map(c => [c.courseKey.split("/")[1], c.added, c.changed]);

test("a changed course set after a completed round starts a fresh round against the courses both rounds share", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const first = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(first.collection.result.status, "collected");

  f.enroll([101, 102, 103]); f.calls.length = 0;
  const added = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(added.collection.status, "committed", added.collection.reason);
  assert.equal(added.collection.result.status, "collected");
  assert.equal(added.collection.result.baselineRoundId, first.collection.result.roundId);
  assert.deepEqual(counts(added.collection.result), [["SYN-101", 0, 0], ["SYN-102", 0, 0], ["SYN-103", null, null]]);
  assert.deepEqual([...new Set(f.calls.map(c => c.target.sourceId))].sort(),
    ["synthetic-source-101", "synthetic-source-102", "synthetic-source-103"]);
  assert.equal((await f.originals.listRefs(owner)).refs.length, 3);

  f.enroll([101, 103]); f.calls.length = 0;
  const dropped = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(dropped.collection.status, "committed", dropped.collection.reason);
  assert.equal(dropped.collection.result.baselineRoundId, added.collection.result.roundId);
  assert.deepEqual(counts(dropped.collection.result), [["SYN-101", 0, 0], ["SYN-103", 0, 0]]);
  assert.ok(!f.calls.some(c => c.target.sourceId === "synthetic-source-102"));
  assert.equal((await f.originals.listRefs(owner)).refs.length, 3, "a dropped course keeps its stored originals");
  const readback = await f.request("/api/student/connection", cookie);
  assert.deepEqual((await readback.json()).collection.result, dropped.collection.result);
});

test("an interrupted round whose course set changed is sealed under its own courses, then a fresh round runs", { timeout: 30_000 }, async t => {
  const f = studentCollectionFixture(); f.env.DIGEST = undefined; t.after(f.close);
  f.collectorEnv.FANOUT_POLICY = { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 50 };
  const cookie = await f.connect(), owner = await f.owner(cookie);
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }), reached = new Promise<void>(resolve => { entered = resolve; });
  t.after(() => release());
  let bodies = 0;
  f.blockBody(async () => { if (++bodies === 2) { entered(); await gate; } });
  const interrupted = f.request("/api/student/collect", cookie, {});
  await reached;
  const replacement = await f.connect(cookie);
  release();
  assert.equal((await interrupted).status, 403);

  f.enroll([101, 102, 103]); f.reopen(); f.blockBody(undefined); f.calls.length = 0;
  const fresh = await (await f.request("/api/student/collect", replacement, {})).json();
  assert.equal(fresh.collection.status, "committed", fresh.collection.reason);
  assert.equal(fresh.collection.result.status, "collected");
  assert.deepEqual(counts(fresh.collection.result).map(([code, a]) => [code, a === null]),
    [["SYN-101", false], ["SYN-102", false], ["SYN-103", true]]);
  const namespace = (await import("../packages/vault/src/collection-store.js")).collectionNamespace;
  const sealed = await f.vault.readHead(owner.tenantId,
    `${await namespace(owner)}/collection/${encodeURIComponent(fresh.collection.result.baselineRoundId)}`);
  assert.ok(sealed, "the interrupted round is sealed and is the fresh round's baseline");
  assert.equal((sealed.data as { status: string }).status, "partial");
  assert.equal((sealed.data as { targetCourses: unknown[] }).targetCourses.length, 2, "sealed under its own two courses");
});

test("a crash after the interrupted round is sealed is safe to retry: it is sealed once and never lost", { timeout: 60_000 }, async t => {
  const f = studentCollectionFixture(); f.env.DIGEST = undefined; t.after(f.close);
  f.collectorEnv.FANOUT_POLICY = { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 50 };
  let cookie = await f.connect();
  const owner = await f.owner(cookie);
  const { collectionNamespace } = await import("../packages/vault/src/collection-store.js");
  const namespace = await collectionNamespace(owner), runsKey = `student-collection-runs/${encodeURIComponent(owner.tenantId)}/${namespace}`;
  const runs = async () => JSON.parse(new TextDecoder().decode((await f.objects.get(runsKey))!.body)) as
    { active: { roundId: string } | null; last: { roundId: string } | null };
  const head = (roundId: string) => f.vault.readHead(owner.tenantId, `${namespace}/collection/${encodeURIComponent(roundId)}`);
  // Interrupts the next round at its `at`-th body read by replacing the connection, as a crash or a lost lease would.
  const interrupt = async (at: number) => {
    let release!: () => void, entered!: () => void, bodies = 0;
    const gate = new Promise<void>(resolve => { release = resolve; }), reached = new Promise<void>(resolve => { entered = resolve; });
    t.after(() => release());
    f.blockBody(async () => { if (++bodies === at) { entered(); await gate; } });
    const pending = f.request("/api/student/collect", cookie, {});
    await reached;
    const roundId = (await runs()).active!.roundId;
    cookie = await f.connect(cookie);
    release();
    assert.equal((await pending).status, 403);
    f.reopen(); f.blockBody(undefined);
    return roundId;
  };

  const a = await interrupt(2);                // round A over 101,102 is interrupted
  f.enroll([101, 102, 103]);
  const b = await interrupt(1);                // round B seals A, then crashes before it finishes
  const sealed = await head(a);
  assert.ok(sealed, "A was sealed before B crashed");
  assert.equal((sealed.data as { targetCourses: unknown[] }).targetCourses.length, 2);

  f.calls.length = 0;
  const c = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(c.collection.status, "committed", c.collection.reason);
  assert.equal(c.collection.result.courses.length, 3);
  assert.equal(c.collection.result.baselineRoundId, b, "the retry continues from B, not from A again");
  const after = await head(a);
  assert.equal(after?.revisionId, sealed.revisionId, "A is sealed once and kept");
  assert.equal((await runs()).last?.roundId, c.collection.result.roundId);
});

// U94: one course that fails on every round (an LMS course answering 404) used to put every later round into
// retry-failed, which reads only the failed course and copies the others: the healthy courses were never read again,
// and their copied results counted 0 new items. A partial round now gets one bounded retry; after that, rounds run
// fresh again. A course a round did not read reports 모름 (null), never 0.
test("a course that keeps failing does not freeze the others, and a course not read this round is 모름, not 0", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const open = f.collectorEnv.STUDENT_COLLECTION_SOURCE!.open;
  let extra = false;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(who) {
    const source = await open(who); if (!source) return source;
    return { ...source, source: { ...source.source, async list(target, cursor) {
      const page = await source.source.list(target, cursor);
      return extra && target.sourceId === "synthetic-source-101"
        ? { ...page, items: [...page.items, { itemId: "notice-2", modifiedAt: "2099-01-02T00:00:00Z", kind: "notice" as const }] } : page;
    } } };
  } };
  f.faults.set("synthetic-source-102", "unavailable");      // SYN-102 fails on every round
  const collect = async () => (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const first = await collect();
  assert.equal(first.courses[0].added, 1);
  extra = true;                                              // the school posts a new notice in the healthy SYN-101
  f.calls.length = 0;
  const retry = await collect();                             // the one bounded retry reads only the failed course
  assert.deepEqual([...new Set(f.calls.map(c => c.target.sourceId))], ["synthetic-source-102"]);
  assert.deepEqual(counts(retry)[0], ["SYN-101", null, null], "a course the retry did not read is 모름, never 0");
  f.calls.length = 0;
  const fresh = await collect();                             // then a fresh round reads every course again
  assert.ok(f.calls.some(c => c.target.sourceId === "synthetic-source-101"), "the healthy course is read again");
  assert.deepEqual(counts(fresh)[0], ["SYN-101", 1, 0], "its new notice is counted");
  const inbox = await (await f.request("/api/student/inbox", cookie, { requestId: crypto.randomUUID() })).json();
  const known = inbox.courses.find((c: { courseKey: string }) => c.courseKey.endsWith("/SYN-101/01"));
  assert.equal(known.state, "known"); assert.equal(known.items.length, 1, "수집함 lists the new notice");
  assert.ok(owner.tenantId);
});

// U129: the school moves a course to another LMS course mid-term (its binding's sourceId changes). The new source's
// ledger is not the old one's continuation: the course has no comparable baseline, so its counts are 모름, not its
// whole history as new, and no removal is claimed from the old source. 수집함 stays readable for every course.
test("a course re-linked to another LMS source has no baseline: 모름, not N new, and 수집함 stays readable", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect();
  const first = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(first.collection.status, "committed");
  const open = f.collectorEnv.STUDENT_COLLECTION_SOURCE!.open;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await open(owner);
    return source && { ...source, source: { ...source.source,
      async list(target, cursor) {               // another LMS course has its own (global) item ids
        const page = await source.source.list(target, cursor);
        return target.sourceId === "synthetic-source-101b" ? { ...page, items: page.items.map(i => ({ ...i, itemId: "moved-" + i.itemId })) } : page;
      },
      async body(target, header) { return source.source.body(target, header); } },
      async timetable() {
        const value = await source.timetable!();
        return { ...value, mappings: value.mappings.map(m => m.courseCode === "SYN-101" ? { ...m, sourceId: "synthetic-source-101b" } : m) };
      } };
  } };
  const second = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(second.collection.status, "committed", second.collection.reason);
  assert.deepEqual(counts(second.collection.result), [["SYN-101", null, null], ["SYN-102", 0, 0]]);
  const inbox = await f.request("/api/student/inbox", cookie, { requestId: crypto.randomUUID() });
  assert.equal(inbox.status, 200, "수집함 is readable after the re-link");
});
