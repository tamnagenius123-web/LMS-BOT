import assert from "node:assert/strict";
import test from "node:test";
import { CollectionError } from "../packages/core/src/collection.js";
import { collectorCollectPort } from "../workers/gateway/src/student-connection.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

function observe(f: ReturnType<typeof studentCollectionFixture>) {
  const binding = f.env.COLLECTOR!;
  let response: Response;
  f.env.COLLECTOR = { async fetch(request) {
    const result = await binding.fetch(request);
    response = result.clone(); return result;
  } };
  return () => response;
}

test("the service adapter accepts only a known fault on an explicit refusal", async () => {
  const authority = { tenantId: "synthetic-tenant", userId: "synthetic-owner", sessionDigest: "a".repeat(64), generation: 1 };
  for (const [ok, fault, expected] of [[false, "reauth_required", "reauth_required"],
    [false, "unexpected-private-message", undefined], [true, "reauth_required", undefined]] as const) {
    const dispatch = collectorCollectPort({ fetch: async () => Response.json({ ok, reason: "synthetic refusal", fault }, { status: 403 }) });
    const result = await dispatch(authority.tenantId, authority.userId, authority);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.fault, expected);
  }
});

for (const mode of ["before", "during", "after"] as const) {
  test(`school expiry ${mode} timetable preparation is a typed refusal stored across restart`, async t => {
    const f = studentCollectionFixture(); t.after(f.close);
    const cookie = await f.connect(), sources = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
    const response = observe(f);
    let current = mode !== "before";
    f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
      const source = await sources.open(owner); assert.ok(source);
      return { ...source, current: async () => current, async timetable() {
        if (mode === "during") throw new CollectionError("reauth_required");
        const capture = await source.timetable!(); current = false; return capture;
      } };
    } };
    const result = await f.request("/api/student/collect", cookie, {});
    assert.equal(result.status, 200);
    assert.equal(response().status, 403);
    assert.equal((await response().json()).fault, "reauth_required");
    const view = await result.json();
    assert.equal(view.collection.status, "blocked");
    assert.equal(view.collection.fault, "reauth_required");
    assert.equal(view.collection.result, undefined);
    assert.deepEqual(f.calls, []);
    f.reopen();
    assert.deepEqual((await (await f.request("/api/student/connection", cookie)).json()).collection, view.collection);
  });
}

test("audit failure during an observed school refusal remains unavailable", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), sources = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  const response = observe(f);
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await sources.open(owner); assert.ok(source);
    return { ...source, async timetable() { throw new CollectionError("reauth_required"); } };
  } };
  f.collectorEnv.AUDIT = { record: async () => null, complete: async () => { throw new Error("synthetic audit outage"); } };
  const view = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(response().status, 503);
  assert.equal((await response().json()).fault, undefined);
  assert.equal(view.collection.fault, undefined);
});

test("an unavailable school status is not evidence of expiry", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), sources = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  const response = observe(f);
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await sources.open(owner); assert.ok(source);
    return { ...source, current: async () => null as unknown as boolean };
  } };
  const view = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(response().status, 503);
  assert.equal(view.collection.fault, undefined);
});

test("app revocation during a school refusal is not persisted as school expiry", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), sources = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  const response = observe(f);
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await sources.open(owner); assert.ok(source);
    return { ...source, async timetable() {
      assert.equal((await f.request("/api/student/disconnect", cookie, {})).status, 200);
      throw new CollectionError("reauth_required");
    } };
  } };
  assert.equal((await f.request("/api/student/collect", cookie, {})).status, 403);
  assert.equal(response().status, 403);
  assert.equal((await response().json()).fault, undefined);
  assert.equal((await (await f.request("/api/student/connection", cookie)).json()).state, "unconnected");
});

test("same-generation resume refusal retains the stored timetable and clears only after renewed collection", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), response = observe(f);
  for (const id of ["synthetic-source-101", "synthetic-source-102"]) f.faults.set(id, "auth-required");
  const first = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(first.collection.result.status, "awaiting-auth");
  f.faults.clear();
  const denied = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(response().status, 403);
  assert.equal(denied.collection.fault, "reauth_required");
  assert.deepEqual(denied.collection.result, first.collection.result);
  const overview = await (await f.request("/api/student/overview", cookie)).json();
  assert.equal(overview.status, "ready"); assert.equal(overview.courses.length, 2);
  f.reopen();
  assert.equal((await (await f.request("/api/student/connection", cookie)).json()).collection.fault, "reauth_required");
  const renewed = await f.connect(cookie);
  const ready = await (await f.request("/api/student/collect", renewed, {})).json();
  assert.equal(ready.collection.status, "committed");
  assert.equal(ready.collection.fault, undefined);
});

for (const priorReceipt of [false, true]) {
  test(`a delayed school refusal cannot overwrite a newer successful receipt (prior receipt: ${priorReceipt})`, async t => {
    const f = studentCollectionFixture(); t.after(f.close);
    const cookie = await f.connect();
    if (priorReceipt) assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.status, "committed");
    const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
    let valid = false;
    f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
      const opened = await source.open(owner); assert.ok(opened);
      return { ...opened, current: async () => valid };
    } };
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; }); t.after(() => release());
    const binding = f.env.COLLECTOR!;
    let holdFirst = true;
    f.env.COLLECTOR = { async fetch(request) {
      const response = await binding.fetch(request);
      if (holdFirst) { holdFirst = false; enter(); await held; }
      return response;
    } };
    const old = f.request("/api/student/collect", cookie, {});
    await entered; valid = true;
    const newest = await (await f.request("/api/student/collect", cookie, {})).json();
    assert.equal(newest.collection.status, "committed");
    release(); await old;
    f.reopen();
    const current = await (await f.request("/api/student/connection", cookie)).json();
    assert.deepEqual(current.collection, newest.collection);
    assert.equal(current.collection.fault, undefined);
  });
}
