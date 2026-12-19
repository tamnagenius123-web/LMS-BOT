import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { GoogleCalendarEventBody } from "../packages/contracts/src/workspace-calendar.js";
import { GoogleApiError, type GoogleFetch } from "../packages/providers/src/google-http.js";
import { GmailHttp, GoogleCalendarHttp, GoogleDriveHttp } from "../packages/providers/src/google-workspace-http.js";
import { remoteEventIdFor } from "../packages/providers/src/workspace-calendar.js";

type Call = { method: string; url: URL; headers: Headers; body: string | Uint8Array | undefined };
// A fake Google: records every call and answers from a handler.
function fake(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch: GoogleFetch = async (url, init) => {
    const call = { method: init.method ?? "GET", url: new URL(url), headers: new Headers(init.headers),
      body: init.body as string | Uint8Array | undefined };
    calls.push(call);
    return handler(call);
  };
  return { fetch, calls };
}
const token = "synthetic-access-token";
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");

test("Drive uploads the exact bytes with their metadata in one multipart request and reads them back", async () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 13, 10]);
  const stored = { id: "file-1", name: "lecture.m4a", mimeType: "audio/mp4", parents: ["folder-1"], size: "6",
    sha256Checksum: "abc", appProperties: { lmsBotRecordingKey: "k'1", lmsBotSha256: "abc" } };
  const google = fake(call => {
    if (call.url.pathname === "/upload/drive/v3/files") return Response.json(stored);
    if (call.url.searchParams.get("alt") === "media") return new Response(bytes);
    if (call.url.pathname === "/drive/v3/files") return Response.json({ files: [stored] });
    if (call.url.pathname.endsWith("/missing")) return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
    return Response.json(stored);
  });
  const drive = new GoogleDriveHttp(google.fetch);
  const metadata = { name: "lecture.m4a", mimeType: "audio/mp4", parents: ["folder-1"] as [string],
    appProperties: { lmsBotRecordingKey: "k'1", lmsBotSha256: "abc" } };
  const created = await drive.create(token, metadata, bytes);
  assert.deepEqual(created, { ...stored, size: 6 });
  const upload = google.calls[0]!;
  assert.equal(upload.method, "POST");
  assert.equal(upload.url.searchParams.get("uploadType"), "multipart");
  assert.equal(upload.headers.get("authorization"), "Bearer " + token);
  const boundary = /boundary=(.+)$/.exec(upload.headers.get("content-type")!)![1]!;
  const body = Buffer.from(upload.body as Uint8Array);
  const text = body.toString("latin1");
  assert.ok(text.includes(JSON.stringify(metadata)));
  const start = text.indexOf("Content-Type: audio/mp4\r\n\r\n") + "Content-Type: audio/mp4\r\n\r\n".length;
  assert.deepEqual(new Uint8Array(body.subarray(start, start + bytes.length)), bytes);
  assert.ok(text.endsWith(`\r\n--${boundary}--`));
  assert.ok(await drive.findByRecordingKey(token, "folder-1", "k'1"));
  assert.match(google.calls[1]!.url.searchParams.get("q")!, /'folder-1' in parents and appProperties has \{ key='lmsBotRecordingKey' and value='k\\'1' \} and trashed = false/);
  assert.deepEqual(await drive.download(token, "file-1"), bytes);
  assert.equal(await drive.get(token, "missing"), null);
  await assert.rejects(new GoogleDriveHttp(fake(() => Response.json({ error: { status: "PERMISSION_DENIED" } }, { status: 403 })).fetch)
    .get(token, "x"), (e: unknown) => e instanceof GoogleApiError && e.status === 403 && e.code === "PERMISSION_DENIED");
});

test("U131: Drive get asks for the trashed flag and reads a folder, which Drive answers without a size", async () => {
  const google = fake(call => call.url.pathname.endsWith("/folder-1")
    ? Response.json({ id: "folder-1", name: "LMS-BOT", mimeType: "application/vnd.google-apps.folder", parents: ["root"], trashed: true })
    : Response.json({ id: "folder-2", name: "shared", mimeType: "application/vnd.google-apps.folder", trashed: false }));
  const drive = new GoogleDriveHttp(google.fetch);
  assert.deepEqual(await drive.get(token, "folder-1"), { id: "folder-1", name: "LMS-BOT", mimeType: "application/vnd.google-apps.folder",
    parents: ["root"], size: 0, sha256Checksum: null, appProperties: {}, trashed: true });
  assert.deepEqual((await drive.get(token, "folder-2"))?.parents, [], "a folder whose parent is not visible still reads");
  assert.match(google.calls[0]!.url.searchParams.get("fields")!, /(^|,)trashed(,|$)/);
  await assert.rejects(new GoogleDriveHttp(fake(() => Response.json({ id: "f", name: "a", mimeType: "audio/mp4", parents: ["p"] })).fetch)
    .get(token, "f"), (e: unknown) => e instanceof GoogleApiError && e.code === "malformed_drive_file", "a file still needs its size");
});

