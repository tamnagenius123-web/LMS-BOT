import type { Reminder, ReminderSubject, ReminderWindowSetting } from "../../../contracts/src/attendance-reminder.js";

// U33a pure reminder scheduler (F3-R14), beside the U33 reader. It takes the clock,
// the student's windows, the subjects and the keys already emitted, and returns the
// reminders newly due. It holds no ports: storing receipts is the caller's job.

export interface ReminderScheduleInput {
  now: string; // ISO 8601
  setting: ReminderWindowSetting;
  subjects: readonly ReminderSubject[];
  emitted: ReadonlySet<string>; // reminderKey of each reminder already emitted for this user
}

const KST_MS = 9 * 60 * 60 * 1000;
const kst = (ms: number): string => new Date(ms + KST_MS).toISOString().slice(0, 19) + "+09:00";

// A reminder's identity: kind, event, window and the due time it was emitted for. The calendar keeps an
// eventKey across edits, so the due time is what makes a moved deadline a new reminder; the same round
// re-run yields the same keys. Derived from the reminder's fields, so a receipt stored under an older key
// shape still counts for its own due time.
export const reminderKey = (r: Pick<Reminder, "kind" | "eventKey" | "leadMinutes" | "dueAt">): string =>
  `${r.kind}:${r.eventKey}:${r.leadMinutes}@${r.dueAt}`;

// The deadline of a confirmed, placed event, in ms; null when the event is not a deadline. A proposal is never guessed into one.
function deadlineOf(subject: ReminderSubject): number | null {
  const { event } = subject;
  if (event.status !== "confirmed" || event.date === null) return null;
  const deadline = Date.parse(`${event.date}T${event.time ?? "23:59"}:00+09:00`);
  return Number.isNaN(deadline) ? null : deadline;
}

// A stored reminder stands while its event is still confirmed at the same due time and that time is still ahead.
export function reminderStands(reminder: Reminder, subjects: readonly ReminderSubject[], now: string): boolean {
  const at = Date.parse(now);
  return subjects.some(subject => {
    const deadline = deadlineOf(subject);
    return deadline !== null && subject.kind === reminder.kind && subject.event.eventKey === reminder.eventKey &&
      kst(deadline) === reminder.dueAt && at < deadline;
  });
}

/** Every reminder the windows schedule for these subjects, with its opening and deadline in ms. scheduleReminders and
 *  nextReminderOpening both read it, so they share one set of rules (U83). */
function* candidates(input: Pick<ReminderScheduleInput, "setting" | "subjects">) {
  for (const subject of input.subjects) {
    const deadline = deadlineOf(subject);
    if (deadline === null) continue;
    if (subject.kind === "attendance" && subject.status.state === "attended") continue;
    const dueAt = kst(deadline);
    for (const window of input.setting.windows) {
      if (window.kind !== subject.kind || !(window.leadMinutes > 0)) continue;
      const key = reminderKey({ kind: subject.kind, eventKey: subject.event.eventKey, leadMinutes: window.leadMinutes, dueAt });
      yield { subject, window, key, dueAt, deadline, opens: deadline - window.leadMinutes * 60_000 };
    }
  }
}

export function scheduleReminders(input: ReminderScheduleInput): Reminder[] {
  const now = Date.parse(input.now);
  const seen = new Set(input.emitted);
  const due: Reminder[] = [];
  for (const { subject, window, key, dueAt, deadline, opens } of candidates(input)) {
    if (seen.has(key) || now < opens || now >= deadline) continue;
    seen.add(key);
    const { event } = subject;
    const attendance = subject.kind === "attendance" ? subject.status : null;
    due.push({ key, kind: subject.kind, eventKey: event.eventKey, courseKey: event.courseKey, itemId: event.itemId,
      leadMinutes: window.leadMinutes, dueAt, dueTimeStated: event.time !== null, opensAt: kst(opens),
      attendanceState: attendance && attendance.state !== "attended" ? attendance.state : null,
      source: event.source, attendanceEvidence: attendance?.evidence ?? null,
      ...event.decidedBy ? { decidedBy: "student" as const } : {} });
  }
  return due;
}

/** U83: when the next reminder not yet emitted opens (KST ISO 8601), or null when none will. A list at that time
 *  emits it through scheduleReminders, so a client can wait for exactly that moment instead of polling. */
export function nextReminderOpening(input: ReminderScheduleInput): string | null {
  const now = Date.parse(input.now);
  let next: number | null = null;
  for (const { key, opens } of candidates(input)) {
    if (input.emitted.has(key) || opens <= now) continue;
    if (next === null || opens < next) next = opens;
  }
  return next === null ? null : kst(next);
}
