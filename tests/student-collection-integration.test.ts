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
  assert.deepEqual(next.collection.result.courses.map((c: { added: number; changed: number }) => [c.added, c.changed]), [[0, 0], [1, 0]]);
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
