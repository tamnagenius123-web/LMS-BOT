import assert from "node:assert/strict";
import test from "node:test";
import { refKey } from "../packages/contracts/src/artifacts.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { PersistentCollectionStore } from "../packages/vault/src/collection-store.js";
import { studentCollectionFixture, COLLECTION_TERM } from "./student-collection-fixture.js";

test("audit admission failure prevents school timetable reads and learning-data publication", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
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
  assert.deepEqual(await f.vault.listHeads(owner.tenantId), []);
  assert.deepEqual(await f.originals.listRefs(owner), { refs: [], cursor: null });
  assert.deepEqual(await f.objects.list("collection-state/"), []);
  assert.deepEqual(await f.objects.list("obj/"), []);
});

test("a different attested school owner is rejected before the timetable is read", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  let timetableReads = 0;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(scope) {
    const opened = await source.open(scope);
    assert.ok(opened?.timetable);
    return { ...opened, owner: { ...scope, userId: "other-synthetic-student" },
      async timetable() { timetableReads++; return opened.timetable!(); } };
  } };
  const response = await f.request("/api/student/collect", cookie, {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).collection.status, "blocked");
  assert.equal(timetableReads, 0);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(await f.vault.listHeads(owner.tenantId), []);
});

test("school timetable captures cannot supply server-owned fields before publication", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  for (const extra of [{ tenantId: owner.tenantId }, { userId: owner.userId }, { syncId: "school-supplied" }]) {
    f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(scope) {
      const opened = await source.open(scope);
      assert.ok(opened?.timetable);
      return { ...opened, async timetable() { return { ...await opened.timetable!(), ...extra }; } };
    } };
    const response = await f.request("/api/student/collect", cookie, {});
    assert.equal(response.status, 200);
    const view = await response.json();
    assert.equal(view.collection.status, "blocked");
    assert.equal(view.collection.result, undefined);
    assert.deepEqual(await f.vault.listHeads(owner.tenantId), []);
    assert.deepEqual(f.calls, []);
  }

  f.collectorEnv.STUDENT_COLLECTION_SOURCE = source;
  const retry = await f.request("/api/student/collect", cookie, {});
  assert.equal((await retry.json()).collection.result.status, "collected");
});

test("the execution lease prevents a second same-generation capture while the first sync is pending", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  let captures = 0;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(scope) {
    const opened = await source.open(scope);
    assert.ok(opened?.timetable);
    return { ...opened, async timetable() { captures++; return opened.timetable!(); } };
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
  const first = f.request("/api/student/collect", cookie, {});
  let completed: Response;
  try {
    await waiting;
    assert.equal(captures, 1);
    const second = await f.request("/api/student/collect", cookie, {});
    assert.equal(second.status, 200);
    const view = await second.json();
    assert.equal(captures, 1, "a concurrent request must not fetch another timetable before owning the execution lease");
    assert.equal(view.collection.status, "blocked");
    assert.match(view.collection.reason, /진행 중/);
    assert.deepEqual(f.calls, [], "the pending preparation has not dispatched either course");
  } finally { release(); completed = await first; }
  assert.equal(completed.status, 200);
  const result = await completed.json();
  assert.equal(result.collection.status, "committed");
  assert.equal(result.collection.result.status, "collected");
  const artifacts = await Promise.all((await f.vault.listHeads(owner.tenantId)).map(ref => f.vault.readRevision(ref)));
  assert.equal(artifacts.filter(artifact => artifact?.kind === "CollectionSnapshot").length, 1);
  assert.equal(captures, 1);
});

test("a failed preparation preserves the interrupted predecessor for the next healthy retry", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const audit = new ObjectAudit(f.objects);
  f.collectorEnv.AUDIT = { record: record => audit.record(record), async complete(tenant, requestId, outcome) {
    if (!requestId.includes("/prepare/")) throw new Error("synthetic collection outcome audit failure");
    return audit.complete(tenant, requestId, outcome);
  } };
  const interrupted = await f.request("/api/student/collect", cookie, {});
  assert.equal((await interrupted.json()).collection.status, "blocked");
  const stored = await Promise.all((await f.vault.listHeads(owner.tenantId)).map(ref => f.vault.readRevision(ref)));
  const snapshot = stored.find(artifact => artifact?.kind === "CollectionSnapshot");
  assert.ok(snapshot, "the first round committed before its audit completion failed");
  const originals = stored.filter(artifact => artifact?.kind === "RawItem");
  assert.equal(originals.length, 2);
  f.collectorEnv.AUDIT = { async record() { throw new Error("synthetic preparation admission failure"); }, async complete() {} };
  const preparationFailed = await f.request("/api/student/collect", cookie, {});
  assert.equal((await preparationFailed.json()).collection.status, "blocked");
  delete f.collectorEnv.AUDIT;
  const healthy = await f.request("/api/student/collect", cookie, {});
  assert.equal(healthy.status, 200);
  const view = await healthy.json();
  assert.equal(view.collection.status, "committed");
  assert.equal(view.collection.result.status, "collected");
  assert.ok(await f.vault.readRevision(snapshot));
  for (const original of originals) assert.ok(await f.originals.readObserved(owner, original!));
  assert.deepEqual((await f.originals.listRefs(owner)).refs.map(refKey).sort(), originals.map(original => refKey(original!)).sort());
});

test("an old awaiting-auth reply cannot clear the replacement connection's active collection", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect();
  f.faults.set("synthetic-source-101", "auth-required");
  f.faults.set("synthetic-source-102", "auth-required");
  const initial = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(initial.collection.result.status, "awaiting-auth");
  let pauseNextRegistryRead = false, paused = false;
  let enterRead!: () => void, releaseRead!: () => void, enterBody!: () => void, releaseBody!: () => void;
  const readWaiting = new Promise<void>(resolve => { enterRead = resolve; });
  const readResume = new Promise<void>(resolve => { releaseRead = resolve; });
  const bodyWaiting = new Promise<void>(resolve => { enterBody = resolve; });
  const bodyResume = new Promise<void>(resolve => { releaseBody = resolve; });
  // Keep the actual snapshot read; pause only the registry boundary after it resolves.
  const load = PersistentCollectionStore.prototype.loadSnapshot;
  t.mock.method(PersistentCollectionStore.prototype, "loadSnapshot", async function(this: PersistentCollectionStore,
    ...args: Parameters<PersistentCollectionStore["loadSnapshot"]>) {
    const snapshot = await load.apply(this, args);
    if (!paused && args[1] === initial.collection.result.roundId) pauseNextRegistryRead = true;
    return snapshot;
  });
  f.collectorEnv.OBJECTS = { ...f.objects, async get(key) {
    if (!paused && pauseNextRegistryRead && key.startsWith("student-collection-runs/")) {
      paused = true; enterRead(); await readResume;
    }
    return f.objects.get(key);
  } };
  const stale = f.request("/api/student/collect", cookie, {});
  let replacement: Promise<Response> | undefined;
  try {
    await readWaiting;
    const currentCookie = await f.connect(cookie);
    f.faults.clear();
    f.blockBody(async () => { enterBody(); await bodyResume; });
    replacement = f.request("/api/student/collect", currentCookie, {});
    await bodyWaiting;
    releaseRead();
    assert.equal((await stale).status, 403);
    releaseBody();
    const current = await replacement;
    assert.equal(current.status, 200);
    assert.equal((await current.json()).collection.result.status, "collected");
  } finally { releaseRead(); releaseBody(); await stale; await replacement; }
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
