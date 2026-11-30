import assert from "node:assert/strict";
import test from "node:test";
import { studentCollectionFixture, COLLECTION_TERM } from "./student-collection-fixture.js";

test("audit admission failure prevents school timetable reads and any collection storage", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect();
  const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  let captures = 0;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(scope) {
    const opened = await source.open(scope);
    assert.ok(opened?.timetable);
    return { ...opened, async timetable() { captures++; return opened.timetable!(); } };
  } };
  f.collectorEnv.AUDIT = { async record() { throw new Error("synthetic audit unavailable"); }, async complete() {} };
  const response = await f.request("/api/student/collect", cookie, {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).collection.status, "blocked");
  assert.equal(captures, 0);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(await f.objects.list(""), []);
});

test("a revoked first sync cannot retry a head conflict over a newer connection's timetable", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  let title = "Earlier synthetic timetable";
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(scope) {
    const opened = await source.open(scope), capturedTitle = title;
    assert.ok(opened?.timetable);
    return { ...opened, async timetable() {
      const capture = await opened.timetable!();
      return { ...capture, capture: { ...capture.capture, records: capture.capture.records.map((record, index) =>
        index === 0 ? { ...record, title: capturedTitle } : record) } };
    } };
  } };
  let entered!: () => void, release!: () => void, held = false;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const resumed = new Promise<void>(resolve => { release = resolve; });
  f.collectorEnv.OBJECTS = { ...f.objects, async putIfMatch(key, body, etag) {
    if (!held && key.startsWith("head/") && key.includes("/timetable")) {
      held = true; entered(); await resumed;
    }
    return f.objects.putIfMatch(key, body, etag);
  } };
  const earlier = f.request("/api/student/collect", cookie, {});
  let stale: Response;
  try {
    await waiting;
    title = "Current synthetic timetable";
    const replacement = await f.connect(cookie);
    const current = await f.request("/api/student/collect", replacement, {});
    assert.equal(current.status, 200);
    assert.equal((await current.json()).collection.result.status, "collected");
    const before = await f.timetables.read({ ...owner, term: COLLECTION_TERM });
    assert.equal(before.status, "found");
    if (before.status === "found") assert.equal(before.timetable.courses[0]!.title, title);
  } finally { release(); stale = await earlier; }
  assert.notEqual(stale.status, 200);
  const after = await f.timetables.read({ ...owner, term: COLLECTION_TERM });
  assert.equal(after.status, "found");
  if (after.status === "found") {
    assert.equal(after.timetable.courses[0]!.title, title);
    assert.equal(after.bindings.length, 2);
  }
});
