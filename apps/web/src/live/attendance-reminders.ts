import type { ReminderListAnswer, ReminderReceipt, ReminderWindow, ReminderWindowSetting } from "../../../../packages/contracts/src/attendance-reminder.js";

// U33a: the student's in-service reminders (POST /api/student/attendance-reminders). Reading lists the stored receipts
// and stores newly due ones; shown and acknowledge set their time once. Nothing here acts on attendance.
export type ReminderCommand = { action: "list" } | { action: "set-windows"; windows: readonly ReminderWindow[] }
  | { action: "shown" | "acknowledge"; key: string };
/** U83: nextOpensAt is when the next reminder opens (null when none will), read from the list answer. */
export type ReminderRead = { status: "ready"; setting: ReminderWindowSetting; receipts: readonly ReminderReceipt[]; nextOpensAt: string | null }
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
    if (!response.ok) return { status: "unavailable" };
    const body = await response.json() as Partial<ReminderListAnswer>;
    if (!body.setting || !Array.isArray(body.setting.windows)) return { status: "unavailable" };
    if (command.action === "set-windows") return readReminders({ action: "list" }, fetcher);
    const next = typeof body.nextOpensAt === "string" && !Number.isNaN(Date.parse(body.nextOpensAt)) ? body.nextOpensAt : null;
    return { status: "ready", setting: body.setting, receipts: Array.isArray(body.receipts) ? body.receipts : [], nextOpensAt: next };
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
