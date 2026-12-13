import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { hashValue } from "../packages/core/src/collection.js";
import { remoteEventIdFor } from "../packages/providers/src/workspace-calendar.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { origin, setup, tokenA, tokenB } from "./workspace-gateway-fixture.js";

const A = "app:" + "a".repeat(32);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });

// A fake Drive (list, multipart upload with Drive's own checksum of the media part, get) and Calendar (list, insert, get).
// Folders the fake Drive holds (U131: the destination is read before any upload); a missing id answers 404.
function googleApi(calls: string[], folders = new Set(["folder-1"])) {
  const files = new Map<string, Record<string, unknown>>(), events = new Map<string, Record<string, unknown>>();
  return (url: URL, init: RequestInit) => {
    calls.push(`${init.method ?? "GET"} ${url.pathname}`);
    const folderId = url.pathname.split("/drive/v3/files/")[1];
    if (folderId && folders.has(folderId))
      return Response.json({ id: folderId, name: "LMS-BOT", mimeType: "application/vnd.google-apps.folder", parents: ["root"], trashed: false });
    if (url.pathname === "/drive/v3/files") return Response.json({ files: [] });
    if (url.pathname === "/upload/drive/v3/files") {
      const boundary = /boundary=(.+)$/.exec(new Headers(init.headers).get("content-type")!)![1]!;
      const raw = Buffer.from(init.body as Uint8Array), text = raw.toString("latin1");
      const metadata = JSON.parse(text.slice(text.indexOf("{"), text.indexOf(`\r\n--${boundary}`)));
      const start = text.indexOf("\r\n\r\n", text.indexOf(`--${boundary}`, text.indexOf("{"))) + 4;
      const media = raw.subarray(start, text.lastIndexOf(`\r\n--${boundary}--`));
      const file = { ...metadata, id: "drive-file-1", size: String(media.length), sha256Checksum: sha(media) };
      files.set(file.id, file);
      return Response.json(file);
    }
    const eventId = url.pathname.split("/events/")[1];
    if (url.pathname.endsWith("/events") && init.method === "POST") {
      const body = JSON.parse(String(init.body));
      if (events.has(body.id)) return Response.json({ error: { status: "duplicate" } }, { status: 409 });
      events.set(body.id, body); return Response.json(body);
    }
    if (url.pathname.endsWith("/events")) return Response.json({ items: [] });
    if (eventId && events.has(eventId)) return Response.json(events.get(eventId));
    return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
  };
}

const event = (tenantId = A, eventKey = "course-a#item-1#0"): CalendarEventData => ({
  eventKey, status: "confirmed", reason: null, courseKey: "course-a", itemId: "item-1", candidateIndex: 0,
  candidate: { text: "12월 17일 10:00", span: { start: 0, end: 12 }, status: "resolved", basis: "absolute", date: "2026-12-17",
    endDate: null, time: "10:00", weekday: null, reason: null, flags: [], segmentIndex: null },
  date: "2026-12-17", time: "10:00", periodStart: null,
  digest: { tenantId, artifactId: "digests/d1", revisionId: "r1" }, source: { tenantId, artifactId: "notices/n1", revisionId: "r1" },
  occurrence: null, supersedesRevision: null,
});

test("Drive upload sends only the owner's own stored recording and records Drive's file id once its checksum matches", async () => {
  const calls: string[] = [], objects = new MemoryObjectStore();
  const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4, 5]), revisionId = sha(bytes);
  await objects.put(`student-recording-audio/${await hashValue(["student-recording-owner", A, A])}/${revisionId}`, bytes);
  const s = await setup({ api: googleApi(calls), objects });
  try {
    await s.connected(); await s.connected(tokenB);
    const foreign = await s.call("/api/student/workspace/proof/drive-upload", tokenB, post({ revisionId, folderId: "folder-1" }));
    assert.deepEqual([foreign.status, await foreign.json()], [409, { status: "refused", code: "recording_missing" }]);
    const done = await s.call("/api/student/workspace/proof/drive-upload", tokenA, post({ revisionId, folderId: "folder-1" }));
    assert.equal(done.status, 200);
    assert.deepEqual(await done.json(), { status: "ok", driveFileId: "drive-file-1", folderId: "folder-1", sha256: revisionId });
    const drive = (await (await s.call("/api/student/workspace-proof")).json()).operations[0];
    assert.deepEqual([drive.operation, drive.status, drive.remoteId], ["driveUpload", "verified", "drive-file-1"]);
    assert.equal(calls.filter(c => c.startsWith("POST /upload")).length, 1);
    assert.equal((await s.call("/api/student/workspace/proof/drive-upload", tokenA, post({ revisionId: "x", folderId: "folder-1" }))).status, 400);
    assert.equal((await s.statuses(tokenB)).driveUpload, "missing/no_receipt");
  } finally { s.close(); }
});

