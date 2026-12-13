import assert from "node:assert/strict";
import test from "node:test";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { digestService as digest } from "../workers/digest/src/index.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

// DP04.34 slice 2: confirm, dismiss and undo intents on POST /api/student/calendar. Each intent names the event and the
// exact revision it was shown; the decision is stored by the digest beside the event and read back with every list.
// Synthetic course source only.
async function setup(t: { after(fn: () => void): void }) {
  const f = studentCollectionFixture(); t.after(f.close);
  f.env.DIGEST = { fetch: request => digest.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) }) };
  const upstream = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const connected = (await upstream.open(owner))!;
    return { ...connected, source: { ...connected.source, async list(target, cursor) {
      const page = await connected.source.list(target, cursor);
      return { ...page, items: page.items.slice(0, 1) };
    }, async body(target, header) {
      // "2시" leaves the time open: a flagged proposal on a date the candidate names.
      return { ...await connected.source.body(target, header), body: "보충 시험은 2099년 3월 3일 2시에 봅니다." };
    } } };
  } };
  const cookie = await f.connect();
  assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.result.status, "collected");
  const send = (body: Record<string, unknown>, who = cookie) => f.request("/api/student/calendar", who, body);
  const list = async (who = cookie) => {
    let page = await (await send({ action: "list", requestId: crypto.randomUUID() }, who)).json();
    if (page.pending) page = await (await send({ action: "list", requestId: crypto.randomUUID() }, who)).json();
    return page;
  };
  return { f, cookie, send, list };
}

test("a student confirms a proposed event, a repeated press applies once, undo returns it to 제안, all read back", async t => {
  const { f, cookie, send, list } = await setup(t);
  const before = await list();
  assert.ok(before.events.length >= 1);
  const event = before.events[0];
  const mine = (page: { events: { eventKey: string }[] }) => page.events.find(e => e.eventKey === event.eventKey) as typeof event;
  assert.equal(event.status, "proposed");
  assert.equal(event.decision, null);
  assert.match(event.ref.artifactId, /^calendar-events\//);
  const confirm = { action: "confirm", requestId: crypto.randomUUID(), event: event.ref, date: "2099-03-03", decisionBase: event.decisionRevision };
  const first = await send(confirm);
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.deepEqual([body.status, body.decision.decision, body.decision.date, body.decision.time, body.decision.open],
    ["decided", "confirmed", "2099-03-03", null, ["time-unresolved"]]);
  const replay = await send(confirm);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), body, "the same request key returns the same decision");
  const owner = await f.owner(cookie);
  const chain = "calendar-decisions/" + event.ref.artifactId;
  const head = async () => (await f.vault.readHeadEntry(owner.tenantId, chain))?.artifact.revisionId ?? null;
  const stored = await head();
  assert.ok(stored, "the decision chain holds the stored confirmation");
  assert.equal((await send({ ...confirm, requestId: crypto.randomUUID() })).status, 200);
  assert.equal(await head(), stored, "an identical decision under a new key adds no revision");
  const after = mine(await list());
  assert.deepEqual([after.status, after.decision?.decision], ["proposed", "confirmed"],
    "the readback keeps calendar-apply's status and adds the student's decision");
  const undo = await send({ action: "undo", requestId: crypto.randomUUID(), event: event.ref, decisionBase: body.decisionRevision });
  assert.equal(undo.status, 200);
  assert.equal(mine(await list()).decision, null);
  assert.ok((await list()).events.filter((e: { eventKey: string }) => e.eventKey !== event.eventKey).every((e: { decision: unknown }) => e.decision === null),
    "only the decided event carries a decision");
});

test("a stale revision, a date the candidate does not name, another student and a signed-out request are refused", async t => {
  const { f, cookie, send, list } = await setup(t);
  const event = (await list()).events[0];
  const stale = await send({ action: "dismiss", requestId: crypto.randomUUID(), event: { ...event.ref, revisionId: "0".repeat(64) }, decisionBase: event.decisionRevision });
  assert.equal(stale.status, 409);
  assert.deepEqual((await stale.json()).current, event.ref, "the current revision comes back");
  const wrongDate = await send({ action: "confirm", requestId: crypto.randomUUID(), event: event.ref, date: "2099-03-05", decisionBase: event.decisionRevision });
  assert.equal(wrongDate.status, 422);
  assert.match((await wrongDate.json()).reason, /names no such date/);
  const other = await f.connect();
  const foreign = await send({ action: "confirm", requestId: crypto.randomUUID(), event: event.ref, date: "2099-03-03", decisionBase: event.decisionRevision }, other);
  assert.ok([403, 404, 422].includes(foreign.status), `another student cannot decide this event (${foreign.status})`);
  assert.ok((await list(cookie)).events.every((e: { decision: unknown }) => e.decision === null));
  assert.equal((await send({ action: "confirm", requestId: crypto.randomUUID(), event: event.ref, decisionBase: null }, "")).status, 401);
  assert.equal((await send({ action: "confirm", requestId: crypto.randomUUID(), event: { artifactId: "x" }, decisionBase: null })).status, 400);
});

