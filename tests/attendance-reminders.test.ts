import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { AttendanceEvidence, AttendanceStatus } from "../packages/contracts/src/attendance.js";
import { ATTENDANCE_SOURCE_LOCATOR } from "../packages/contracts/src/attendance.js";
import type { ReminderSubject, ReminderWindowSetting } from "../packages/contracts/src/attendance-reminder.js";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { nextReminderOpening, scheduleReminders } from "../packages/core/src/plugins/attendance-reminders.js";

// U33a (F3-R14): one in-service reminder per configured window, never a second on replay.
const ref = (artifactId: string) => ({ tenantId: "t-1", artifactId, revisionId: "r-1" });
function event(eventKey: string, date: string | null, time: string | null, status: CalendarEventData["status"] = "confirmed"): CalendarEventData {
  return { eventKey, status, reason: status === "confirmed" ? null : "fixture", courseKey: "course-a", itemId: `item-${eventKey}`,
    candidateIndex: 0, candidate: { text: "마감", span: { start: 0, end: 2 }, status: "resolved", basis: "absolute", date, endDate: null,
      time, weekday: null, reason: null, flags: [], segmentIndex: null },
    date, time, periodStart: null, digest: ref("digest-1"), source: ref(`notice-${eventKey}`), occurrence: null, supersedesRevision: null };
}
const evidence: AttendanceEvidence = { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: "td.xnlaltas-table-column-attendance_status", week: "1", lesson: "1" };
const status = (state: AttendanceStatus["state"]): AttendanceStatus => state === "attended"
  ? { state, marker: "출석", observedAt: "2026-12-14T08:00:00+09:00", evidence }
  : state === "not-attended" ? { state, marker: "결석", observedAt: "2026-12-14T08:00:00+09:00", evidence }
  : { state, marker: null, reason: "status-cell-empty", observedAt: "2026-12-14T08:00:00+09:00", evidence };
const windows = (...list: ReminderWindowSetting["windows"]): ReminderWindowSetting => ({ windows: list, updatedAt: "2026-12-13T00:00:00+09:00" });
const NOW = "2026-12-14T12:00:00+09:00";
const DEADLINE: ReminderSubject = { kind: "deadline", event: event("hw-1", "2026-12-14", "18:00") };
const ATTEND = (state: AttendanceStatus["state"]): ReminderSubject => ({ kind: "attendance", event: event("lec-1", "2026-12-14", "23:59"), status: status(state) });

test("red: a replayed schedule emits exactly one reminder per window", () => {
  const setting = windows({ kind: "deadline", leadMinutes: 1440 });
  const first = scheduleReminders({ now: NOW, setting, subjects: [DEADLINE], emitted: new Set() });
  assert.equal(first.length, 1);
  const replay = scheduleReminders({ now: NOW, setting, subjects: [DEADLINE], emitted: new Set(first.map(r => r.key)) });
  assert.deepEqual(replay, []);
  // The same subject twice in one round is still one reminder.
  assert.equal(scheduleReminders({ now: NOW, setting, subjects: [DEADLINE, DEADLINE], emitted: new Set() }).length, 1);
  // A later round, still inside the window, does not re-emit.
  assert.deepEqual(scheduleReminders({ now: "2026-12-14T17:00:00+09:00", setting, subjects: [DEADLINE], emitted: new Set(first.map(r => r.key)) }), []);
});

