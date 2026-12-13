import assert from "node:assert/strict";
import test from "node:test";
import { ATTENDANCE_SOURCE_LOCATOR, type AttendanceStatus } from "../packages/contracts/src/attendance.js";
import type { ReminderReceipt, ReminderSubject } from "../packages/contracts/src/attendance-reminder.js";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { handleStudentAttendanceReminders } from "../workers/gateway/src/student-attendance-reminders.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U33a slice 2 (F3-R14, acceptance 8): the per-user receipt store behind the student
// reminder route. A replayed schedule stores one receipt; shown and acknowledged read back.
const owner = { tenantId: "ssu", userId: "fixture-student" };
const peer = { ...owner, userId: "fixture-peer" };
const ref = (artifactId: string) => ({ tenantId: owner.tenantId, artifactId, revisionId: "r-1" });
const event = (eventKey: string): CalendarEventData => ({ eventKey, status: "confirmed", reason: null, courseKey: "course-a",
  itemId: `item-${eventKey}`, candidateIndex: 0, candidate: { text: "마감", span: { start: 0, end: 2 }, status: "resolved", basis: "absolute",
    date: "2026-12-14", endDate: null, time: "18:00", weekday: null, reason: null, flags: [], segmentIndex: null },
  date: "2026-12-14", time: "18:00", periodStart: null, digest: ref("digest-1"), source: ref(`notice-${eventKey}`), occurrence: null, supersedesRevision: null });
const attended: AttendanceStatus = { state: "attended", marker: "출석", observedAt: "2026-12-14T08:00:00+09:00",
  evidence: { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: "td.xnlaltas-table-column-attendance_status", week: "1", lesson: "1" } };