test("Gmail reads exactly the selected thread with sender, subject, plain body and send time", async () => {
  const google = fake(() => Response.json({ id: "t-1", messages: [{ id: "m-1", threadId: "t-1", internalDate: "1765584000000",
    payload: { mimeType: "multipart/alternative", headers: [{ name: "From", value: "\"Prof. Kim\" <kim@example.edu>" },
      { name: "Subject", value: "중간고사 안내" }],
      parts: [{ mimeType: "text/html", body: { data: b64("<p>x</p>") } }, { mimeType: "text/plain", body: { data: b64("다음 주 화요일 시험") } }] } }] }));
  const gmail = new GmailHttp(google.fetch);
  assert.deepEqual(await gmail.readThread(token, "t-1"), [{ messageId: "m-1", threadId: "t-1", senderAddress: "kim@example.edu",
    senderName: "Prof. Kim", subject: "중간고사 안내", body: "다음 주 화요일 시험", sentAt: "2025-12-13T00:00:00.000Z" }]);
  assert.equal(google.calls[0]!.url.pathname, "/gmail/v1/users/me/threads/t-1");
  assert.equal(google.calls[0]!.url.searchParams.get("format"), "full");
  await assert.rejects(gmail.readCourseMessages(token, "course", ["kim@example.edu) OR (anyone"]),
    (e: unknown) => e instanceof GoogleApiError && e.code === "invalid_sender_addresses");
  assert.equal(google.calls.length, 1);
});

// A fake Gmail draft store that keeps the raw RFC 2822 text it was given
// and answers reads the way Gmail's format=full does.
function draftStore() {
  const drafts = new Map<string, { raw: string; threadId: string | null }>();
  let next = 0;
  const payload = (raw: string) => {
    const text = Buffer.from(raw, "base64url").toString("utf8");
    const [head, body] = text.split("\r\n\r\n");
    const headers = head!.split("\r\n").map(line => ({ name: line.slice(0, line.indexOf(":")), value: line.slice(line.indexOf(":") + 2) }))
      .map(h => h.name === "Subject" ? { ...h, value: Buffer.from(/=\?UTF-8\?B\?(.*)\?=/.exec(h.value)![1]!, "base64").toString("utf8") } : h);
    return { mimeType: "text/plain", headers, body: { data: Buffer.from(body!, "base64").toString("base64url") } };
  };
  return fake(call => {
    const path = call.url.pathname, draftId = path.split("/drafts/")[1];
    if (call.method === "POST" && path.endsWith("/drafts")) {
      const { message } = JSON.parse(String(call.body));
      const id = "d-" + ++next; drafts.set(id, { raw: message.raw, threadId: message.threadId ?? null });
      return Response.json({ id, message: { id: "m-" + next, threadId: message.threadId ?? "t-new" } });
    }
    const stored = draftId ? drafts.get(draftId) : undefined;
    if (!stored) return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
    if (call.method === "PUT") { const { message } = JSON.parse(String(call.body)); drafts.set(draftId!, { raw: message.raw, threadId: message.threadId ?? null }); return Response.json({ id: draftId }); }
    if (call.method === "DELETE") { drafts.delete(draftId!); return new Response(null, { status: 204 }); }
    return Response.json({ id: draftId, message: { threadId: stored.threadId, payload: payload(stored.raw) } });
  });
}

