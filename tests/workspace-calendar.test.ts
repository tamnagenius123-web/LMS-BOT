import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import {
  WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type GoogleTokenGrant,
} from "../packages/contracts/src/workspace-connection.js";
import type {
  GoogleCalendarEvent, GoogleCalendarEventBody, GoogleCalendarPort,
} from "../packages/contracts/src/workspace-calendar.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import {
  CalendarSyncRefusal, WorkspaceCalendarSyncService, mapCalendarEventBody, remoteEventIdFor,
} from "../packages/providers/src/workspace-calendar.js";

// GW05 — Google Calendar synchronization. Synthetic fixtures only: the
// fake calendar port below is the only Google Calendar surface, the
// OAuth port is GW01's synthetic pattern, and no real calendar, account,
// or token exists in this file.

const KEY = Buffer.alloc(32, 7).toString("base64");
const TENANT = "tenant-a";
const USER = "user-a";

class FakeOAuth implements GoogleOAuthPort {
  grant: GoogleTokenGrant = {
    accessToken: "synthetic-google-access-1001", refreshToken: "synthetic-google-refresh-1002",
    expiresInSec: 3600, grantedScopeUris: [WORKSPACE_SCOPE_URIS.calendar],
  };
  async exchangeCode(): Promise<GoogleTokenGrant> { return this.grant; }
  async refresh(): Promise<Omit<GoogleTokenGrant, "grantedScopeUris">> {
    return { accessToken: "synthetic-google-access-1003", expiresInSec: 3600 };
  }
  async revoke(): Promise<void> {}
}

class FakeCalendar implements GoogleCalendarPort {
  readonly events = new Map<string, GoogleCalendarEvent>();
  readonly calls: string[] = [];
  async findByKey(_t: string, _c: string, eventKey: string): Promise<GoogleCalendarEvent | null> {
    this.calls.push(`find:${eventKey}`);
    for (const e of this.events.values())
      if (e.extendedProperties.private.lmsBotEventKey === eventKey) return e;
    return null;
  }
  async insert(_t: string, _c: string, eventId: string, body: GoogleCalendarEventBody): Promise<GoogleCalendarEvent> {
    this.calls.push(`insert:${eventId}`);
    if (this.events.has(eventId)) throw new Error("synthetic 409: event id already exists");
    const event: GoogleCalendarEvent = { id: eventId, ...structuredClone(body) };
    this.events.set(eventId, event);
    return event;
  }
  async patch(_t: string, _c: string, eventId: string, body: GoogleCalendarEventBody): Promise<GoogleCalendarEvent> {
    this.calls.push(`patch:${eventId}`);
    const event: GoogleCalendarEvent = { id: eventId, ...structuredClone(body) };
    this.events.set(eventId, event);
    return event;
  }
  async get(_t: string, _c: string, eventId: string): Promise<GoogleCalendarEvent | null> {
    this.calls.push(`get:${eventId}`);
    return this.events.get(eventId) ?? null;
  }
  writes(): string[] { return this.calls.filter(c => c.startsWith("insert") || c.startsWith("patch")); }
}

function setup() {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const workspace = new WorkspaceConnectionService(TENANT, USER, sql, {
    credentials: vault, oauth: new FakeOAuth(), now: () => 1_700_000_000_000,
  });
  const calendar = new FakeCalendar();
  const service = new WorkspaceCalendarSyncService(TENANT, USER, sql, {
    workspace, calendar, now: () => 1_700_000_000_000,
  });
  return { sql, close, workspace, calendar, service };
}

async function connectCalendar(s: ReturnType<typeof setup>) {
  const { consent } = s.workspace.beginConnect(["calendar"]);
  await s.workspace.completeConnect(consent.consentId, consent.state, "synthetic-auth-code");
}

const candidate = (over: Partial<CalendarEventData["candidate"]> = {}): CalendarEventData["candidate"] => ({
  text: "12월 7일 09:00", span: { start: 0, end: 10 }, status: "resolved", basis: "absolute",
  date: "2026-12-07", endDate: null, time: "09:00", weekday: null, reason: null, flags: [],
  segmentIndex: null, ...over,
});
const event = (over: Partial<CalendarEventData> = {}): CalendarEventData => ({
  eventKey: "course-a#item-1#0", status: "confirmed", reason: null,
  courseKey: "course-a", itemId: "item-1", candidateIndex: 0, candidate: candidate(),
  date: "2026-12-07", time: "09:00", periodStart: null,
  digest: { tenantId: TENANT, artifactId: "digests/d1", revisionId: "r1" },
  source: { tenantId: TENANT, artifactId: "notices/n1", revisionId: "r1" },
  occurrence: null, supersedesRevision: null, ...over,
});