function harness(subjects: readonly ReminderSubject[] = [{ kind: "deadline", event: event("hw-1") }]) {
  const bucket = fakeR2Bucket();
  let actor = owner, capabilities = ["read-source"];
  let now = "2026-12-14T12:00:00+09:00";
  const sessions = { async readSession() {
    return { ...actor, enabledCapabilities: capabilities, studentMemoryVerified: true, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } };
  const call = async (body: unknown, init: { origin?: string; cookie?: boolean } = {}) => {
    const headers: Record<string, string> = { origin: init.origin ?? "https://fixture.invalid" };
    if (init.cookie !== false) headers.cookie = "__Host-lms-session=" + "q".repeat(43);
    const response = await handleStudentAttendanceReminders(new Request("https://fixture.invalid/api/student/attendance-reminders", {
      method: "POST", body: JSON.stringify(body), headers }), sessions, { bucket, subjects: async () => subjects, now: () => now });
    return { status: response.status, value: await response.json() as { setting?: { windows: unknown[] }; receipts?: ReminderReceipt[] } & Record<string, unknown> | null };
  };
  return { call, as: (who: typeof owner) => { actor = who; }, at: (iso: string) => { now = iso; },
    revoke: () => { capabilities = []; } };
}
const DAY = { action: "set-windows", windows: [{ kind: "deadline", leadMinutes: 1440 }] };

test("red: a replayed schedule stores exactly one receipt, and its acknowledgment reads back", async () => {
  const { call, at } = harness();
  assert.equal((await call(DAY)).status, 200);
  const first = await call({ action: "list" });
  assert.equal(first.status, 200);
  assert.equal(first.value?.receipts?.length, 1);
  const receipt = first.value!.receipts![0]!;
  assert.equal(receipt.reminder.key, "deadline:hw-1:1440");
  assert.deepEqual([receipt.emittedAt, receipt.shownAt, receipt.acknowledgedAt], ["2026-12-14T12:00:00+09:00", null, null]);
  at("2026-12-14T13:00:00+09:00");
  const [replayA, replayB] = await Promise.all([call({ action: "list" }), call({ action: "list" })]);
  for (const replay of [replayA, replayB]) assert.deepEqual(replay.value?.receipts, [receipt]);
  assert.equal((await call({ action: "shown", key: receipt.reminder.key })).status, 200);
  at("2026-12-14T13:05:00+09:00");
  assert.equal((await call({ action: "acknowledge", key: receipt.reminder.key })).status, 200);
  const readback = (await call({ action: "list" })).value!.receipts!;
  assert.deepEqual(readback.map(r => [r.reminder.key, r.emittedAt, r.shownAt, r.acknowledgedAt]),
    [["deadline:hw-1:1440", "2026-12-14T12:00:00+09:00", "2026-12-14T13:00:00+09:00", "2026-12-14T13:05:00+09:00"]]);
});

test("shown and acknowledged are set once; acknowledging an unshown reminder also records it as shown", async () => {
  const { call, at } = harness();
  await call(DAY);
  const key = (await call({ action: "list" })).value!.receipts![0]!.reminder.key;
  at("2026-12-14T12:10:00+09:00");
  const acknowledged = await call({ action: "acknowledge", key });
  assert.deepEqual([acknowledged.value?.shownAt, acknowledged.value?.acknowledgedAt], ["2026-12-14T12:10:00+09:00", "2026-12-14T12:10:00+09:00"]);
  at("2026-12-14T12:20:00+09:00");
  const again = await call({ action: "acknowledge", key });
  assert.equal(again.status, 200);
  assert.equal(again.value?.acknowledgedAt, "2026-12-14T12:10:00+09:00");
  assert.equal((await call({ action: "shown", key: "deadline:none:1" })).status, 404);
});

test("with no window set nothing is scheduled, and the setting says so", async () => {
  const { call } = harness();
  const listed = await call({ action: "list" });
  assert.deepEqual([listed.status, listed.value?.setting?.windows, listed.value?.receipts], [200, [], []]);
  await call(DAY);
  await call({ action: "set-windows", windows: [] });
  assert.deepEqual((await call({ action: "list" })).value?.receipts, []);
});

test("receipts are per user: a peer neither sees nor acknowledges another student's reminder", async () => {
  const { call, as } = harness();
  await call(DAY);
  const key = (await call({ action: "list" })).value!.receipts![0]!.reminder.key;
  as(peer);
  assert.deepEqual((await call({ action: "list" })).value?.receipts, []);
  assert.equal((await call({ action: "acknowledge", key })).status, 404);
  as(owner);
  assert.equal((await call({ action: "list" })).value!.receipts![0]!.acknowledgedAt, null);
});

test("an attended status schedules nothing, and the route has no attendance action", async () => {
  const { call } = harness([{ kind: "attendance", event: event("lec-1"), status: attended }]);
  await call({ action: "set-windows", windows: [{ kind: "attendance", leadMinutes: 1440 }] });
  assert.deepEqual((await call({ action: "list" })).value?.receipts, []);
  for (const action of ["attend", "play", "check", "execute", "send"]) assert.equal((await call({ action })).status, 400, action);
});

test("the route refuses bad input and unauthenticated or cross-origin requests", async () => {
  const { call } = harness();
  assert.equal((await call({ action: "list" }, { cookie: false })).status, 401);
  assert.equal((await call({ action: "list" }, { origin: "https://elsewhere.invalid" })).status, 403);
  for (const windows of [[{ kind: "deadline", leadMinutes: 0 }], [{ kind: "deadline", leadMinutes: 1.5 }], [{ kind: "other", leadMinutes: 60 }],
    [{ kind: "deadline", leadMinutes: 60, extra: true }], Array.from({ length: 9 }, (_, i) => ({ kind: "deadline", leadMinutes: i + 1 }))]) {
    assert.equal((await call({ action: "set-windows", windows })).status, 400, JSON.stringify(windows));
  }
  const unwired = await handleStudentAttendanceReminders(new Request("https://fixture.invalid/x", { method: "POST", body: "{}",
    headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) } }), undefined, {});
  assert.equal(unwired.status, 503);
});

test("scheduling reads the student's sources, so it needs read authority; stored receipts need none", async () => {
  const { call, revoke } = harness();
  await call(DAY);
  assert.equal((await call({ action: "list" })).value?.receipts?.length, 1);
  revoke();
  assert.equal((await call({ action: "list" })).status, 403);
  assert.equal((await call({ action: "set-windows", windows: [] })).status, 200);
  assert.deepEqual((await call({ action: "list" })).value?.receipts?.map(r => r.reminder.key), ["deadline:hw-1:1440"]);
});

test("without a calendar, window edits and stored receipts still work and scheduling says unavailable", async () => {
  const sessions = { async readSession() {
    return { ...owner, enabledCapabilities: ["read-source"], studentMemoryVerified: true, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } };
  const bucket = fakeR2Bucket();
  const call = async (body: unknown) => (await handleStudentAttendanceReminders(new Request("https://fixture.invalid/api/student/attendance-reminders", {
    method: "POST", body: JSON.stringify(body), headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) } }),
    sessions, { bucket })).status;
  assert.equal(await call({ action: "list" }), 200);
  assert.equal(await call(DAY), 200);
  assert.equal(await call({ action: "list" }), 503);
});
