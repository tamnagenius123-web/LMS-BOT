import assert from "node:assert/strict";
import test from "node:test";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { digestService as digest } from "../workers/digest/src/index.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

// U82: a date the student confirmed (내가 확정) gets its reminders at the date they chose, labelled as theirs; a date they
// dismissed gets none. Read end to end over the real gateway reminder route and the digest's decision store.
// The notice names tomorrow (KST) at an ambiguous "2시", so each course yields a proposed event the student decides.
interface Event { eventKey: string; courseKey: string; status: string; ref: { artifactId: string; revisionId: string };
  date: string | null; candidate: { text: string }; decisionRevision: string | null }
interface Receipt { reminder: { eventKey: string; dueAt: string; dueTimeStated: boolean; decidedBy?: string } }

const tomorrow = () => {
  const [y, m, d] = new Date(Date.now() + 9 * 3_600_000 + 86_400_000).toISOString().slice(0, 10).split("-").map(Number);
  return { iso: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, text: `${y}년 ${m}월 ${d}일 2시` };
};

async function setup(t: { after(fn: () => void): void }) {
  const day = tomorrow();
  const f = studentCollectionFixture(); t.after(f.close);
  f.env.DIGEST = { fetch: request => digest.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects) }) };
  const upstream = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const connected = (await upstream.open(owner))!;
    return { ...connected, source: { ...connected.source, async list(target, cursor) {
      const page = await connected.source.list(target, cursor);
      return { ...page, items: page.items.slice(0, 1) };
    }, async body(target, header) {
      return { ...await connected.source.body(target, header), body: `보충 시험은 ${day.text}에 봅니다.` };
    } } };
  } };
  const cookie = await f.connect();
  assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.result.status, "collected");
  const send = (body: Record<string, unknown>) => f.request("/api/student/calendar", cookie, body);
  const list = async (): Promise<Event[]> => {
    let page = await (await send({ action: "list", requestId: crypto.randomUUID() })).json();
    if (page.pending) page = await (await send({ action: "list", requestId: crypto.randomUUID() })).json();
    return page.events;
  };
  const reminders = (body: unknown) => f.request("/api/student/attendance-reminders", cookie, body);
  return { day, send, list, reminders };
}

test("a 내가 확정 date gets its reminder at the student's date, labelled as theirs; a dismissed date gets none", async t => {
  const { day, send, list, reminders } = await setup(t);
  const events = await list();
  assert.equal(events.length, 2, "one proposed event per course");
  assert.ok(events.every(e => e.status === "proposed"), "the school text leaves the hour open, so each is a proposal");
  const [mine, notMine] = [...events].sort((a, b) => a.courseKey.localeCompare(b.courseKey));
  assert.equal((await send({ action: "confirm", requestId: crypto.randomUUID(), event: mine!.ref, date: day.iso, decisionBase: mine!.decisionRevision })).status, 200);
  assert.equal((await send({ action: "dismiss", requestId: crypto.randomUUID(), event: notMine!.ref, decisionBase: notMine!.decisionRevision })).status, 200);
  assert.equal((await reminders({ action: "set-windows", base: null, windows: [{ kind: "deadline", leadMinutes: 60 * 24 * 3 }] })).status, 200);
  const read = await reminders({ action: "list" });
  assert.equal(read.status, 200);
  const receipts = (await read.json() as { receipts: Receipt[] }).receipts;
  assert.deepEqual(receipts.map(r => r.reminder.eventKey), [mine!.eventKey], "only the student-confirmed date is reminded");
  const reminder = receipts[0]!.reminder;
  assert.equal(reminder.dueAt, `${day.iso}T23:59:00+09:00`, "the student's date; the hour the school left open stays unstated");
  assert.equal(reminder.dueTimeStated, false);
  assert.equal(reminder.decidedBy, "student");
  // the school original stays as it was: still a proposal, with its own text
  const after = await list();
  assert.equal(after.find(e => e.eventKey === mine!.eventKey)?.status, "proposed");
  assert.match(after.find(e => e.eventKey === mine!.eventKey)!.candidate.text, /2시/);
});

test("undoing the student's confirmation takes its reminder away again", async t => {
  const { day, send, list, reminders } = await setup(t);
  const [mine] = [...await list()].sort((a, b) => a.courseKey.localeCompare(b.courseKey));
  const confirmed = await (await send({ action: "confirm", requestId: crypto.randomUUID(), event: mine!.ref, date: day.iso,
    decisionBase: mine!.decisionRevision })).json();
  await reminders({ action: "set-windows", base: null, windows: [{ kind: "deadline", leadMinutes: 60 * 24 * 3 }] });
  assert.equal((await (await reminders({ action: "list" })).json() as { receipts: Receipt[] }).receipts.length, 1);
  await send({ action: "undo", requestId: crypto.randomUUID(), event: mine!.ref, decisionBase: confirmed.decisionRevision });
  assert.deepEqual((await (await reminders({ action: "list" })).json() as { receipts: Receipt[] }).receipts, [],
    "an undone decision no longer stands");
});
