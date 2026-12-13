import type { ReminderSubject } from "../../../packages/contracts/src/attendance-reminder.js";
import type { R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import type { BrowserAuthEnv } from "./browser-auth.js";

type Owner = { tenantId: string; userId: string };
export type ReminderSubjectsPort = (owner: Owner) => Promise<readonly ReminderSubject[]>;
export interface AttendanceReminderDeps { bucket?: R2BucketLike; subjects?: ReminderSubjectsPort; now?: () => string }

// U33a stub: signature only, so the red tests compile.
export async function handleStudentAttendanceReminders(_request: Request, _sessions: BrowserAuthEnv["APP_SESSIONS"],
  _deps: AttendanceReminderDeps): Promise<Response> {
  return Response.json(null, { status: 501 });
}