test("sync refuses while the user has not enabled it — no lease, no calendar call", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    await assert.rejects(() => s.service.sync([event()]),
      (e: unknown) => e instanceof CalendarSyncRefusal && e.code === "sync_not_enabled");
    assert.deepEqual(s.calendar.calls, []);
  } finally { s.close(); }
});

test("first sync without approval writes nothing and returns the exact proposed mapping", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    const out = await s.service.sync([event()]);
    assert.equal(out.status, "approval_required");
    if (out.status !== "approval_required") return;
    assert.equal(out.plan.requiresApproval, true);
    assert.equal(out.plan.entries.length, 1);
    const entry = out.plan.entries[0]!;
    assert.equal(entry.action, "create");
    assert.equal(entry.body?.extendedProperties.private.lmsBotEventKey, "course-a#item-1#0");
    assert.equal(entry.body?.start.dateTime, "2026-12-07T09:00:00+09:00");
    assert.deepEqual(s.calendar.writes(), []);
    assert.equal(s.service.readback().links.length, 0);
  } finally { s.close(); }
});

test("approved first sync creates the event once; a re-sync is a no-op (idempotency)", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    const first = await s.service.sync([event()], { approveFirstSync: true });
    assert.equal(first.status, "synced");
    if (first.status !== "synced") return;
    assert.deepEqual(first.applied.map(a => a.action), ["create"]);
    assert.equal(s.calendar.events.size, 1);
    const remoteId = remoteEventIdFor("course-a#item-1#0");
    assert.ok(s.calendar.events.has(remoteId));
    s.calendar.calls.length = 0;
    const second = await s.service.sync([event()]);
    assert.equal(second.status, "synced");
    if (second.status !== "synced") return;
    assert.deepEqual(second.applied, []);
    assert.deepEqual(second.plan.entries.map(e => e.action), ["unchanged"]);
    assert.deepEqual(s.calendar.writes(), []);
    assert.equal(s.calendar.events.size, 1);
  } finally { s.close(); }
});

test("changed content patches the same remote event instead of duplicating it", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    await s.service.sync([event()], { approveFirstSync: true });
    s.calendar.calls.length = 0;
    const moved = event({ time: "10:00", candidate: candidate({ time: "10:00", text: "12월 7일 10:00" }) });
    const out = await s.service.sync([moved]);
    assert.equal(out.status, "synced");
    if (out.status !== "synced") return;
    assert.deepEqual(out.applied.map(a => a.action), ["update"]);
    assert.equal(s.calendar.events.size, 1);
    const remote = s.calendar.events.get(remoteEventIdFor("course-a#item-1#0"))!;
    assert.equal(remote.start.dateTime, "2026-12-07T10:00:00+09:00");
    assert.deepEqual(s.calendar.calls.filter(c => c.startsWith("insert")), []);
  } finally { s.close(); }
});

test("a proposed (conflicting) event stays a proposal — never written", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    const conflict = event({ status: "proposed", reason: "conflicts with confirmed event course-a#item-9#0" });
    const out = await s.service.sync([conflict], { approveFirstSync: true });
    assert.equal(out.status, "synced");
    if (out.status !== "synced") return;
    assert.deepEqual(out.applied, []);
    assert.equal(out.plan.entries[0]!.action, "proposal");
    assert.match(out.plan.entries[0]!.reason ?? "", /conflicts/);
    assert.equal(s.calendar.events.size, 0);
  } finally { s.close(); }
});

test("cancellation updates the remote event's state to cancelled — never a deletion", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    await s.service.sync([event()], { approveFirstSync: true });
    const cancelled = event({ status: "cancelled", reason: "the candidate no longer appears in the applied source revision" });
    const out = await s.service.sync([cancelled]);
    assert.equal(out.status, "synced");
    if (out.status !== "synced") return;
    assert.deepEqual(out.applied.map(a => a.action), ["cancel"]);
    const remote = s.calendar.events.get(remoteEventIdFor("course-a#item-1#0"))!;
    assert.equal(remote.status, "cancelled");
    assert.equal(s.service.readback().links[0]!.state, "cancelled");
    // Re-syncing the same cancellation is a no-op.
    s.calendar.calls.length = 0;
    const again = await s.service.sync([cancelled]);
    assert.equal(again.status, "synced");
    if (again.status === "synced") assert.deepEqual(again.applied, []);
    assert.deepEqual(s.calendar.writes(), []);
  } finally { s.close(); }
});

