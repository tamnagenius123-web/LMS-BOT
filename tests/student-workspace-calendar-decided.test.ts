import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarDecisionData, CalendarEventData } from "../packages/contracts/src/digest.js";
import { origin, setup, tokenA } from "./workspace-gateway-fixture.js";

// U82: the Google export of a date the student confirmed (내가 확정) follows the existing GW05 path on the student's own
// press: it writes the student's date, says in the event that the student confirmed it and keeps the school's text.
// A dismissed date is not exported; an undecided proposal stays a proposal (no write). Fake Calendar only.
const A = "app:" + "a".repeat(32);
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });

function calendarApi(writes: Record<string, unknown>[]) {
  const events = new Map<string, Record<string, unknown>>();
  return (url: URL, init: RequestInit) => {
    const eventId = url.pathname.split("/events/")[1];
    if (url.pathname.endsWith("/events") && init.method === "POST") {
      const body = JSON.parse(String(init.body)); writes.push(body); events.set(body.id, body); return Response.json(body);
    }
    if (url.pathname.endsWith("/events")) return Response.json({ items: [] });
    if (eventId && init.method === "PATCH") {
      const body = { ...events.get(eventId), ...JSON.parse(String(init.body)), id: eventId }; writes.push(body); events.set(eventId, body);
      return Response.json(body);
    }
    if (eventId && events.has(eventId)) return Response.json(events.get(eventId));
    return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
  };
}

// What the student calendar page serves: the school's proposal, its head revision and the student's decision on it.
const proposal = (n: number, decision: "confirmed" | "dismissed" | null) => {
  const event: CalendarEventData = {
    eventKey: `course-a#item-${n}#0`, status: "proposed", reason: "the source text leaves this open (time-unresolved)",
    courseKey: "course-a", itemId: `item-${n}`, candidateIndex: 0,
    candidate: { text: "12월 17일 2시 보충 시험", span: { start: 0, end: 14 }, status: "resolved", basis: "absolute", date: "2026-12-17",
      endDate: null, time: null, weekday: null, reason: null, flags: ["time-unresolved"], segmentIndex: null },
    date: "2026-12-17", time: null, periodStart: null,
    digest: { tenantId: A, artifactId: "date-candidates/notices/n" + n, revisionId: "r1" },
    source: { tenantId: A, artifactId: "notices/n" + n, revisionId: "r1" }, occurrence: null, supersedesRevision: null,
  };
  const ref = { tenantId: A, artifactId: `calendar-events/x/${n}`, revisionId: "ev-1" };
  const data: CalendarDecisionData | null = decision && { eventKey: event.eventKey, event: ref, decision,
    date: decision === "confirmed" ? "2026-12-17" : null, time: null, open: ["time-unresolved"], supersedesRevision: null };
  return { ...event, ref: { artifactId: ref.artifactId, revisionId: ref.revisionId }, decision: data, decisionStale: false };
};

test("a 내가 확정 date is exported once at the student's date, said to be the student's, with the school's text kept", async () => {
  const writes: Record<string, unknown>[] = [];
  const events = [proposal(1, "confirmed"), proposal(2, "dismissed"), proposal(3, null)];
  const s = await setup({ api: calendarApi(writes), calendar: () => ({ page: async () => ({ events, cursor: null }) }) });
  try {
    await s.connected();
    const done = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }));
    assert.equal(done.status, 200);
    const answer = await done.json();
    assert.deepEqual([answer.action, answer.present], ["create", true]);
    assert.equal(writes.length, 1);
    const body = writes[0] as { status: string; start: { date?: string }; description: string };
    assert.equal(body.status, "confirmed");
    assert.deepEqual(body.start, { date: "2026-12-17" }, "the student's date; the hour the school left open is not guessed");
    assert.match(body.description, /confirmed by the student/);
    assert.match(body.description, /12월 17일 2시 보충 시험/, "the school's own text stays on the event");
    assert.match(body.description, /time-unresolved/, "what the school left open is said");
    // pressing again keeps the idempotent path
    await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }));
    assert.equal(writes.length, 1);

    const dismissed = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-2#0" }));
    assert.equal(dismissed.status, 404, "a dismissed date is not offered for export");
    const undecided = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-3#0" }));
    assert.equal(undecided.status, 200);
    assert.deepEqual([(await undecided.json()).action], ["proposal"], "an undecided date stays a proposal");
    assert.equal(writes.length, 1, "neither a dismissed nor an undecided date is written");
  } finally { s.close(); }
});

// U127: when the assignment's current LMS due_at names another day than the confirmed date, the calendar page carries
// lmsDue. The export does not write that date silently: it is refused, naming why, until the student looks again.
test("an event whose LMS due date moved to another day is refused for export, and nothing is written", async () => {
  const writes: Record<string, unknown>[] = [];
  const lmsDue = { dueAt: "2026-12-24T14:59:00Z", date: "2026-12-24", time: "23:59" };
  const events = [{ ...proposal(1, "confirmed"), lmsDue }, proposal(2, "confirmed")];
  const s = await setup({ api: calendarApi(writes), calendar: () => ({ page: async () => ({ events, cursor: null }) }) });
  try {
    await s.connected();
    const refused = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }));
    assert.equal(refused.status, 409);
    assert.deepEqual(await refused.json(), { status: "refused", reason: "lms_due_changed", lmsDue });
    assert.equal(writes.length, 0, "the moved deadline is not exported");
    assert.equal((await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-2#0" }))).status, 200);
    assert.equal(writes.length, 1, "an agreeing event still exports");
  } finally { s.close(); }
});
