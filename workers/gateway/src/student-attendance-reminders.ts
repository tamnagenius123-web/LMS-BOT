import { z } from "zod";
import type { Reminder, ReminderListAnswer, ReminderReceipt, ReminderSubject, ReminderWindowSetting, ReminderWindowsChanged } from "../../../packages/contracts/src/attendance-reminder.js";
import { nextReminderOpening, reminderKey, reminderStands, scheduleReminders } from "../../../packages/core/src/plugins/attendance-reminders.js";
import type { R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

// U33a (F3-R14): the student reminder route and its per-user receipt store.
// list runs the pure scheduler and stores each newly due reminder put-if-absent, so a
// replayed or concurrent round stores one receipt per key, and returns only the receipts
// whose event still stands (U64). shown and acknowledge set
// their time once. There is no attendance action and no external delivery here.
// U116: set-windows names the setting it was edited from (base: its updatedAt, null when none was saved). A stale base,
// or a save that loses the conditional write to another one at the same instant, answers 409 with the current setting,
// so two devices never silently overwrite each other's windows.

type Owner = { tenantId: string; userId: string };
// authorize re-reads the session and throws AuthorityChanged once the student may no longer read their sources.
export type ReminderSubjectsPort = (owner: Owner, authorize: () => Promise<void>) => Promise<readonly ReminderSubject[]>;
export interface AttendanceReminderDeps { bucket?: R2BucketLike; subjects?: ReminderSubjectsPort; now?: () => string }

const key = z.string().min(1).max(512);
const commands = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({ action: z.literal("set-windows"), base: z.string().min(1).max(64).nullable(), windows: z.array(z.strictObject({
    kind: z.enum(["attendance", "deadline"]), leadMinutes: z.number().int().min(1).max(60 * 24 * 30) })).max(8) }),
  z.strictObject({ action: z.literal("shown"), key }),
  z.strictObject({ action: z.literal("acknowledge"), key }),
]);
const reply = (status: number, value: unknown = null) => Response.json(value, { status, headers: { "cache-control": "private, no-store" } });

const encoder = new TextEncoder();
const prefix = (owner: Owner) => `attendance-reminders/${encodeURIComponent(owner.tenantId)}/${encodeURIComponent(owner.userId)}/`;
const receiptPath = (owner: Owner, reminderKey: string) => `${prefix(owner)}receipts/${encodeURIComponent(reminderKey)}.json`;

class ReceiptStore {
  constructor(private readonly bucket: R2BucketLike) {}
  private async read<T>(path: string): Promise<{ value: T; etag: string } | null> {
    const found = await this.bucket.get(path);
    return found ? { value: JSON.parse(new TextDecoder().decode(await found.arrayBuffer())) as T, etag: found.etag } : null;
  }
  async setting(owner: Owner): Promise<ReminderWindowSetting> {
    return (await this.settingEntry(owner))?.value ?? { windows: [], updatedAt: null };
  }
  settingEntry(owner: Owner) { return this.read<ReminderWindowSetting>(`${prefix(owner)}setting.json`); }
  /** U116: written only over the exact stored object it was checked against (or only if none exists); false otherwise. */
  async writeSetting(owner: Owner, setting: ReminderWindowSetting, etag: string | null): Promise<boolean> {
    const written = await this.bucket.put(`${prefix(owner)}setting.json`, encoder.encode(JSON.stringify(setting)),
      { onlyIf: etag === null ? { etagDoesNotMatch: "*" } : { etagMatches: etag } });
    return written !== null;
  }
  async receipts(owner: Owner): Promise<ReminderReceipt[]> {
    const paths: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.bucket.list({ prefix: `${prefix(owner)}receipts/`, cursor });
      paths.push(...page.objects.map(object => object.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    const found = await Promise.all(paths.map(path => this.read<ReminderReceipt>(path)));
    return found.flatMap(entry => entry ? [entry.value] : [])
      .sort((a, b) => a.reminder.dueAt.localeCompare(b.reminder.dueAt) || a.reminder.key.localeCompare(b.reminder.key));
  }
  // Put-if-absent: the first writer of a key wins, every replay is a no-op.
  async record(owner: Owner, reminder: Reminder, at: string): Promise<void> {
    const receipt: ReminderReceipt = { reminder, emittedAt: at, shownAt: null, acknowledgedAt: null };
    await this.bucket.put(receiptPath(owner, reminder.key), encoder.encode(JSON.stringify(receipt)), { onlyIf: { etagDoesNotMatch: "*" } });
  }
  async mark(owner: Owner, reminderKey: string, field: "shown" | "acknowledge", at: string): Promise<ReminderReceipt | null> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = await this.read<ReminderReceipt>(receiptPath(owner, reminderKey));
      if (!current) return null;
      const next = { ...current.value, shownAt: current.value.shownAt ?? at,
        acknowledgedAt: field === "acknowledge" ? current.value.acknowledgedAt ?? at : current.value.acknowledgedAt };
      if (next.shownAt === current.value.shownAt && next.acknowledgedAt === current.value.acknowledgedAt) return current.value;
      const written = await this.bucket.put(receiptPath(owner, reminderKey), encoder.encode(JSON.stringify(next)), { onlyIf: { etagMatches: current.etag } });
      if (written) return next;
    }
    throw new Error("reminder receipt contended");
  }
}

