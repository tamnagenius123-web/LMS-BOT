import assert from "node:assert/strict";
import test from "node:test";
import { digestService as digest } from "../workers/digest/src/index.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
for (const outage of ["none", "digest", "enqueue"]) test("collect and read proposed calendar events, outage=" + outage, async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  let online = outage === "none";
  let withdrawn = false;
  f.env.DIGEST = { fetch: async request => online || outage !== "digest" ? digest.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) }) : new Response(null, { status: 503 }) };
  const bucket = f.env.VAULT!;
  f.env.VAULT = { ...bucket, async put(key, body, options) {
    if (outage === "enqueue" && !online && key.startsWith("student-calendar/pending/")) throw new Error("storage unavailable");
    return bucket.put(key, body, options);
  } };
  const upstream = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const connected = await upstream.open(owner);
    assert.ok(connected);
    return { ...connected, source: { ...connected.source, async list(target, cursor) {
      const page = await connected.source.list(target, cursor);
      return withdrawn ? { ...page, items: page.items.map(item => ({ ...item, modifiedAt: "2099-01-02T00:00:00Z" })) } : page;
    }, async body(target, header) {
      return { ...await connected.source.body(target, header), body: withdrawn ? "교재를 지참하세요." : "보충 퀴즈는 다음 시간에 봅니다." };
    } } };
  } };
  const list = (cookie?: string) => f.request("/api/student/calendar", cookie, { action: "list", requestId: crypto.randomUUID() });
  assert.equal((await list()).status, 401);
  const cookie = await f.connect();
  const collected = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(collected.collection.result.status, "collected");
  if (outage !== "none") assert.equal((await list(cookie)).status, 503);
  else assert.ok((await f.vault.listHeads((await f.owner(cookie)).tenantId)).some(ref => ref.artifactId.startsWith("calendar-events/")));
  if (outage === "enqueue") {
    // The receipt for the original revision is replaced before the first working read.
    const later = await (await f.request("/api/student/collect", cookie, {})).json();
    assert.equal(later.collection.result.baselineRoundId, collected.collection.result.roundId);
  }
  online = true;
  const reply = await list(cookie);
  assert.equal(reply.status, 200);
  let page = await reply.json();
  if (page.pending) page = await (await list(cookie)).json();
  assert.equal(page.pending, false);
  assert.equal(page.events.length, 2);
  assert.ok(page.events.every((event: { status: string }) => event.status === "proposed"));
  assert.deepEqual((await (await list(await f.connect())).json()).events, []);
  assert.deepEqual((await (await list(cookie)).json()).events, page.events);
  withdrawn = true;
  assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.result.status, "collected");
  const cancelled = (await (await list(cookie)).json()).events;
  assert.equal(cancelled.length, 2);
  assert.ok(cancelled.every((event: { status: string }) => event.status === "cancelled"));
  assert.deepEqual(cancelled.map((event: { source: unknown }) => event.source), page.events.map((event: { source: unknown }) => event.source));
  const auditKeys = await f.objects.list("action-audit/");
  const auditRows = await Promise.all(auditKeys.map(async key => JSON.parse(new TextDecoder().decode((await f.objects.get(key))!.body))));
  const extracts = auditRows.filter(row => row.record.actionId === "notice-digest.extract");
  assert.ok(extracts.length > 0);
  assert.ok(extracts.every(row => !row.completion.resultJson.includes("다음 시간")));
});

test("a partial collection stays within its per-request calendar budget and all owner events paginate", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  let extracts = 0;
  f.env.DIGEST = { async fetch(request) {
    const command = await request.clone().json();
    if (command.actionId === "notice-digest.extract") extracts++;
    return digest.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) });
  } };
  const upstream = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const connected = await upstream.open(owner);
    assert.ok(connected);
    return { ...connected, source: { ...connected.source, async list(target, cursor) {
      const page = await connected.source.list(target, cursor);
      return { ...page, items: Array.from({ length: 7 }, (_, i) => ({ ...page.items[0]!, itemId: "assignment-" + i, kind: "assignment" as const })) };
    }, async body(target, header) {
      return { ...await connected.source.body(target, header), body: "2099년 3월 2일 10:00에 과제를 제출하세요." };
    } } };
  } };
  f.faults.set("synthetic-source-102", "unavailable");
  const cookie = await f.connect();
  const collection = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(collection.collection.result.status, "partial");
  assert.equal(extracts, 3);
  const page = async (cursor?: string) => (await f.request("/api/student/calendar", cookie,
    { action: "list", requestId: crypto.randomUUID(), ...(cursor ? { cursor } : {}) })).json();
  assert.equal((await page()).pending, true);
  assert.equal(extracts, 6);
  const first = await page();
  assert.equal(first.pending, false);
  assert.equal(extracts, 7);
  assert.equal(first.events.length, 4);
  const next = await page(first.cursor);
  assert.equal(next.cursor, null);
  const events = [...first.events, ...next.events];
  assert.equal(new Set(events.map(event => event.eventKey)).size, 7);
  assert.equal(events.filter(event => event.status === "confirmed").length, 1);
});
