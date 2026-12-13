import assert from "node:assert/strict";
import test from "node:test";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { digestService as digest } from "../workers/digest/src/index.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

// U127: an assignment the student confirmed on the calendar from its body date, whose LMS due_at the professor later
// moves without touching the body. The body date stays (body-first), but the calendar row now carries the LMS due date
// that disagrees, so the student is told to look again instead of the old day being trusted silently.
interface Event { eventKey: string; courseKey: string; status: string; date: string | null; ref: { artifactId: string; revisionId: string };
  decision: { decision: string } | null; lmsDue?: { dueAt: string; date: string; time: string } }
async function setup(t: { after(fn: () => void): void }) {
  const f = studentCollectionFixture(); t.after(f.close);
  f.env.DIGEST = { fetch: request => digest.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) }) };
  const lms = { dueAt: "2099-03-03T14:59:00Z", modifiedAt: "2099-01-01T00:00:00Z" };
  const upstream = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const connected = (await upstream.open(owner))!;
    return { ...connected, source: { ...connected.source, async list(target, cursor) {
      const page = await connected.source.list(target, cursor);
      return { ...page, items: page.items.slice(0, 1).map(item => ({ ...item, kind: "assignment" as const, modifiedAt: lms.modifiedAt })) };
    }, async body(target, header) {
      return { ...await connected.source.body(target, header), body: "보고서는 2099년 3월 3일까지 제출하세요.", dueAt: lms.dueAt };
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
  return { send, list, collect, lms };
}

test("U127: a confirmed event whose assignment's LMS due_at moved to another day carries that LMS date; the body date stays", async t => {
  const { send, list, collect, lms } = await setup(t);
  const before = await list();
  assert.ok(before.length > 0);
  assert.ok(before.every(event => !("lmsDue" in event)), "the LMS deadline agrees with the body day");
  const [mine] = before;
  if (mine!.status !== "confirmed")
    assert.equal((await send({ action: "confirm", requestId: crypto.randomUUID(), event: mine!.ref, date: "2099-03-03" })).status, 200);
  assert.ok((await list()).every(event => !("lmsDue" in event)), "confirming the agreeing day raises nothing");
  // The professor extends the deadline in the LMS field only.
  lms.dueAt = "2099-03-10T14:59:00Z"; lms.modifiedAt = "2099-02-01T00:00:00Z";
  await collect();
  const after = await list(), moved = after.find(event => event.eventKey === mine!.eventKey)!;
  assert.deepEqual(moved.lmsDue, { dueAt: "2099-03-10T14:59:00Z", date: "2099-03-10", time: "23:59" });
  assert.equal(mine!.status === "confirmed" ? moved.date : (moved.decision?.decision), mine!.status === "confirmed" ? "2099-03-03" : "confirmed",
    "the student's confirmed body date is kept, never replaced by due_at");
  // Back to the body's day: the flag goes away.
  lms.dueAt = "2099-03-03T14:59:00Z"; lms.modifiedAt = "2099-02-02T00:00:00Z";
  await collect();
  assert.ok((await list()).every(event => !("lmsDue" in event)));
});
