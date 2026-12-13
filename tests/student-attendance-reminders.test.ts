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
const event = (eventKey: string, date = "2026-12-14", time = "18:00", status: CalendarEventData["status"] = "confirmed"): CalendarEventData => ({
  eventKey, status, reason: status === "confirmed" ? null : "fixture", courseKey: "course-a",
  itemId: `item-${eventKey}`, candidateIndex: 0, candidate: { text: "마감", span: { start: 0, end: 2 }, status: "resolved", basis: "absolute",
    date, endDate: null, time, weekday: null, reason: null, flags: [], segmentIndex: null },
  date, time, periodStart: null, digest: ref("digest-1"), source: ref(`notice-${eventKey}`), occurrence: null, supersedesRevision: null });
const attended: AttendanceStatus = { state: "attended", marker: "출석", observedAt: "2026-12-14T08:00:00+09:00",
  evidence: { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: "td.xnlaltas-table-column-attendance_status", week: "1", lesson: "1" } };

function harness(initial: readonly ReminderSubject[] = [{ kind: "deadline", event: event("hw-1") }]) {
  const bucket = fakeR2Bucket();
  let subjects = initial;
  let actor = owner, capabilities = ["read-source"];
  let now = "2026-12-14T12:00:00+09:00";
  const sessions = { async readSession() {
    return { ...actor, enabledCapabilities: capabilities, studentMemoryVerified: true, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } };
  // U116: a save names the setting it was edited from. A test that leaves base out saves on the stored setting, as a
  // client holding the current one does; the U116 tests pass their own (stale) base.
  const storedBase = async () => {
    const found = await bucket.get(`attendance-reminders/${encodeURIComponent(actor.tenantId)}/${encodeURIComponent(actor.userId)}/setting.json`);
    return found ? (JSON.parse(new TextDecoder().decode(await found.arrayBuffer())) as { updatedAt: string | null }).updatedAt : null;
  };
  const call = async (input: unknown, init: { origin?: string; cookie?: boolean; noBase?: boolean } = {}) => {
    const command = input as Record<string, unknown>;
    const body = command?.action === "set-windows" && !("base" in command) && !init.noBase ? { ...command, base: await storedBase() } : input;
    const headers: Record<string, string> = { origin: init.origin ?? "https://fixture.invalid" };
    if (init.cookie !== false) headers.cookie = "__Host-lms-session=" + "q".repeat(43);
    const response = await handleStudentAttendanceReminders(new Request("https://fixture.invalid/api/student/attendance-reminders", {
      method: "POST", body: JSON.stringify(body), headers }), sessions, { bucket, subjects: async () => subjects, now: () => now });
    return { status: response.status, value: await response.json() as { setting?: { windows: unknown[]; updatedAt: string | null }; receipts?: ReminderReceipt[] } & Record<string, unknown> | null };
  };
  return { call, bucket, as: (who: typeof owner) => { actor = who; }, at: (iso: string) => { now = iso; },
    revoke: () => { capabilities = []; }, calendar: (next: readonly ReminderSubject[]) => { subjects = next; } };
}
const DAY = { action: "set-windows", windows: [{ kind: "deadline", leadMinutes: 1440 }] };
const K18 = "deadline:hw-1:1440@2026-12-14T18:00:00+09:00";
const K09 = "deadline:hw-1:1440@2026-12-15T09:00:00+09:00";
const keys = (value: { receipts?: ReminderReceipt[] } | null) => value?.receipts?.map(r => [r.reminder.key, r.reminder.dueAt]);

test("red: a replayed schedule stores exactly one receipt, and its acknowledgment reads back", async () => {
  const { call, at } = harness();
  assert.equal((await call(DAY)).status, 200);
  const first = await call({ action: "list" });
  assert.equal(first.status, 200);
  assert.equal(first.value?.receipts?.length, 1);
  const receipt = first.value!.receipts![0]!;
  assert.equal(receipt.reminder.key, K18);
  assert.deepEqual([receipt.emittedAt, receipt.shownAt, receipt.acknowledgedAt], ["2026-12-14T12:00:00+09:00", null, null]);
  at("2026-12-14T13:00:00+09:00");
  const [replayA, replayB] = await Promise.all([call({ action: "list" }), call({ action: "list" })]);
  for (const replay of [replayA, replayB]) assert.deepEqual(replay.value?.receipts, [receipt]);
  assert.equal((await call({ action: "shown", key: receipt.reminder.key })).status, 200);
  at("2026-12-14T13:05:00+09:00");
  assert.equal((await call({ action: "acknowledge", key: receipt.reminder.key })).status, 200);
  const readback = (await call({ action: "list" })).value!.receipts!;
  assert.deepEqual(readback.map(r => [r.reminder.key, r.emittedAt, r.shownAt, r.acknowledgedAt]),
    [[K18, "2026-12-14T12:00:00+09:00", "2026-12-14T13:00:00+09:00", "2026-12-14T13:05:00+09:00"]]);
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

test("scheduling reads the student's sources, so it needs read authority; a stored receipt stays without it", async () => {
  const { call, revoke } = harness();
  await call(DAY);
  assert.equal((await call({ action: "list" })).value?.receipts?.length, 1);
  revoke();
  assert.equal((await call({ action: "list" })).status, 403);
  assert.equal((await call({ action: "set-windows", windows: [] })).status, 200);
  // With no window the calendar is not read, so no reminder can be shown as standing; the receipt itself is kept.
  assert.deepEqual((await call({ action: "list" })).value?.receipts, []);
  assert.equal((await call({ action: "acknowledge", key: K18 })).value?.acknowledgedAt, "2026-12-14T12:00:00+09:00");
});

test("red: a moved deadline lists only its new reminder; the old receipt is kept as evidence, and replays add nothing", async () => {
  const { call, at, calendar } = harness();
  await call(DAY);
  assert.deepEqual(keys((await call({ action: "list" })).value), [[K18, "2026-12-14T18:00:00+09:00"]]);
  assert.equal((await call({ action: "acknowledge", key: K18 })).status, 200);
  // The professor extends the deadline; the calendar keeps the same eventKey.
  calendar([{ kind: "deadline", event: event("hw-1", "2026-12-15", "09:00") }]);
  at("2026-12-14T12:30:00+09:00");
  const moved = await call({ action: "list" });
  assert.deepEqual(keys(moved.value), [[K09, "2026-12-15T09:00:00+09:00"]]);
  assert.deepEqual([moved.value!.receipts![0]!.emittedAt, moved.value!.receipts![0]!.acknowledgedAt], ["2026-12-14T12:30:00+09:00", null]);
  at("2026-12-14T13:00:00+09:00");
  const [replayA, replayB] = await Promise.all([call({ action: "list" }), call({ action: "list" })]);
  for (const replay of [replayA, replayB]) assert.deepEqual(replay.value?.receipts, moved.value?.receipts);
  // The superseded receipt is still stored with its acknowledgment.
  const old = await call({ action: "shown", key: K18 });
  assert.deepEqual([old.status, old.value?.acknowledgedAt], [200, "2026-12-14T12:00:00+09:00"]);
  // Moved back: the first reminder stands again, once, with its acknowledgment.
  calendar([{ kind: "deadline", event: event("hw-1") }]);
  const back = (await call({ action: "list" })).value!.receipts!;
  assert.deepEqual(back.map(r => [r.reminder.key, r.acknowledgedAt]), [[K18, "2026-12-14T12:00:00+09:00"]]);
});

test("red: a cancelled, dropped or past event's reminder is no longer listed", async () => {
  const { call, at, calendar } = harness();
  await call(DAY);
  assert.deepEqual(keys((await call({ action: "list" })).value), [[K18, "2026-12-14T18:00:00+09:00"]]);
  for (const status of ["cancelled", "proposed"] as const) {
    calendar([{ kind: "deadline", event: event("hw-1", "2026-12-14", "18:00", status) }]);
    assert.deepEqual((await call({ action: "list" })).value?.receipts, [], status);
  }
  calendar([]);
  assert.deepEqual((await call({ action: "list" })).value?.receipts, [], "dropped from the calendar");
  calendar([{ kind: "deadline", event: event("hw-1") }]);
  assert.deepEqual(keys((await call({ action: "list" })).value), [[K18, "2026-12-14T18:00:00+09:00"]], "confirmed again");
  at("2026-12-14T18:00:00+09:00");
  assert.deepEqual((await call({ action: "list" })).value?.receipts, [], "the deadline has passed");
});

test("a receipt stored before the due time was in the key counts for its own deadline and is not emitted twice", async () => {
  const { call, bucket, calendar } = harness();
  await call(DAY);
  const legacyKey = "deadline:hw-1:1440";
  const legacy: ReminderReceipt = { reminder: { key: legacyKey, kind: "deadline", eventKey: "hw-1", courseKey: "course-a", itemId: "item-hw-1",
    leadMinutes: 1440, dueAt: "2026-12-14T18:00:00+09:00", dueTimeStated: true, opensAt: "2026-12-13T18:00:00+09:00", attendanceState: null,
    source: ref("notice-hw-1"), attendanceEvidence: null }, emittedAt: "2026-12-13T19:00:00+09:00", shownAt: "2026-12-13T19:00:00+09:00", acknowledgedAt: null };
  await bucket.put(`attendance-reminders/ssu/fixture-student/receipts/${encodeURIComponent(legacyKey)}.json`, new TextEncoder().encode(JSON.stringify(legacy)));
  assert.deepEqual((await call({ action: "list" })).value?.receipts, [legacy]);
  calendar([{ kind: "deadline", event: event("hw-1", "2026-12-15", "09:00") }]);
  assert.deepEqual(keys((await call({ action: "list" })).value), [[K09, "2026-12-15T09:00:00+09:00"]]);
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
  assert.equal(await call({ ...DAY, base: null }), 200);
  assert.equal(await call({ action: "list" }), 503);
});

test("U83: the list answers when the next reminder opens, so the page can list again at that moment", async () => {
  const { call, at } = harness();
  assert.equal((await call({ action: "set-windows", windows: [{ kind: "deadline", leadMinutes: 60 }] })).status, 200);
  const early = await call({ action: "list" });
  assert.deepEqual([early.value?.receipts, early.value?.nextOpensAt], [[], "2026-12-14T17:00:00+09:00"]);
  at("2026-12-14T17:00:00+09:00");
  const due = await call({ action: "list" });
  assert.deepEqual([keys(due.value), due.value?.nextOpensAt], [[["deadline:hw-1:60@2026-12-14T18:00:00+09:00", "2026-12-14T18:00:00+09:00"]], null]);
  assert.equal((await call({ action: "set-windows", windows: [] })).status, 200);
  assert.equal((await call({ action: "list" })).value?.nextOpensAt, null, "no window, nothing to open");
});

// U116: reminder times edited on two devices never silently overwrite each other. A save names the setting it was
// edited from (base: that setting's updatedAt, null when none was saved); a stale base gets 409 with the current setting.
test("U116 red: a save from a device holding the old setting is refused with the current one, not applied over it", async () => {
  const { call } = harness();
  const old = (await call({ action: "list" })).value?.setting as { windows: unknown[]; updatedAt: string | null };
  assert.deepEqual(old, { windows: [], updatedAt: null });
  // Device 1 adds an attendance window.
  const one = await call({ action: "set-windows", base: old.updatedAt, windows: [{ kind: "attendance", leadMinutes: 120 }] });
  assert.equal(one.status, 200);
  // Device 2, still holding the old setting, adds 마감 1일 전.
  const two = await call({ action: "set-windows", base: old.updatedAt, windows: [{ kind: "deadline", leadMinutes: 1440 }] });
  assert.equal(two.status, 409, "the stale save is refused");
  assert.equal(two.value?.status, "changed");
  assert.deepEqual((two.value?.setting as { windows: unknown[] }).windows, [{ kind: "attendance", leadMinutes: 120 }], "with the current setting");
  assert.deepEqual((await call({ action: "list" })).value?.setting?.windows, [{ kind: "attendance", leadMinutes: 120 }], "device 1's window stands");
  // Saved again on the setting it now holds, device 2's change applies.
  const current = (two.value?.setting as { updatedAt: string }).updatedAt;
  const again = await call({ action: "set-windows", base: current,
    windows: [{ kind: "attendance", leadMinutes: 120 }, { kind: "deadline", leadMinutes: 1440 }] });
  assert.equal(again.status, 200);
});

test("U116 red: a save without a base is refused", async () => {
  const { call } = harness();
  assert.equal((await call({ action: "set-windows", windows: [{ kind: "deadline", leadMinutes: 60 }] }, { noBase: true })).status, 400);
  assert.deepEqual((await call({ action: "list" })).value?.setting?.windows, []);
});

test("U116 red: two saves from the same base at the same instant: one applies, the other gets 409", async () => {
  const { call } = harness();
  const [a, b] = await Promise.all([
    call({ action: "set-windows", base: null, windows: [{ kind: "attendance", leadMinutes: 120 }] }),
    call({ action: "set-windows", base: null, windows: [{ kind: "deadline", leadMinutes: 1440 }] })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const won = (a.status === 200 ? a : b).value?.setting as { windows: unknown[] };
  assert.deepEqual((await call({ action: "list" })).value?.setting?.windows, won.windows);
});

test("U116 red: every save gets a new version, even within one clock instant", async () => {
  const { call } = harness();
  const first = await call({ action: "set-windows", base: null, windows: [{ kind: "deadline", leadMinutes: 60 }] });
  const v1 = (first.value?.setting as { updatedAt: string }).updatedAt;
  const second = await call({ action: "set-windows", base: v1, windows: [{ kind: "deadline", leadMinutes: 120 }] });
  const v2 = (second.value?.setting as { updatedAt: string }).updatedAt;
  assert.equal(second.status, 200);
  assert.notEqual(v2, v1);
  assert.equal((await call({ action: "set-windows", base: v1, windows: [] })).status, 409, "the first version is stale now");
});

// U127: a deadline reminder whose event's assignment now has an LMS due date on another day still stands (its date is
// the confirmed one), but the list says so beside it; when the LMS day agrees again, the note is gone. Never stored.
test("U127 red: a standing reminder lists the moved LMS due date beside it, read from the current event, never stored", async () => {
  const lmsDue = { dueAt: "2026-12-21T14:59:00Z", date: "2026-12-21", time: "23:59" };
  const { call, bucket, calendar } = harness([{ kind: "deadline", event: { ...event("hw-1"), lmsDue } }]);
  assert.equal((await call(DAY)).status, 200);
  const listed = (await call({ action: "list" })).value!.receipts!;
  assert.deepEqual(listed.map(r => [r.reminder.key, r.reminder.lmsDue]), [[K18, lmsDue]]);
  const stored = await bucket.get(`attendance-reminders/${encodeURIComponent(owner.tenantId)}/${encodeURIComponent(owner.userId)}/receipts/${encodeURIComponent(K18)}.json`);
  assert.equal("lmsDue" in (JSON.parse(new TextDecoder().decode(await stored!.arrayBuffer())) as ReminderReceipt).reminder, false);
  calendar([{ kind: "deadline", event: event("hw-1") }]);
  assert.deepEqual((await call({ action: "list" })).value!.receipts!.map(r => [r.reminder.key, "lmsDue" in r.reminder]), [[K18, false]]);
});