test("red: a moved deadline gets a fresh reminder at its new time; re-running either round stays idempotent", () => {
  const setting = windows({ kind: "deadline", leadMinutes: 1440 });
  const [before] = scheduleReminders({ now: NOW, setting, subjects: [DEADLINE], emitted: new Set() });
  assert.equal(before?.key, "deadline:hw-1:1440@2026-12-14T18:00:00+09:00");
  // The calendar keeps the eventKey across an edit; only the date and time move.
  const moved: ReminderSubject = { kind: "deadline", event: event("hw-1", "2026-12-15", "09:00") };
  const emitted = new Set([before!.key]);
  const after = scheduleReminders({ now: NOW, setting, subjects: [moved], emitted });
  assert.deepEqual(after.map(r => [r.key, r.dueAt, r.opensAt]),
    [["deadline:hw-1:1440@2026-12-15T09:00:00+09:00", "2026-12-15T09:00:00+09:00", "2026-12-14T09:00:00+09:00"]]);
  emitted.add(after[0]!.key);
  assert.deepEqual(scheduleReminders({ now: NOW, setting, subjects: [moved], emitted }), []);
  // Moved back to the first time: that reminder was already emitted, so nothing new.
  assert.deepEqual(scheduleReminders({ now: NOW, setting, subjects: [DEADLINE], emitted }), []);
  // A moved deadline whose window has not opened yet waits for it.
  const far: ReminderSubject = { kind: "deadline", event: event("hw-1", "2026-12-20", "18:00") };
  assert.deepEqual(scheduleReminders({ now: NOW, setting, subjects: [far], emitted }), []);
});

test("no window set means no reminder: there is no default", () => {
  assert.deepEqual(scheduleReminders({ now: NOW, setting: windows(), subjects: [DEADLINE, ATTEND("unconfirmed")], emitted: new Set() }), []);
});

test("a reminder is due from opensAt until the deadline, and carries its provenance", () => {
  const setting = windows({ kind: "deadline", leadMinutes: 120 });
  assert.deepEqual(scheduleReminders({ now: "2026-12-14T15:59:00+09:00", setting, subjects: [DEADLINE], emitted: new Set() }), []);
  assert.deepEqual(scheduleReminders({ now: "2026-12-14T18:00:00+09:00", setting, subjects: [DEADLINE], emitted: new Set() }), []);
  const [reminder] = scheduleReminders({ now: "2026-12-14T16:00:00+09:00", setting, subjects: [DEADLINE], emitted: new Set() });
  assert.deepEqual(reminder, { key: "deadline:hw-1:120@2026-12-14T18:00:00+09:00", kind: "deadline", eventKey: "hw-1", courseKey: "course-a", itemId: "item-hw-1",
    leadMinutes: 120, dueAt: "2026-12-14T18:00:00+09:00", dueTimeStated: true, opensAt: "2026-12-14T16:00:00+09:00",
    attendanceState: null, source: ref("notice-hw-1"), attendanceEvidence: null });
});

test("each configured window is its own reminder, and windows apply only to their kind", () => {
  const setting = windows({ kind: "deadline", leadMinutes: 1440 }, { kind: "deadline", leadMinutes: 360 }, { kind: "attendance", leadMinutes: 1440 });
  const keys = scheduleReminders({ now: NOW, setting, subjects: [DEADLINE], emitted: new Set() }).map(r => r.key).sort();
  assert.deepEqual(keys, ["deadline:hw-1:1440@2026-12-14T18:00:00+09:00", "deadline:hw-1:360@2026-12-14T18:00:00+09:00"]);
});

test("attended stops the attendance reminder; unconfirmed and not-attended still remind with their state", () => {
  const setting = windows({ kind: "attendance", leadMinutes: 1440 });
  assert.deepEqual(scheduleReminders({ now: NOW, setting, subjects: [ATTEND("attended")], emitted: new Set() }), []);
  for (const state of ["unconfirmed", "not-attended"] as const) {
    const [reminder] = scheduleReminders({ now: NOW, setting, subjects: [ATTEND(state)], emitted: new Set() });
    assert.equal(reminder?.attendanceState, state);
    assert.equal(reminder?.key, "attendance:lec-1:1440@2026-12-14T23:59:00+09:00");
    assert.deepEqual(reminder?.attendanceEvidence, evidence);
  }
});

