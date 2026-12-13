import { createHash } from "node:crypto";
import type { CalendarEventData } from "../../contracts/src/digest.js";
import type {
  CalendarEventLink, CalendarExportEvent, CalendarRemoteReadback, CalendarSyncOutput, CalendarSyncPlan,
  CalendarSyncPlanEntry, CalendarSyncReadback, CalendarSyncSettings,
  GoogleCalendarEventBody, GoogleCalendarPort,
} from "../../contracts/src/workspace-calendar.js";
import { hashValue } from "../../core/src/collection.js";
import type { SqlPort } from "../../vault/src/sql.js";
import type { WorkspaceConnectionService } from "./workspace-connection.js";

export type CalendarSyncRefusalCode = "sync_not_enabled" | "cross_tenant";

export class CalendarSyncRefusal extends Error {
  constructor(public readonly code: CalendarSyncRefusalCode, message: string) {
    super(message);
  }
}

export interface WorkspaceCalendarDeps {
  workspace: WorkspaceConnectionService;
  calendar: GoogleCalendarPort;
  now?: () => number;
}

// Deterministic remote id: base32hex-safe characters only (a–v, 0–9),
// derived from the stable event key — the idempotency key of a sync.
export function remoteEventIdFor(eventKey: string): string {
  return `lmsbot${createHash("sha256").update(eventKey).digest("hex").slice(0, 40)}`;
}

const SEOUL = "Asia/Seoul";
function formatSeoul(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SEOUL, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const p = (t: string) => parts.find(x => x.type === t)!.value;
  return `${p("year")}-${p("month")}-${p("day")}T${p("hour")}:${p("minute")}:${p("second")}+09:00`;
}
function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d!) + 86_400_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}

// Maps one validated internal event to the exact Google body a write
// would send. Null when the event has no placement (an unresolved
// candidate) — such an event is a proposal, never a guessed write.
// A timed event lasts one hour (a stated class/exam slot carries no
// duration in U44's record); an untimed one is all-day.
// U86: with a display, the title is "<course name>: <item title>"; a missing course name falls back to the course key (said
// so in the description) and a missing item title to the date phrase. Without a display the body is unchanged.
export function mapCalendarEventBody(data: CalendarExportEvent): GoogleCalendarEventBody | null {
  if (data.date === null) return null;
  const display = data.display;
  const timing = data.time !== null
    ? { start: { dateTime: `${data.date}T${data.time}:00+09:00`, timeZone: SEOUL },
        end: { dateTime: formatSeoul(Date.parse(`${data.date}T${data.time}:00+09:00`) + 3_600_000), timeZone: SEOUL } }
    : { start: { date: data.date }, end: { date: nextDay(data.date) } };
  return {
    summary: `${display?.courseName ?? data.courseKey}: ${display?.itemTitle ?? data.candidate.text}`,
    description: [
      `LMS-BOT calendar event ${data.eventKey}`,
      `source: ${data.source.artifactId}@${data.source.revisionId}`,
      ...(data.periodStart !== null ? [`period start: ${data.periodStart} (this event is the period deadline)`] : []),
      ...(data.reason !== null ? [`note: ${data.reason}`] : []),
      ...(display ? [`date phrase: ${data.candidate.text}`] : []),
      ...(display && display.courseName === null ? ["course name unavailable: shown as its course key"] : []),
      // U82: a date the student confirmed says so, and keeps what the school's own text said and left open
      // (the school's text is named here only when U86's date phrase line does not already carry it)
      ...(data.decidedBy ? [`date confirmed by the student (내가 확정)${display ? "" : `; the school's text: ${data.candidate.text}`}`,
        ...(data.decidedBy.open.length ? [`the school's text left open: ${data.decidedBy.open.join(", ")}`] : [])] : []),
    ].join("\n"),
    status: data.status === "cancelled" ? "cancelled" : "confirmed",
    ...timing,
    extendedProperties: { private: { lmsBotEventKey: data.eventKey, lmsBotContentHash: "" } },
  };
}

export class WorkspaceCalendarSyncService {
  private readonly now: () => number;

