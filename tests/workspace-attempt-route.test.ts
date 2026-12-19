import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { origin, setup, tokenA, tokenB } from "./workspace-gateway-fixture.js";

// U80 — POST /api/student/workspace/attempt reads, without any Google call, whether one attempt's own idempotency key
// is bound on the server: a draft's request key, a recording+folder upload, a calendar event key. Synthetic only.
const A = "app:" + "a".repeat(32);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");
const KEY = "00000000-0000-4000-8000-000000000001";
const ATTEMPT = "/api/student/workspace/attempt";

const FOLDERS = new Set(["folder-1", "folder-2"]);
function googleApi(calls: string[]) {
  const events = new Map<string, Record<string, unknown>>();
  return (url: URL, init: RequestInit) => {
    calls.push(`${init.method ?? "GET"} ${url.pathname}`);
    if (url.pathname === "/gmail/v1/users/me/threads/t1") return Response.json({ id: "t1", messages: [{ id: "m1", threadId: "t1",
      internalDate: "1765584000000", payload: { mimeType: "text/plain", headers: [{ name: "From", value: "Prof. Kim <kim@example.edu>" },
        { name: "Subject", value: "안내" }], body: { data: b64("본문") } } }] });
    if (url.pathname === "/gmail/v1/users/me/drafts" && init.method === "POST") return Response.json({ id: "r-draft-1", message: { id: "m9", threadId: "t1" } });
    // U131: the destination folder is read before any upload.
    const folder = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    if (folder && FOLDERS.has(folder)) return Response.json({ id: folder, name: "LMS-BOT", mimeType: "application/vnd.google-apps.folder", parents: ["root"] });
    if (url.pathname === "/drive/v3/files") return Response.json({ files: [] });
    if (url.pathname === "/upload/drive/v3/files") {
      const boundary = /boundary=(.+)$/.exec(new Headers(init.headers).get("content-type")!)![1]!;
      const raw = Buffer.from(init.body as Uint8Array), text = raw.toString("latin1");
      const metadata = JSON.parse(text.slice(text.indexOf("{"), text.indexOf(`\r\n--${boundary}`)));
      const start = text.indexOf("\r\n\r\n", text.indexOf(`--${boundary}`, text.indexOf("{"))) + 4;
      const media = raw.subarray(start, text.lastIndexOf(`\r\n--${boundary}--`));
      return Response.json({ ...metadata, id: "drive-file-1", size: String(media.length), sha256Checksum: sha(media) });
    }
    const eventId = url.pathname.split("/events/")[1];
    if (url.pathname.endsWith("/events") && init.method === "POST") { const body = JSON.parse(String(init.body)); events.set(body.id, body); return Response.json(body); }
    if (url.pathname.endsWith("/events")) return Response.json({ items: [] });
    if (eventId && events.has(eventId)) return Response.json(events.get(eventId));
    return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
  };
}
const event = (eventKey: string): CalendarEventData => ({
  eventKey, status: "confirmed", reason: null, courseKey: "course-a", itemId: "item-1", candidateIndex: 0,
  candidate: { text: "12월 17일 10:00", span: { start: 0, end: 12 }, status: "resolved", basis: "absolute", date: "2026-12-17",
    endDate: null, time: "10:00", weekday: null, reason: null, flags: [], segmentIndex: null },
  date: "2026-12-17", time: "10:00", periodStart: null,
  digest: { tenantId: A, artifactId: "digests/d1", revisionId: "r1" }, source: { tenantId: A, artifactId: "notices/n1", revisionId: "r1" },
  occurrence: null, supersedesRevision: null,
});

test("U80: the attempt read finds exactly this attempt's draft, upload and event, for their owner only, with no Google call", async () => {
  const calls: string[] = [], objects = new MemoryObjectStore();
  const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3]), revisionId = sha(bytes);
  await objects.put(`student-recording-audio/${await hashValue(["student-recording-owner", A, A])}/${revisionId}`, bytes);
  const s = await setup({ api: googleApi(calls), objects, calendar: () => ({ page: async () => ({ events: [event("course-a#item-1#0")], cursor: null }) }) });
  try {
    await s.connected(); await s.connected(tokenB);
    const read = await (await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }))).json();
    const cite = { messageId: read.messages[0].messageId, sourceHash: read.messages[0].sourceHash };
    assert.equal((await s.call("/api/student/workspace/proof/professor-draft", tokenA, post({ to: ["kim@example.edu"], subject: "s",
      body: "b", threadId: "t1", citedSources: [cite], requestKey: KEY }))).status, 200);
    assert.equal((await s.call("/api/student/workspace/proof/drive-upload", tokenA, post({ revisionId, folderId: "folder-1" }))).status, 200);
    const made = await (await s.call("/api/student/workspace/proof/calendar-event", tokenA, post({ eventKey: "course-a#item-1#0" }))).json();
    const before = calls.length;
    const ask = async (body: unknown, token = tokenA) => { const r = await s.call(ATTEMPT, token, post(body)); return [r.status, await r.json()]; };
    assert.deepEqual(await ask({ operation: "professorDraft", requestKey: KEY }), [200, { status: "ok", remoteId: "r-draft-1" }]);
    assert.deepEqual(await ask({ operation: "professorDraft", requestKey: "00000000-0000-4000-8000-000000000002" }), [200, { status: "ok", remoteId: null }]);
    assert.deepEqual(await ask({ operation: "driveUpload", revisionId, folderId: "folder-1" }), [200, { status: "ok", remoteId: "drive-file-1" }]);
    assert.deepEqual(await ask({ operation: "driveUpload", revisionId, folderId: "folder-2" }), [200, { status: "ok", remoteId: null }]);
    assert.deepEqual(await ask({ operation: "calendarCreate", eventKey: "course-a#item-1#0" }), [200, { status: "ok", remoteId: made.remoteEventId }]);
    assert.deepEqual(await ask({ operation: "calendarCreate", eventKey: "course-a#item-9#0" }), [200, { status: "ok", remoteId: null }]);
    // Another owner asking with A's identities finds nothing.
    assert.deepEqual(await ask({ operation: "professorDraft", requestKey: KEY }, tokenB), [200, { status: "ok", remoteId: null }]);
    assert.deepEqual(await ask({ operation: "driveUpload", revisionId, folderId: "folder-1" }, tokenB), [200, { status: "ok", remoteId: null }]);
    assert.equal(calls.length, before, "the attempt read makes no Google call");
  } finally { s.close(); }
});

test("U80: the attempt read refuses a malformed identity, a foreign origin, a GET and no session", async () => {
  const s = await setup({ api: googleApi([]) });
  try {
    await s.connected();
    for (const bad of [{}, { operation: "gmailRead", threadId: "t1" }, { operation: "professorDraft", requestKey: "short" },
      { operation: "professorDraft", requestKey: KEY, extra: 1 }, { operation: "driveUpload", revisionId: "x", folderId: "f" },
      { operation: "calendarCreate", eventKey: "" }])
      assert.equal((await s.call(ATTEMPT, tokenA, post(bad))).status, 400, JSON.stringify(bad));
    assert.equal((await s.call(ATTEMPT, tokenA, { ...post({ operation: "calendarCreate", eventKey: "e" }), headers: { origin: "https://evil.test", "content-type": "application/json" } })).status, 403);
    assert.equal((await s.call(ATTEMPT, tokenA, { method: "GET" })).status, 405);
    assert.equal((await s.call(ATTEMPT, "", { ...post({ operation: "calendarCreate", eventKey: "e" }), headers: { origin, "content-type": "application/json", cookie: "" } })).status, 401);
  } finally { s.close(); }
});
