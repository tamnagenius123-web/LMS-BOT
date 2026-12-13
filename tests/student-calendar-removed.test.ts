import assert from "node:assert/strict";
import test from "node:test";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { digestService as digest } from "../workers/digest/src/index.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

// U57 slice 2: a calendar event whose notice the school deleted is no longer proposed; one the student (or the
// calendar) already confirmed stays, flagged removed for the student to review. Nothing is removed automatically.
interface Event { eventKey: string; courseKey: string; status: string; ref: { artifactId: string; revisionId: string };
  decision: { decision: string } | null; removed?: true; decisionRevision: string | null }
async function setup(t: { after(fn: () => void): void }) {
  const f = studentCollectionFixture(); t.after(f.close);
  f.env.DIGEST = { fetch: request => digest.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) }) };
  const deleted = new Set<string>();
  const upstream = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const connected = (await upstream.open(owner))!;
    return { ...connected, source: { ...connected.source, async list(target, cursor) {
      const page = await connected.source.list(target, cursor);
      return { ...page, items: deleted.has(target.sourceId) ? [] : page.items.slice(0, 1) };
    }, async body(target, header) {
      return { ...await connected.source.body(target, header), body: "보충 시험은 2099년 3월 3일 2시에 봅니다." };
    } } };
  } };
  const cookie = await f.connect();
  const collect = async () => assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.result.status, "collected");
  await collect();
  const send = (body: Record<string, unknown>) => f.request("/api/student/calendar", cookie, body);
  const list = async (): Promise<Event[]> => {
    let page = await (await send({ action: "list", requestId: crypto.randomUUID() })).json();
    if (page.pending) page = await (await send({ action: "list", requestId: crypto.randomUUID() })).json();
    assert.equal(page.pending, false);
    return page.events;
  };
  return { f, cookie, send, list, collect, deleted };
}

test("after the school deletes both notices, the undecided proposal disappears and the confirmed one stays flagged", async t => {
  const { send, list, collect, deleted } = await setup(t);
  const before = await list();
  const courses = [...new Set(before.map(event => event.courseKey))].sort();
  assert.equal(courses.length, 2, "one proposed event per course");
  const kept = before.find(event => event.courseKey === courses[0])!, dropped = before.find(event => event.courseKey === courses[1])!;
  assert.ok(before.every(event => !event.removed));
  assert.equal((await send({ action: "confirm", requestId: crypto.randomUUID(), event: kept.ref, date: "2099-03-03", decisionBase: kept.decisionRevision })).status, 200);
  deleted.add("synthetic-source-101"); deleted.add("synthetic-source-102");
  await collect();
  const after = await list();
  assert.equal(after.some(event => event.eventKey === dropped.eventKey), false, "an undecided event of a deleted notice is no longer proposed");
  const flagged = after.find(event => event.eventKey === kept.eventKey);
  assert.ok(flagged, "a confirmed entry is never removed automatically");
  assert.equal(flagged.removed, true);
  assert.equal(flagged.decision?.decision, "confirmed");
  assert.deepEqual(flagged.ref, kept.ref);
});

test("a later round in which nothing was deleted leaves every event as it was", async t => {
  const { list, collect } = await setup(t);
  const before = await list();
  await collect();
  assert.deepEqual((await list()).map(event => [event.eventKey, event.removed]), before.map(event => [event.eventKey, undefined]));
});