test("a cancellation with no remote event writes nothing", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    const cancelled = event({ status: "cancelled", reason: "the candidate no longer appears" });
    const out = await s.service.sync([cancelled], { approveFirstSync: true });
    assert.equal(out.status, "synced");
    if (out.status !== "synced") return;
    assert.deepEqual(out.applied, []);
    assert.equal(out.plan.entries[0]!.action, "noop");
    assert.equal(s.calendar.events.size, 0);
  } finally { s.close(); }
});

test("an insert whose link write was lost is adopted by key on the next sync, not duplicated", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    // Simulate the crashed earlier attempt: the remote event exists
    // under the deterministic id and stable key, but no link is stored.
    const { mapCalendarEventBody } = await import("../packages/providers/src/workspace-calendar.js");
    const body = mapCalendarEventBody(event())!;
    await s.calendar.insert("synthetic-token", "primary", remoteEventIdFor("course-a#item-1#0"), body);
    s.calendar.calls.length = 0;
    const out = await s.service.sync([event()], { approveFirstSync: true });
    assert.equal(out.status, "synced");
    assert.equal(s.calendar.events.size, 1);
    assert.deepEqual(s.calendar.calls.filter(c => c.startsWith("insert")), []);
    assert.equal(s.service.readback().links.length, 1);
  } finally { s.close(); }
});

test("sync refuses when the connection never granted the calendar scope", async () => {
  const s = setup();
  try {
    // No connect at all: the lease must refuse before any calendar call.
    s.service.setEnabled(true);
    await assert.rejects(() => s.service.sync([event()], { approveFirstSync: true }));
    assert.deepEqual(s.calendar.calls, []);
  } finally { s.close(); }
});

test("verifyRemote reads back the linked event's remote state and hash", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    await s.service.sync([event()], { approveFirstSync: true });
    const back = await s.service.verifyRemote("course-a#item-1#0");
    assert.equal(back.present, true);
    assert.equal(back.status, "confirmed");
    assert.equal(back.remoteEventId, remoteEventIdFor("course-a#item-1#0"));
    assert.ok(back.contentHash);
    const absent = await s.service.verifyRemote("course-a#nope#0");
    assert.equal(absent.present, false);
  } finally { s.close(); }
});

test("an all-day candidate maps to date-only start/end with the next-day end", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    const allDay = event({ time: null, candidate: candidate({ time: null, text: "12월 7일" }) });
    const out = await s.service.sync([allDay], { approveFirstSync: true });
    assert.equal(out.status, "synced");
    const remote = s.calendar.events.get(remoteEventIdFor("course-a#item-1#0"))!;
    assert.equal(remote.start.date, "2026-12-07");
    assert.equal(remote.end.date, "2026-12-08");
  } finally { s.close(); }
});

// U66 — a student who deletes the exported event in Google and presses the button again gets it back.
// Google keeps a deleted event as status "cancelled" (or, once purged, answers 404); either one is not present.
test("an exported event the student deleted in Google reads back not present", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    await s.service.sync([event()], { approveFirstSync: true });
    const id = remoteEventIdFor("course-a#item-1#0");
    s.calendar.events.set(id, { ...s.calendar.events.get(id)!, status: "cancelled" });
    const cancelled = await s.service.verifyRemote("course-a#item-1#0");
    assert.equal(cancelled.present, false);
    assert.equal(cancelled.status, "cancelled");
    s.calendar.events.delete(id);
    assert.equal((await s.service.verifyRemote("course-a#item-1#0")).present, false);
  } finally { s.close(); }
});

test("re-exporting an event cancelled in Google writes it back as confirmed", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    await s.service.sync([event()], { approveFirstSync: true });
    const id = remoteEventIdFor("course-a#item-1#0");
    s.calendar.events.set(id, { ...s.calendar.events.get(id)!, status: "cancelled" });
    s.calendar.calls.length = 0;
    const out = await s.service.sync([event()]);
    assert.equal(out.status, "synced");
    if (out.status !== "synced") return;
    assert.equal(out.plan.entries[0]!.action, "update");
    assert.deepEqual(s.calendar.writes(), [`patch:${id}`]);
    assert.equal(s.calendar.events.get(id)!.status, "confirmed");
    assert.equal((await s.service.verifyRemote("course-a#item-1#0")).present, true);
  } finally { s.close(); }
});