test("only confirmed, placed events are reminded; a date without a time is that day's end and says so", () => {
  const setting = windows({ kind: "deadline", leadMinutes: 1440 });
  for (const subject of [event("p", "2026-12-14", "18:00", "proposed"), event("c", "2026-12-14", "18:00", "cancelled"), event("u", null, null)]) {
    assert.deepEqual(scheduleReminders({ now: NOW, setting, subjects: [{ kind: "deadline", event: subject }], emitted: new Set() }), []);
  }
  const [dateOnly] = scheduleReminders({ now: NOW, setting, subjects: [{ kind: "deadline", event: event("d", "2026-12-14", null) }], emitted: new Set() });
  assert.equal(dateOnly?.dueAt, "2026-12-14T23:59:00+09:00");
  assert.equal(dateOnly?.dueTimeStated, false);
});

test("the scheduler is pure: no ports, no network, no attendance action", () => {
  const source = readFileSync(new URL("../packages/core/src/plugins/attendance-reminders.ts", import.meta.url), "utf8");
  const imports = [...source.matchAll(/^import[^;]*from\s+"([^"]+)"/gm)].map(match => match[1]);
  assert.deepEqual(imports, ["../../../contracts/src/attendance-reminder.js"]);
  for (const forbidden of [/\bfetch\b/, /\bclick\b/, /\.play\(/, /\bDate\.now\b/, /new Date\(\)/]) assert.doesNotMatch(source, forbidden);
});

test("U83: nextReminderOpening and scheduleReminders agree: nothing opens before the named time, and at it exactly that reminder does", () => {
  const setting = windows({ kind: "deadline", leadMinutes: 60 }, { kind: "deadline", leadMinutes: 1440 }, { kind: "attendance", leadMinutes: 120 });
  const subjects = [DEADLINE, ATTEND("unconfirmed"), { kind: "deadline", event: event("hw-2", "2026-12-16", "09:00") } as ReminderSubject];
  const emitted = new Set<string>();
  let now = NOW, opened = 0;
  for (let step = 0; step < 10; step++) {
    for (const r of scheduleReminders({ now, setting, subjects, emitted })) emitted.add(r.key);
    const next = nextReminderOpening({ now, setting, subjects, emitted });
    if (next === null) break;
    assert.ok(Date.parse(next) > Date.parse(now), "the next opening is in the future");
    // One millisecond before it, nothing new is due; at it, every reminder that opens then is due, and nothing else.
    const before = new Date(Date.parse(next) - 1).toISOString();
    assert.deepEqual(scheduleReminders({ now: before, setting, subjects, emitted }), []);
    const at = scheduleReminders({ now: next, setting, subjects, emitted });
    assert.ok(at.length > 0, `a reminder opens at ${next}`);
    assert.ok(at.every(r => Date.parse(r.opensAt) === Date.parse(next)), "only reminders opening at that time");
    now = next; opened += at.length;
  }
  // 18:00 hw-1 opens at 17:00 (12:00 was already inside its 24 h window); lec-1 at 21:59; hw-2 at 12-15 09:00 and 12-16 08:00.
  assert.equal(opened, 4);
  assert.equal(nextReminderOpening({ now, setting, subjects, emitted }), null, "nothing left to open");
});

test("U83: no window, an attended item or a proposal has no next opening", () => {
  assert.equal(nextReminderOpening({ now: NOW, setting: windows(), subjects: [DEADLINE], emitted: new Set() }), null);
  assert.equal(nextReminderOpening({ now: NOW, setting: windows({ kind: "attendance", leadMinutes: 60 }), subjects: [ATTEND("attended")], emitted: new Set() }), null);
  const proposal: ReminderSubject = { kind: "deadline", event: event("hw-3", "2026-12-15", "18:00", "proposed") };
  assert.equal(nextReminderOpening({ now: NOW, setting: windows({ kind: "deadline", leadMinutes: 60 }), subjects: [proposal], emitted: new Set() }), null);
});