test("Gmail drafts round-trip exactly and refuse header injection; there is no send path", async () => {
  const google = draftStore(), gmail = new GmailHttp(google.fetch);
  const message = { to: ["kim@example.edu", "ta@example.edu"], subject: "과제 제출 관련 문의", body: "교수님 안녕하세요.\n질문이 있습니다.", threadId: "t-1" };
  const created = await gmail.createDraft(token, message);
  assert.equal(created.draftId, "d-1");
  assert.deepEqual(await gmail.getDraft(token, "d-1"), { ...message, draftId: "d-1" });
  const edited = { ...message, body: "수정한 본문" };
  await gmail.updateDraft(token, "d-1", edited);
  assert.deepEqual(await gmail.getDraft(token, "d-1"), { ...edited, draftId: "d-1" });
  await gmail.deleteDraft(token, "d-1");
  assert.equal(await gmail.getDraft(token, "d-1"), null);
  for (const bad of [{ ...message, subject: "hi\r\nBcc: x@evil.test" }, { ...message, to: ["a@b.test\r\nBcc: x@evil.test"] }, { ...message, to: [] }])
    await assert.rejects(gmail.createDraft(token, bad), (e: unknown) => e instanceof GoogleApiError && e.code === "invalid_draft_headers");
  // No method, URL or source line can send mail.
  const methods = Object.getOwnPropertyNames(GmailHttp.prototype);
  assert.deepEqual(methods.filter(m => /send/i.test(m)), []);
  assert.ok(google.calls.length > 0);
  assert.deepEqual(google.calls.filter(c => /send/i.test(c.url.pathname)), []);
  const source = readFileSync("packages/providers/src/google-workspace-http.ts", "utf8");
  assert.doesNotMatch(source, /messages\/send|drafts\/send|gmail\.send|\/send\b/);
});

test("Calendar insert is idempotent on the service's event id and never adopts a different event", async () => {
  const events = new Map<string, Record<string, unknown>>();
  const google = fake(call => {
    const [, eventId] = call.url.pathname.split("/events/");
    if (call.method === "POST") {
      const body = JSON.parse(String(call.body));
      if (events.has(body.id)) return Response.json({ error: { status: "duplicate" } }, { status: 409 });
      events.set(body.id, body); return Response.json(body);
    }
    if (!eventId) return Response.json({ items: [...events.values()].filter(e =>
      `lmsBotEventKey=${(e.extendedProperties as { private: { lmsBotEventKey: string } }).private.lmsBotEventKey}` === call.url.searchParams.get("privateExtendedProperty")) });
    const found = events.get(decodeURIComponent(eventId));
    return found ? Response.json(found) : Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
  });
  const calendar = new GoogleCalendarHttp(google.fetch);
  const body: GoogleCalendarEventBody = { summary: "중간고사", description: "출처: 공지", status: "confirmed",
    start: { dateTime: "2026-12-15T10:00:00+09:00" }, end: { dateTime: "2026-12-15T11:00:00+09:00" },
    extendedProperties: { private: { lmsBotEventKey: "exam-1", lmsBotContentHash: "h1" } } };
  const eventId = remoteEventIdFor("exam-1");
  assert.match(eventId, /^[a-v0-9]{5,1024}$/); // Google's client-supplied event id alphabet
  const first = await calendar.insert(token, "primary", eventId, body);
  const retried = await calendar.insert(token, "primary", eventId, body);
  assert.deepEqual(retried, first);
  assert.equal(events.size, 1);
  assert.equal(google.calls[0]!.url.pathname, "/calendar/v3/calendars/primary/events");
  assert.deepEqual((await calendar.findByKey(token, "primary", "exam-1"))?.id, eventId);
  assert.equal(google.calls.find(c => c.url.searchParams.has("privateExtendedProperty"))!.url.searchParams.get("showDeleted"), "true");
  const other = { ...body, extendedProperties: { private: { lmsBotEventKey: "exam-2", lmsBotContentHash: "h2" } } };
  await assert.rejects(calendar.insert(token, "primary", eventId, other), (e: unknown) => e instanceof GoogleApiError && e.status === 409);
  assert.equal(await calendar.get(token, "primary", "absent"), null);
});

// U85: Gmail's SENT label is the account's own record that the student sent a message. A thread read carries it as
// fromSelf, so a draft can be addressed to the professor; with no label data the sender stays unknown (no field).
test("a thread read marks the student's own mails from Gmail's SENT label, and leaves it unknown without labels", async () => {
  const message = (id: string, from: string, labelIds?: string[]) => ({ id, threadId: "t-1", internalDate: "1765584000000",
    ...(labelIds ? { labelIds } : {}), payload: { mimeType: "text/plain", headers: [{ name: "From", value: from },
      { name: "Subject", value: "Re: 과제" }], body: { data: b64("본문") } } });
  const google = fake(() => Response.json({ id: "t-1", messages: [message("m-1", "kim@example.edu", ["INBOX", "IMPORTANT"]),
    message("m-2", "student@example.com", ["SENT"]), message("m-3", "kim@example.edu")] }));
  const read = await new GmailHttp(google.fetch).readThread(token, "t-1");
  assert.deepEqual(read.map(m => [m.messageId, m.fromSelf]), [["m-1", false], ["m-2", true], ["m-3", undefined]]);
  assert.equal("fromSelf" in read[2]!, false);
});
