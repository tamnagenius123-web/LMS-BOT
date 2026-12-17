import assert from "node:assert/strict";
import test from "node:test";
import { studentInboxSchema } from "../packages/contracts/src/student-inbox.js";
import { loadStudentInbox } from "../apps/web/src/student-inbox.js";
import gateway from "../workers/gateway/src/index.js";
import { COLLECTION_ORIGIN, studentCollectionFixture } from "./student-collection-fixture.js";

test("a tab opened before the rollout and a fresh tab both read the first collection", async t => {
  const f = studentCollectionFixture({ bodies: { "101": '<img src="data:image/png;base64,YQ==">' } });
  t.after(f.close);
  const cookie = await f.connect();
  const collected = await f.request("/api/student/collect", cookie, {});
  assert.equal(collected.status, 200);
  const fetcher: typeof fetch = async (_url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("origin", COLLECTION_ORIGIN);
    headers.set("cookie", cookie);
    return gateway.fetch(new Request(COLLECTION_ORIGIN + "/api/student/inbox", { ...init, headers }), f.env);
  };
  const fromOldTab = () => fetcher("/api/student/inbox", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID() }) });
  const old = await fromOldTab();
  assert.equal(old.status, 200);
  const legacy = studentInboxSchema.parse(await old.json());
  const read = await loadStudentInbox(undefined, undefined, fetcher);
  assert.equal(read.kind, "ready");
  const rows = read.value.courses;
  assert.equal(rows.length, 2);
  assert.ok(rows.every(c => c.removals === "unknown"));
  assert.ok(rows.some(c => c.items.some(i => i.unreadable === "image")));
  assert.deepEqual(legacy.courses, rows.map(({ courseKey, state, items }) => ({
    courseKey, state, items: items.map(({ unreadable: _unreadable, ...item }) => item),
  })));

  // The next complete scan no longer lists either notice. Old tabs must not show
  // the stored revisions as arrivals, and current tabs must retain the tombstones.
  const source = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const upstream = await source.open(owner);
    assert.ok(upstream);
    return { ...upstream, source: {
      async list() { return { items: [], nextCursor: null }; },
      async body() { throw Error("No current items"); },
    } };
  } };
  assert.equal((await f.request("/api/student/collect", cookie, {})).status, 200);
  const next = await loadStudentInbox(undefined, undefined, fetcher);
  assert.equal(next.kind, "ready");
  assert.equal(next.value.courses.flatMap(c => c.items).filter(i => i.removed).length, 2);
  const previousTab = studentInboxSchema.parse(await (await fromOldTab()).json());
  assert.equal(previousTab.sequence, next.value.sequence);
  assert.deepEqual(previousTab.courses.flatMap(c => c.items), []);
});
