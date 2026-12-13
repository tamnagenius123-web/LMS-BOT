import type { ReminderSubject } from "../../../packages/contracts/src/attendance-reminder.js";
import type { CalendarEventData } from "../../../packages/contracts/src/digest.js";
import type { R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import type { BrowserAuthEnv } from "./browser-auth.js";
import { handleStudentAttendanceReminders, type ReminderSubjectsPort } from "./student-attendance-reminders.js";

// U33a wiring for POST /api/student/attendance-reminders, kept out of index.ts so the hot file gets one call.
// Deadline subjects are the student's confirmed calendar events through the existing calendar read. Attendance
// subjects stay empty: there is no live U33 read yet, and attendance is never inferred from anything else.
type Owner = { tenantId: string; userId: string };
export interface CalendarEventsReader { events(owner: Owner, authorize: () => Promise<void>): Promise<readonly CalendarEventData[]> }

export function reminderSubjects(calendar: CalendarEventsReader | undefined): ReminderSubjectsPort | undefined {
  if (!calendar) return undefined;
  return async (owner, authorize) => (await calendar.events(owner, authorize))
    .filter(event => event.status === "confirmed" && event.date !== null)
    .map((event): ReminderSubject => ({ kind: "deadline", event }));
}

export function handleAttendanceRemindersRoute(request: Request, sessions: BrowserAuthEnv["APP_SESSIONS"],
  bucket: R2BucketLike | undefined, calendar: CalendarEventsReader | undefined): Promise<Response> {
  return handleStudentAttendanceReminders(request, sessions, { bucket, subjects: reminderSubjects(calendar) });
}
