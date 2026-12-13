import type { ReminderListAnswer, ReminderReceipt, ReminderWindow, ReminderWindowSetting, ReminderWindowsChanged } from "../../../../packages/contracts/src/attendance-reminder.js";

// U33a: the student's in-service reminders (POST /api/student/attendance-reminders). Reading lists the stored receipts
// and stores newly due ones; shown and acknowledge set their time once. Nothing here acts on attendance.
export type ReminderCommand = { action: "list" } | { action: "set-windows"; base: string | null; windows: readonly ReminderWindow[] }
  | { action: "shown" | "acknowledge"; key: string };
/** U83: nextOpensAt is when the next reminder opens (null when none will), read from the list answer. U138: opensInMs is
 *  how long after this answer that is by the server's own clock (nextOpensAt − asOf); without asOf, by this device's. */
export type ReminderRead = { status: "ready"; setting: ReminderWindowSetting; receipts: readonly ReminderReceipt[]; nextOpensAt: string | null;
  opensInMs: number | null }
  | ReminderWindowsChanged
  | { status: "expired" | "unavailable" };

async function post(command: ReminderCommand, fetcher: typeof fetch): Promise<Response> {
  return fetcher("/api/student/attendance-reminders", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(command), signal: AbortSignal.timeout(10_000),
  });
}

/** list or set-windows; 401 is the shared expired state (DP04.27), anything else unreadable is unavailable. */
export async function readReminders(command: ReminderCommand & { action: "list" | "set-windows" }, fetcher: typeof fetch = fetch): Promise<ReminderRead> {
  try {
    const response = await post(command, fetcher);
    if (response.status === 401) return { status: "expired" };
    if (response.status === 409 && command.action === "set-windows") {
      const changed = await response.json().catch(() => null) as Partial<ReminderWindowsChanged> | null;
      return changed?.status === "changed" && changed.setting && Array.isArray(changed.setting.windows)
        ? { status: "changed", setting: changed.setting } : { status: "unavailable" };
    }
    if (!response.ok) return { status: "unavailable" };
    const body = await response.json() as Partial<ReminderListAnswer>;
    if (!body.setting || !Array.isArray(body.setting.windows)) return { status: "unavailable" };
    if (command.action === "set-windows") return readReminders({ action: "list" }, fetcher);
    const next = typeof body.nextOpensAt === "string" && !Number.isNaN(Date.parse(body.nextOpensAt)) ? body.nextOpensAt : null;
    const asOf = typeof body.asOf === "string" ? Date.parse(body.asOf) : NaN;
    const opensInMs = next === null ? null : Date.parse(next) - (Number.isNaN(asOf) ? Date.now() : asOf);
    return { status: "ready", setting: body.setting, receipts: Array.isArray(body.receipts) ? body.receipts : [], nextOpensAt: next, opensInMs };
  } catch { return { status: "unavailable" }; }
}

/** shown or acknowledge: the stored receipt, or the reason it could not be marked. */
export async function markReminder(command: ReminderCommand & { action: "shown" | "acknowledge" }, fetcher: typeof fetch = fetch)
  : Promise<ReminderReceipt | "expired" | "unavailable"> {
  try {
    const response = await post(command, fetcher);
    if (response.status === 401) return "expired";
    return response.ok ? await response.json() as ReminderReceipt : "unavailable";
  } catch { return "unavailable"; }
}

/** U116: the 알림 시간 being edited, the setting version it was edited from, and whether the student changed it. */
export interface WindowsDraft { windows: ReminderWindow[]; base: string | null; edited: boolean }
/** An untouched draft follows every read of the setting; an edited one keeps the student's windows and its base, so a
 *  save from it is checked against the setting it was edited from. */
export function draftAfterRead(draft: WindowsDraft | null, setting: ReminderWindowSetting): WindowsDraft {
  return draft?.edited ? draft : { windows: [...setting.windows], base: setting.updatedAt, edited: false };
}
/** After a refused save the student's draft stays, now on the setting stored since, so 저장 re-applies it knowingly. */
export function draftAfterConflict(draft: WindowsDraft, current: ReminderWindowSetting): WindowsDraft {
  return { windows: draft.windows, base: current.updatedAt, edited: true };
}