// U97: the school edits the notice after the student decided. An edit that leaves the date as it was (a room added)
// gives the event a new revision with the same candidate, so the student's decision still stands; a real date move
// makes it stale, as before.
async function editable(t: { after(fn: () => void): void }) {
  const f = studentCollectionFixture(); t.after(f.close);
  f.env.DIGEST = { fetch: request => digest.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) }) };
  const school = { body: "보충 시험은 2099년 3월 3일 2시에 봅니다.", modifiedAt: "2099-01-01T00:00:00Z" };
  const upstream = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const connected = (await upstream.open(owner))!;
    return { ...connected, source: { ...connected.source, async list(target, cursor) {
      const page = await connected.source.list(target, cursor);
      return { ...page, items: page.items.slice(0, 1).map(item => ({ ...item, modifiedAt: school.modifiedAt })) };
    }, async body(target, header) {
      return { ...await connected.source.body(target, header), body: school.body };
    } } };
  } };
  const cookie = await f.connect();
  const collect = async () =>
    assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.result.status, "collected");
  await collect();
  const send = (body: Record<string, unknown>) => f.request("/api/student/calendar", cookie, body);
  const list = async () => {
    let page = await (await send({ action: "list", requestId: crypto.randomUUID() })).json();
    for (let i = 0; page.pending && i < 3; i++) page = await (await send({ action: "list", requestId: crypto.randomUUID() })).json();
    return page.events as { eventKey: string; courseKey: string; ref: { artifactId: string; revisionId: string };
      decision: { decision: string; date: string | null } | null; decisionStale: boolean; decisionRevision: string | null }[];
  };
  const edit = async (body: string) => { school.body = body; school.modifiedAt = "2099-01-02T00:00:00Z"; await collect(); };
  return { send, list, edit };
}

for (const kind of ["confirm", "dismiss"] as const) test(`U97: a ${kind} survives an edit that leaves the date as it was`, async t => {
  const { send, list, edit } = await editable(t);
  const [event] = (await list()).sort((a, b) => a.courseKey.localeCompare(b.courseKey));
  assert.equal((await send({ action: kind, requestId: crypto.randomUUID(), event: event!.ref, decisionBase: event!.decisionRevision,
    ...kind === "confirm" ? { date: "2099-03-03" } : {} })).status, 200);
  await edit("보충 시험은 2099년 3월 3일 2시에 봅니다. 장소: 302호.");
  const after = (await list()).find(e => e.eventKey === event!.eventKey)!;
  assert.notEqual(after.ref.revisionId, event!.ref.revisionId, "the edit made a new event revision");
  assert.deepEqual([after.decision?.decision, after.decisionStale], [kind === "confirm" ? "confirmed" : "dismissed", false],
    "the same date, time and text: the student's decision still stands");
});

test("U97: a real date move still makes the student's decision stale", async t => {
  const { send, list, edit } = await editable(t);
  const [event] = (await list()).sort((a, b) => a.courseKey.localeCompare(b.courseKey));
  assert.equal((await send({ action: "confirm", requestId: crypto.randomUUID(), event: event!.ref, date: "2099-03-03",
    decisionBase: event!.decisionRevision })).status, 200);
  await edit("보충 시험은 2099년 3월 4일 2시에 봅니다.");
  const after = (await list()).find(e => e.eventKey === event!.eventKey)!;
  assert.deepEqual([after.decision, after.decisionStale], [null, true]);
});

// U118: two tabs of one student. Tab B never re-read after tab A decided; its press names the decision revision its
// row was shown, so it is refused with 409 "changed" and the current decision instead of replacing A's.
test("U118: a stale tab's 빼기 is refused with the other tab's 내가 확정, which stands", async t => {
  const { send, list } = await setup(t);
  const tabA = (await list()).events[0], tabB = structuredClone(tabA);
  assert.equal(tabB.decisionRevision, null, "the list names the decision revision each row is shown (none yet)");
  assert.equal((await send({ action: "confirm", requestId: crypto.randomUUID(), event: tabA.ref, date: "2099-03-03",
    decisionBase: tabA.decisionRevision })).status, 200);
  const stale = await send({ action: "dismiss", requestId: crypto.randomUUID(), event: tabB.ref, decisionBase: tabB.decisionRevision });
  assert.equal(stale.status, 409);
  const body = await stale.json();
  assert.equal(body.status, "changed");
  assert.equal(body.decision.decision, "confirmed");
  const now = (await list()).events.find((e: { eventKey: string }) => e.eventKey === tabA.eventKey);
  assert.equal(now.decision?.decision, "confirmed", "A's confirmation stands");
  assert.equal(body.decisionRevision, now.decisionRevision);
  assert.equal((await send({ action: "dismiss", requestId: crypto.randomUUID(), event: tabB.ref })).status, 400,
    "a press that names no decision base is malformed");
});