  constructor(
    private readonly tenantId: string,
    private readonly userId: string,
    private readonly sql: SqlPort,
    private readonly deps: WorkspaceCalendarDeps,
  ) {
    this.now = deps.now ?? Date.now;
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_calendar_settings (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, metadata TEXT NOT NULL,
      PRIMARY KEY (tenant_id, user_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_calendar_links (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, event_key TEXT NOT NULL,
      metadata TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, event_key))`);
  }

  setEnabled(enabled: boolean, calendarId = "primary"): CalendarSyncSettings {
    const prior = this.loadSettings();
    const settings: CalendarSyncSettings = {
      tenantId: this.tenantId, userId: this.userId, enabled,
      calendarId, firstSyncApprovedAt: prior.firstSyncApprovedAt, updatedAt: this.now(),
    };
    this.saveSettings(settings);
    return settings;
  }

  readback(): CalendarSyncReadback {
    return { settings: this.loadSettings(), links: this.loadLinks() };
  }

  async preview(events: readonly CalendarExportEvent[]): Promise<CalendarSyncPlan> {
    this.assertTenant(events);
    return this.plan(events, new Map());
  }

  async sync(events: readonly CalendarExportEvent[],
    opts: { approveFirstSync?: boolean } = {}): Promise<CalendarSyncOutput> {
    this.assertTenant(events);
    const settings = this.loadSettings();
    if (!settings.enabled)
      throw new CalendarSyncRefusal("sync_not_enabled", "the user has not enabled Google Calendar sync");
    const firstSync = settings.firstSyncApprovedAt === null;
    if (firstSync && !opts.approveFirstSync) {
      return { status: "approval_required", plan: await this.plan(events, new Map()) };
    }
    const lease = await this.deps.workspace.leaseAccessToken("calendar");
    const token = lease.accessToken;
    const adopted = new Map<string, string>(); // eventKey -> remote id found by key
    const purged = new Set<string>(); // linked events Google no longer returns at all: written again by insert
    const plan = await this.plan(events, adopted, async (data, body, hash) => {
      const found = await this.deps.calendar.findByKey(token, settings.calendarId, data.eventKey);
      if (found) adopted.set(data.eventKey, found.id);
      return found;
    }, async link => {
      const remote = await this.deps.calendar.get(token, settings.calendarId, link.remoteEventId);
      if (!remote) purged.add(link.eventKey);
      return remote !== null && remote.status !== "cancelled";
    });
    const applied: CalendarSyncPlanEntry[] = [];
    const links = new Map(this.loadLinks().map(l => [l.eventKey, l]));
    for (const entry of plan.entries) {
      if (entry.action !== "create" && entry.action !== "update" && entry.action !== "cancel") continue;
      const data = events.find(e => e.eventKey === entry.eventKey)!;
      const body = entry.body!;
      const remoteId = links.get(entry.eventKey)?.remoteEventId ?? adopted.get(entry.eventKey) ?? remoteEventIdFor(entry.eventKey);
      if ((entry.action === "create" && !links.has(entry.eventKey) && !adopted.has(entry.eventKey)) || purged.has(entry.eventKey))
        await this.deps.calendar.insert(token, settings.calendarId, remoteId, body);
      else
        await this.deps.calendar.patch(token, settings.calendarId, remoteId, body);
      const link: CalendarEventLink = {
        eventKey: entry.eventKey, remoteEventId: remoteId,
        contentHash: body.extendedProperties.private.lmsBotContentHash,
        state: body.status, updatedAt: this.now(),
      };
      this.saveLink(link);
      links.set(entry.eventKey, link);
      applied.push(entry);
    }
    if (firstSync) this.saveSettings({ ...settings, firstSyncApprovedAt: this.now(), updatedAt: this.now() });
    return { status: "synced", plan, applied, links: [...links.values()] };
  }

  async verifyRemote(eventKey: string): Promise<CalendarRemoteReadback> {
    const link = this.loadLinks().find(l => l.eventKey === eventKey);
    if (!link) return { eventKey, remoteEventId: remoteEventIdFor(eventKey), present: false, status: null, contentHash: null };
    const lease = await this.deps.workspace.leaseAccessToken("calendar");
    const remote = await this.deps.calendar.get(lease.accessToken, this.loadSettings().calendarId, link.remoteEventId);
    if (!remote) return { eventKey, remoteEventId: link.remoteEventId, present: false, status: null, contentHash: null };
    // Google keeps an event the user deleted as status "cancelled": it is not on their calendar, so it is not present
    return { eventKey, remoteEventId: link.remoteEventId, present: remote.status !== "cancelled",
      status: remote.status, contentHash: remote.extendedProperties.private.lmsBotContentHash };
  }

  private assertTenant(events: readonly CalendarEventData[]): void {
    if (events.some(event => event.source.tenantId !== this.tenantId || event.digest.tenantId !== this.tenantId))
      throw new CalendarSyncRefusal("cross_tenant", "calendar sources and digests must belong to this tenant");
  }

  private async plan(events: readonly CalendarEventData[], adopted: Map<string, string>,
    probe?: (data: CalendarEventData, body: GoogleCalendarEventBody, hash: string) =>
      Promise<{ id: string } | null>,
    stillThere?: (link: CalendarEventLink) => Promise<boolean>): Promise<CalendarSyncPlan> {
    const links = new Map(this.loadLinks().map(l => [l.eventKey, l]));
    const entries: CalendarSyncPlanEntry[] = [];
    for (const data of events) {
      const link = links.get(data.eventKey);
      if (data.status === "proposed") {
        entries.push({ eventKey: data.eventKey, action: "proposal", reason: data.reason, body: null });
        continue;
      }
      const raw = mapCalendarEventBody(data);
      if (raw === null) {
        entries.push({ eventKey: data.eventKey, action: "proposal",
          reason: "the candidate has no resolved date — it stays a proposal until the user confirms one", body: null });
        continue;
      }
      const hash = await hashValue({ ...raw, extendedProperties: { private: { lmsBotEventKey: data.eventKey } } });
      const body: GoogleCalendarEventBody = {
        ...raw, extendedProperties: { private: { lmsBotEventKey: data.eventKey, lmsBotContentHash: hash } },
      };
      if (data.status === "cancelled") {
        if (!link) entries.push({ eventKey: data.eventKey, action: "noop",
          reason: "no remote event exists for this key — nothing to cancel", body: null });
        else if (link.state === "cancelled") entries.push({ eventKey: data.eventKey, action: "unchanged", reason: null, body });
        else entries.push({ eventKey: data.eventKey, action: "cancel", reason: data.reason, body });
        continue;
      }
      if (link && link.contentHash === hash && link.state === "confirmed") {
        // the same content was written before; a write is skipped only while the event is really still in Google
        // (sync reads it; preview stays offline and trusts the link)
        if (!stillThere || await stillThere(link)) {
          entries.push({ eventKey: data.eventKey, action: "unchanged", reason: null, body });
          continue;
        }
        entries.push({ eventKey: data.eventKey, action: "update",
          reason: "the exported event was deleted or cancelled in Google — written again", body });
        continue;
      }
      if (!link && probe) {
        const found = await probe(data, body, hash);
        if (found) {
          adopted.set(data.eventKey, found.id);
          entries.push({ eventKey: data.eventKey, action: "update",
            reason: "a remote event already carries this key (an earlier write whose link was lost) — adopted, not duplicated", body });
          continue;
        }
      }
      entries.push({ eventKey: data.eventKey, action: link ? "update" : "create", reason: null, body });
    }
    return { entries, requiresApproval: this.loadSettings().firstSyncApprovedAt === null };
  }

  private loadSettings(): CalendarSyncSettings {
    const rows = this.sql.rows("SELECT metadata FROM workspace_calendar_settings WHERE tenant_id = ? AND user_id = ?",
      this.tenantId, this.userId);
    if (rows.length) return JSON.parse(String(rows[0]!.metadata)) as CalendarSyncSettings;
    return { tenantId: this.tenantId, userId: this.userId, enabled: false,
      calendarId: "primary", firstSyncApprovedAt: null, updatedAt: 0 };
  }

  private saveSettings(settings: CalendarSyncSettings): void {
    this.sql.run(`INSERT INTO workspace_calendar_settings(tenant_id, user_id, metadata) VALUES(?,?,?)
      ON CONFLICT(tenant_id, user_id) DO UPDATE SET metadata = excluded.metadata`,
      this.tenantId, this.userId, JSON.stringify(settings));
  }

  private loadLinks(): CalendarEventLink[] {
    return this.sql.rows("SELECT metadata FROM workspace_calendar_links WHERE tenant_id = ? AND user_id = ? ORDER BY event_key",
      this.tenantId, this.userId).map(r => JSON.parse(String(r.metadata)) as CalendarEventLink);
  }

  private saveLink(link: CalendarEventLink): void {
    this.sql.run(`INSERT INTO workspace_calendar_links(tenant_id, user_id, event_key, metadata) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, event_key) DO UPDATE SET metadata = excluded.metadata`,
      this.tenantId, this.userId, link.eventKey, JSON.stringify(link));
  }
}
