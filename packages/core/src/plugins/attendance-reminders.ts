import type { Reminder, ReminderSubject, ReminderWindowSetting } from "../../../contracts/src/attendance-reminder.js";

export interface ReminderScheduleInput {
  now: string;
  setting: ReminderWindowSetting;
  subjects: readonly ReminderSubject[];
  emitted: ReadonlySet<string>;
}

// U33a stub: signature only, so the red tests compile.
export function scheduleReminders(_input: ReminderScheduleInput): Reminder[] {
  return [];
}
