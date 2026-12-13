import type { Reminder, ReminderSubject, ReminderWindowSetting } from "../../../contracts/src/attendance-reminder.js";

// U33a pure reminder scheduler (F3-R14), beside the U33 reader. It takes the clock,
// the student's windows, the subjects and the keys already emitted, and returns the
// reminders newly due. It holds no ports: storing receipts is the caller's job.

export interface ReminderScheduleInput {
  now: string; // ISO 8601
  setting: ReminderWindowSetting;
  subjects: readonly ReminderSubject[];
  emitted: ReadonlySet<string>; // keys of reminders already emitted for this user
}

const KST_MS = 9 * 60 * 60 * 1000;
const kst = (ms: number): string => new Date(ms + KST_MS).toISOString().slice(0, 19) + "+09:00";

export function scheduleReminders(input: ReminderScheduleInput): Reminder[] {
  const now = Date.parse(input.now);
  const seen = new Set(input.emitted);
  const due: Reminder[] = [];
  for (const subject of input.subjects) {
    const { event } = subject;
    // Only a confirmed, placed event is a deadline; a proposal is never guessed into one.
    if (event.status !== "confirmed" || event.date === null) continue;
    if (subject.kind === "attendance" && subject.status.state === "attended") continue;
    const deadline = Date.parse(`${event.date}T${event.time ?? "23:59"}:00+09:00`);
    if (Number.isNaN(deadline)) continue;
    for (const window of input.setting.windows) {
      if (window.kind !== subject.kind || !(window.leadMinutes > 0)) continue;
      const key = `${subject.kind}:${event.eventKey}:${window.leadMinutes}`;
      const opens = deadline - window.leadMinutes * 60_000;
      if (seen.has(key) || now < opens || now >= deadline) continue;
      seen.add(key);
      const attendance = subject.kind === "attendance" ? subject.status : null;
      due.push({ key, kind: subject.kind, eventKey: event.eventKey, courseKey: event.courseKey, itemId: event.itemId,
        leadMinutes: window.leadMinutes, dueAt: kst(deadline), dueTimeStated: event.time !== null, opensAt: kst(opens),
        attendanceState: attendance && attendance.state !== "attended" ? attendance.state : null,
        source: event.source, attendanceEvidence: attendance?.evidence ?? null });
    }
  }
  return due;
}