export async function handleStudentAttendanceReminders(request: Request, sessions: BrowserAuthEnv["APP_SESSIONS"],
  deps: AttendanceReminderDeps): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin || url.search) return reply(403);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  if (!sessions || !deps.bucket) return reply(503);
  try {
    const actor = await readAppSession(token, sessions);
    if (!actor) return reply(401);
    const text = await request.text();
    if (text.length > 4096) return reply(400);
    let body: unknown;
    try { body = JSON.parse(text); } catch { return reply(400); }
    const input = commands.safeParse(body);
    if (!input.success) return reply(400);
    const command = input.data;
    const owner = { tenantId: actor.tenantId, userId: actor.userId };
    const store = new ReceiptStore(deps.bucket);
    const now = deps.now?.() ?? new Date().toISOString();
    if (command.action === "set-windows") {
      const stored = await store.settingEntry(owner);
      const changed = async () => reply(409, { status: "changed", setting: await store.setting(owner) } satisfies ReminderWindowsChanged);
      if ((stored?.value.updatedAt ?? null) !== command.base) return changed();
      const unique = new Map(command.windows.map(window => [`${window.kind}:${window.leadMinutes}`, window]));
      // The version moves on with every save, even two within one clock instant.
      const prior = stored?.value.updatedAt ? Date.parse(stored.value.updatedAt) : NaN;
      const updatedAt = Number.isNaN(prior) || Date.parse(now) > prior ? now : new Date(prior + 1).toISOString();
      const setting = { windows: [...unique.values()], updatedAt };
      if (!await store.writeSetting(owner, setting, stored?.etag ?? null)) return changed();
      return reply(200, { setting });
    }
    if (command.action === "shown" || command.action === "acknowledge") {
      const receipt = await store.mark(owner, command.key, command.action, now);
      return receipt ? reply(200, receipt) : reply(404);
    }
    const setting = await store.setting(owner);
    // Only reminders whose event still stands are listed. Without a window the calendar is not read, so none can be
    // shown as standing. Every receipt stays stored as evidence; shown and acknowledge still reach it by its key.
    let receipts: ReminderReceipt[] = [];
    let nextOpensAt: string | null = null;
    if (setting.windows.length > 0) {
      // Scheduling reads the student's sources (the calendar), so it needs the same authority as the calendar read.
      const authorize = async () => {
        const live = await readAppSession(token, sessions);
        if (!live || live.tenantId !== owner.tenantId || live.userId !== owner.userId ||
          !mayManageOwnStudentMemory(live) || !live.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
      };
      await authorize();
      if (!deps.subjects) return reply(503); // no calendar to schedule from; stored receipts are still readable without windows
      const subjects = await deps.subjects(owner, authorize);
      // Identity comes from the stored reminder's fields, so a receipt stored before the due time was in the key still counts.
      const emitted = new Set((await store.receipts(owner)).map(receipt => reminderKey(receipt.reminder)));
      const due = scheduleReminders({ now, setting, subjects, emitted });
      for (const reminder of due) { await store.record(owner, reminder, now); emitted.add(reminderKey(reminder)); }
      // U127: a standing reminder says when its event's LMS due date now names another day. Derived from the current
      // event on each list, never stored, so it goes away when the days agree again.
      receipts = (await store.receipts(owner)).filter(receipt => reminderStands(receipt.reminder, subjects, now)).map(receipt => {
        const { lmsDue: _stored, ...reminder } = receipt.reminder;
        const lmsDue = subjects.find(s => s.kind === reminder.kind && s.event.eventKey === reminder.eventKey)?.event.lmsDue;
        return { ...receipt, reminder: lmsDue ? { ...reminder, lmsDue } : reminder };
      });
      // U83: when the next one opens, so the page can list again at that moment instead of polling.
      nextOpensAt = nextReminderOpening({ now, setting, subjects, emitted });
    }
    const answer: ReminderListAnswer = { setting, receipts, nextOpensAt };
    return reply(200, answer);
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
