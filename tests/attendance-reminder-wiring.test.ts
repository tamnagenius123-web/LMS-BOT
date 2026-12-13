import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { handleAttendanceRemindersRoute, reminderSubjects } from "../workers/gateway/src/attendance-reminder-wiring.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U33a wiring: deadline subjects are the student's confirmed, placed calendar events; attendance subjects stay empty
// until a live U33 read exists; the calendar read runs under the route's authority check.
const owner = { tenantId: "ssu", userId: "fixture-student" };
const ref = (artifactId: string) => ({ tenantId: owner.tenantId, artifactId, revisionId: "r-1" });
const event = (eventKey: string, status: CalendarEventData["status"], date: string | null): CalendarEventData => ({ eventKey, status,
  reason: status === "confirmed" ? null : "fixture", courseKey: "course-a", itemId: `item-${eventKey}`, candidateIndex: 0,
  candidate: { text: "마감", span: { start: 0, end: 2 }, status: date ? "resolved" : "unresolved", basis: date ? "absolute" : null, date,
    endDate: null, time: "18:00", weekday: null, reason: null, flags: [], segmentIndex: null },
  date, time: date ? "18:00" : null, periodStart: null, digest: ref("digest-1"), source: ref(`notice-${eventKey}`), occurrence: null, supersedesRevision: null });
// The route reads the real clock, so the confirmed deadline is tomorrow in KST.
const TOMORROW = new Date(Date.now() + 9 * 3_600_000 + 86_400_000).toISOString().slice(0, 10);
const EVENTS = [event("confirmed", "confirmed", TOMORROW), event("proposed", "proposed", "2026-12-14"),
  event("cancelled", "cancelled", "2026-12-14"), event("unplaced", "confirmed", null)];

test("only confirmed, placed calendar events become subjects, and only as deadlines", async () => {
  assert.equal(reminderSubjects(undefined), undefined);
  const subjects = await reminderSubjects({ events: async () => EVENTS })!(owner, async () => {});
  assert.deepEqual(subjects.map(s => [s.kind, s.event.eventKey]), [["deadline", "confirmed"]]);
});

test("the route reads the calendar under its authority check and stores the deadline reminder", async () => {
  let live = true, authorized = 0;
  const sessions = { async readSession() {
    return live ? { ...owner, enabledCapabilities: ["read-source"], studentMemoryVerified: true, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null } : null;
  } };
  const calendar = { async events(_who: typeof owner, authorize: () => Promise<void>) { await authorize(); authorized += 1; return EVENTS; } };
  const bucket = fakeR2Bucket();
  const call = async (body: unknown) => {
    const response = await handleAttendanceRemindersRoute(new Request("https://fixture.invalid/api/student/attendance-reminders", {
      method: "POST", body: JSON.stringify(body),
      headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) } }), sessions, bucket, calendar);
    return { status: response.status, value: await response.json() as { receipts?: { reminder: { key: string; kind: string } }[] } | null };
  };
  assert.equal((await call({ action: "set-windows", base: null, windows: [{ kind: "deadline", leadMinutes: 60 * 24 * 30 }, { kind: "attendance", leadMinutes: 60 }] })).status, 200);
  const listed = await call({ action: "list" });
  assert.equal(listed.status, 200);
  assert.ok(authorized >= 1);
  // One deadline reminder; no attendance reminder, since there is no attendance subject to remind on.
  assert.deepEqual(listed.value?.receipts?.map(r => r.reminder.key), [`deadline:confirmed:43200@${TOMORROW}T18:00:00+09:00`]);
  live = false;
  assert.equal((await call({ action: "list" })).status, 401);
});

test("without a calendar or a bucket the route fails closed", async () => {
  const request = () => new Request("https://fixture.invalid/x", { method: "POST", body: JSON.stringify({ action: "list" }),
    headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) } });
  const sessions = { async readSession() { return null; } };
  assert.equal((await handleAttendanceRemindersRoute(request(), sessions, undefined, undefined)).status, 503);
  assert.equal((await handleAttendanceRemindersRoute(request(), sessions, undefined, { events: async () => [] })).status, 503);
});