test("U131: an upload into a deleted Drive folder is refused as folder_not_found (409) before any upload, not a bare 404", async () => {
  const calls: string[] = [], objects = new MemoryObjectStore();
  const bytes = new Uint8Array([82, 73, 70, 70, 9, 9]), revisionId = sha(bytes);
  await objects.put(`student-recording-audio/${await hashValue(["student-recording-owner", A, A])}/${revisionId}`, bytes);
  const s = await setup({ api: googleApi(calls, new Set()), objects });
  try {
    await s.connected();
    const gone = await s.call("/api/student/workspace/proof/drive-upload", tokenA, post({ revisionId, folderId: "folder-1" }));
    assert.deepEqual([gone.status, await gone.json()], [409, { status: "refused", code: "folder_not_found" }]);
    assert.ok(calls.includes("GET /drive/v3/files/folder-1"));
    assert.equal(calls.filter(c => c.startsWith("POST /upload")).length, 0);
  } finally { s.close(); }
});

test("Calendar event is read from the owner's collected calendar, written once, and verified by readback", async () => {
  const calls: string[] = [];
  const pages: { events: CalendarEventData[]; cursor: string | null }[] = [
    { events: [event(A, "course-a#item-0#0")], cursor: "p2" }, { events: [event()], cursor: null }];
  const s = await setup({ api: googleApi(calls), calendar: () => ({ page: async (_owner, cursor) => pages[cursor === "p2" ? 1 : 0]! }) });
  try {
    await s.connected();
    const first = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }));
    assert.equal(first.status, 200);
    const body = await first.json();
    assert.equal(body.remoteEventId, remoteEventIdFor("course-a#item-1#0"));
    assert.equal(body.present, true);
    const again = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }));
    assert.equal(again.status, 200);
    assert.equal(calls.filter(c => c.startsWith("POST /calendar")).length, 1);
    const status = (await (await s.call("/api/student/workspace-proof")).json()).operations[3];
    assert.deepEqual([status.status, status.remoteId], ["verified", remoteEventIdFor("course-a#item-1#0")]);
    const unknown = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "nope" }));
    assert.equal(unknown.status, 404);
  } finally { s.close(); }
});

test("a foreign event is refused before any Calendar write, and a missing calendar source is unavailable", async () => {
  const calls: string[] = [];
  const s = await setup({ api: googleApi(calls), calendar: () => ({ page: async () => ({ events: [event("app:" + "e".repeat(32))], cursor: null }) }) });
  try {
    await s.connected();
    const refused = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }));
    assert.deepEqual([refused.status, await refused.json()], [409, { status: "refused", code: "cross_tenant" }]);
    assert.equal(calls.some(c => c.includes("/calendar/")), false);
    assert.equal((await s.statuses()).calendarCreate, "missing/no_receipt");
  } finally { s.close(); }
  const none = await setup({ calendar: () => undefined });
  try {
    await none.connected();
    const r = await none.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "k" }));
    assert.deepEqual([r.status, await r.json()], [503, { status: "unavailable", reason: "calendar_unavailable" }]);
  } finally { none.close(); }
});

test("U86: the written event is titled with the course's display name and the item's title the calendar source resolves", async () => {
  const calls: string[] = [], written: Record<string, unknown>[] = [], api = googleApi(calls);
  const capture = (url: URL, init: RequestInit) => {
    if (url.pathname.endsWith("/events") && init.method === "POST") written.push(JSON.parse(String(init.body)));
    return api(url, init);
  };
  const s = await setup({ api: capture, calendar: () => ({ page: async () => ({ events: [event()], cursor: null }),
    describe: async () => ({ courseName: "자료구조", itemTitle: "과제 3 제출" }) }) });
  try {
    await s.connected();
    const done = await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }));
    assert.equal(done.status, 200);
    assert.equal(written.length, 1);
    assert.equal(written[0]!.summary, "자료구조: 과제 3 제출");
    assert.match(String(written[0]!.description), /source: notices\/n1@r1\ndate phrase: 12월 17일 10:00$/);
  } finally { s.close(); }
});