test("re-exporting an event purged from Google inserts it again under the same id", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    await s.service.sync([event()], { approveFirstSync: true });
    const id = remoteEventIdFor("course-a#item-1#0");
    s.calendar.events.delete(id);
    s.calendar.calls.length = 0;
    const out = await s.service.sync([event()]);
    assert.equal(out.status === "synced" && out.plan.entries[0]!.action, "update");
    assert.deepEqual(s.calendar.writes(), [`insert:${id}`]);
    assert.equal((await s.service.verifyRemote("course-a#item-1#0")).present, true);
  } finally { s.close(); }
});

test("an exported event that is really there keeps the idempotent path — read, no write", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    await s.service.sync([event()], { approveFirstSync: true });
    s.calendar.calls.length = 0;
    const out = await s.service.sync([event()]);
    assert.equal(out.status === "synced" && out.plan.entries[0]!.action, "unchanged");
    assert.deepEqual(s.calendar.writes(), []);
    // preview stays offline: it never reads Google
    s.calendar.calls.length = 0;
    await s.service.preview([event()]);
    assert.deepEqual(s.calendar.calls, []);
  } finally { s.close(); }
});

// U86: the exported event names the course and the item, not the raw course key and the date phrase.
const NO_DISPLAY_BODY = `{"summary":"course-a: 12월 7일 09:00","description":"LMS-BOT calendar event course-a#item-1#0\\nsource: notices/n1@r1","status":"confirmed","start":{"dateTime":"2026-12-07T09:00:00+09:00","timeZone":"Asia/Seoul"},"end":{"dateTime":"2026-12-07T10:00:00+09:00","timeZone":"Asia/Seoul"},"extendedProperties":{"private":{"lmsBotEventKey":"course-a#item-1#0","lmsBotContentHash":""}}}`;

test("U86: the title is the course's display name and the item's title, with the date phrase and source traced in the description", () => {
  const body = mapCalendarEventBody({ ...event(), display: { courseName: "자료구조", itemTitle: "과제 3 제출" } })!;
  assert.equal(body.summary, "자료구조: 과제 3 제출");
  assert.equal(body.description, "LMS-BOT calendar event course-a#item-1#0\nsource: notices/n1@r1\ndate phrase: 12월 7일 09:00");
});

test("U86: without a course name the course key stands in and the description says so; without an item title the date phrase does", () => {
  const keyed = mapCalendarEventBody({ ...event(), display: { courseName: null, itemTitle: "과제 3 제출" } })!;
  assert.equal(keyed.summary, "course-a: 과제 3 제출");
  assert.match(keyed.description, /\ncourse name unavailable: shown as its course key$/);
  assert.match(keyed.description, /\ndate phrase: 12월 7일 09:00\n/);
  assert.equal(mapCalendarEventBody({ ...event(), display: { courseName: "자료구조", itemTitle: null } })!.summary, "자료구조: 12월 7일 09:00");
});

test("U86: an event with no display maps byte-identically to before", () => {
  assert.equal(JSON.stringify(mapCalendarEventBody(event())), NO_DISPLAY_BODY);
});

test("U86: an event exported under the old title updates in place on the next sync — same remote id, no duplicate", async () => {
  const s = setup();
  try {
    await connectCalendar(s);
    s.service.setEnabled(true);
    const first = await s.service.sync([event()], { approveFirstSync: true });
    assert.equal(first.status, "synced");
    const remoteId = remoteEventIdFor("course-a#item-1#0");
    const oldHash = s.service.readback().links[0]!.contentHash;
    const second = await s.service.sync([{ ...event(), display: { courseName: "자료구조", itemTitle: "과제 3 제출" } }]);
    assert.equal(second.status, "synced");
    if (second.status !== "synced") return;
    assert.deepEqual(second.applied.map(a => a.action), ["update"]);
    assert.equal(s.calendar.events.size, 1, "one remote event, not a second one");
    assert.equal(s.calendar.events.get(remoteId)?.summary, "자료구조: 과제 3 제출");
    assert.deepEqual(s.calendar.writes(), [`insert:${remoteId}`, `patch:${remoteId}`]);
    const [link] = s.service.readback().links;
    assert.equal(link!.remoteEventId, remoteId);
    assert.notEqual(link!.contentHash, oldHash);
  } finally { s.close(); }
});
