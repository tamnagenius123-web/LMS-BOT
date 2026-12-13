// HTTP implementations of the Workspace provider ports (GW06): Drive
// (drive.file upload and readback), Gmail (a user-selected thread read,
// and draft create/read/update/delete), and Calendar (insert on a chosen
// calendar with the service's deterministic event id). The access token
// is the GW01 lease, passed per call. There is deliberately no Gmail send
// path: no method, URL or scope here can send a message.
import type { GmailMessage, GmailReadPort } from "../../contracts/src/gmail-context.js";
import type { GmailDraftMessage, GmailDraftPort, GmailRemoteDraft } from "../../contracts/src/gmail-drafts.js";
import type { GoogleCalendarEvent, GoogleCalendarEventBody, GoogleCalendarPort } from "../../contracts/src/workspace-calendar.js";
import type { DriveFileMetadata, GoogleDriveFile, GoogleDrivePort } from "../../contracts/src/workspace-drive.js";
import type { DriveFolderChoice, DriveFolderPort, GmailThreadListPort, GmailThreadSummary } from "../../contracts/src/workspace-pickers.js";
import { bearer, GoogleApiError, googleCall, googleResponse, isObject, orNull, type GoogleFetch } from "./google-http.js";

const malformed = (what: string) => new GoogleApiError(502, `malformed_${what}`);
const str = (value: unknown) => typeof value === "string" ? value : null;
const id = (value: string) => encodeURIComponent(value);
const json = (accessToken: string, method: string, body?: unknown): RequestInit => ({
  method, headers: { ...bearer(accessToken), ...(body === undefined ? {} : { "content-type": "application/json" }) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

// ---------- Drive ----------
const DRIVE = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_FIELDS = "id,name,mimeType,parents,size,sha256Checksum,appProperties,trashed";
const FOLDER = "application/vnd.google-apps.folder";
// Drive query literals escape backslash and single quote.
const driveLiteral = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

// Drive answers a folder without a size, and with no parents when the parent is not visible to drive.file (U131).
function driveFile(raw: unknown): GoogleDriveFile {
  const folder = isObject(raw) && raw.mimeType === FOLDER;
  if (!isObject(raw) || !str(raw.id) || typeof raw.name !== "string" || typeof raw.mimeType !== "string"
    || !(Array.isArray(raw.parents) || folder && raw.parents === undefined)
    || !(Number.isFinite(Number(raw.size)) || folder && raw.size === undefined)) throw malformed("drive_file");
  return { id: raw.id as string, name: raw.name, mimeType: raw.mimeType,
    parents: Array.isArray(raw.parents) ? raw.parents.filter((p): p is string => typeof p === "string") : [],
    size: raw.size === undefined ? 0 : Number(raw.size),
    sha256Checksum: str(raw.sha256Checksum), appProperties: isObject(raw.appProperties) ? raw.appProperties : {},
    ...typeof raw.trashed === "boolean" ? { trashed: raw.trashed } : {} };
}

const folderChoice = (raw: unknown): DriveFolderChoice => {
  if (!isObject(raw) || !str(raw.id) || typeof raw.name !== "string") throw malformed("drive_folder");
  return { folderId: raw.id as string, name: raw.name };
};

export class GoogleDriveHttp implements GoogleDrivePort, DriveFolderPort {
  constructor(private readonly fetch: GoogleFetch) {}

  // Folders only, and with drive.file only the ones this app created: the student's Drive is never browsed.
  async listAppFolders(accessToken: string) {
    const body = await googleCall(this.fetch, `${DRIVE}?${new URLSearchParams({ q: `mimeType = '${FOLDER}' and trashed = false`,
      fields: "files(id,name)", pageSize: "20", spaces: "drive", orderBy: "createdTime desc" })}`, json(accessToken, "GET"));
    if (!isObject(body) || !Array.isArray(body.files)) throw malformed("drive_list");
    return body.files.map(folderChoice);
  }

  async createAppFolder(accessToken: string, name: string) {
    return folderChoice(await googleCall(this.fetch, `${DRIVE}?fields=id,name`, json(accessToken, "POST", { name, mimeType: FOLDER })));
  }

  async findByRecordingKey(accessToken: string, folderId: string, recordingKey: string) {
    const q = `${driveLiteral(folderId)} in parents and appProperties has { key='lmsBotRecordingKey' and value=${driveLiteral(recordingKey)} } and trashed = false`;
    const body = await googleCall(this.fetch, `${DRIVE}?${new URLSearchParams({ q, fields: `files(${DRIVE_FIELDS})`, pageSize: "2", spaces: "drive" })}`,
      json(accessToken, "GET"));
    if (!isObject(body) || !Array.isArray(body.files)) throw malformed("drive_list");
    return body.files.length ? driveFile(body.files[0]) : null;
  }

  async create(accessToken: string, metadata: DriveFileMetadata, bytes: Uint8Array) {
    const boundary = "lms-bot-" + crypto.randomUUID();
    const encoder = new TextEncoder();
    const head = encoder.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`
      + `--${boundary}\r\nContent-Type: ${metadata.mimeType}\r\n\r\n`);
    const tail = encoder.encode(`\r\n--${boundary}--`);
    const body = new Uint8Array(head.length + bytes.length + tail.length);
    body.set(head); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
    return driveFile(await googleCall(this.fetch, `${DRIVE_UPLOAD}?uploadType=multipart&fields=${DRIVE_FIELDS}`, {
      method: "POST", headers: { ...bearer(accessToken), "content-type": `multipart/related; boundary=${boundary}` }, body }));
  }

  async get(accessToken: string, fileId: string) {
    const raw = await orNull(googleCall(this.fetch, `${DRIVE}/${id(fileId)}?fields=${DRIVE_FIELDS}`, json(accessToken, "GET")));
    return raw === null ? null : driveFile(raw);
  }

  async download(accessToken: string, fileId: string) {
    const response = await googleResponse(this.fetch, `${DRIVE}/${id(fileId)}?alt=media`, json(accessToken, "GET"));
    return new Uint8Array(await response.arrayBuffer());
  }
}

// ---------- Gmail ----------
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const ADDRESS = /^[^\s<>"',;:()\\]+@[^\s<>"',;:()\\]+$/;
const b64url = {
  encode: (text: string) => Buffer.from(text, "utf8").toString("base64url"),
  decode: (data: string) => Buffer.from(data, "base64url").toString("utf8"),
};

interface GmailPart { mimeType?: unknown; headers?: unknown; body?: unknown; parts?: unknown }
function header(part: GmailPart, name: string): string {
  const headers = Array.isArray(part.headers) ? part.headers : [];
  const found = headers.find(h => isObject(h) && typeof h.name === "string" && h.name.toLowerCase() === name.toLowerCase());
  return isObject(found) && typeof found.value === "string" ? found.value : "";
}
// The first text/plain part, depth first; a message without one has an empty body.
function plainText(part: GmailPart): string | null {
  if (part.mimeType === "text/plain" && isObject(part.body) && typeof part.body.data === "string") return b64url.decode(part.body.data);
  for (const child of Array.isArray(part.parts) ? part.parts : []) {
    const text = isObject(child) ? plainText(child) : null;
    if (text !== null) return text;
  }
  return null;
}
function sender(from: string): { senderAddress: string; senderName: string | null } {
  const angle = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  return angle ? { senderAddress: angle[2]!.trim(), senderName: angle[1]!.trim() || null } : { senderAddress: from.trim(), senderName: null };
}
function gmailMessage(raw: unknown): GmailMessage {
  if (!isObject(raw) || !str(raw.id) || !str(raw.threadId) || !isObject(raw.payload) || !/^\d+$/.test(String(raw.internalDate)))
    throw malformed("gmail_message");
  const payload = raw.payload as GmailPart;
  return { messageId: raw.id as string, threadId: raw.threadId as string, ...sender(header(payload, "From")),
    subject: header(payload, "Subject"), body: plainText(payload) ?? "", sentAt: new Date(Number(raw.internalDate)).toISOString(),
    // U85: Gmail's own SENT label says the account sent it; without label data the sender stays unknown.
    ...(Array.isArray(raw.labelIds) ? { fromSelf: raw.labelIds.includes("SENT") } : {}) };
}

// RFC 2822 text for a draft. Recipients must be bare addresses and no
// header value may carry a line break, so nothing can inject a header.
function rawDraft(message: GmailDraftMessage): string {
  if (!message.to.length || message.to.some(to => !ADDRESS.test(to)) || /[\r\n]/.test(message.subject))
    throw new GoogleApiError(400, "invalid_draft_headers");
  return b64url.encode([`To: ${message.to.join(", ")}`, `Subject: =?UTF-8?B?${Buffer.from(message.subject, "utf8").toString("base64")}?=`,
    "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
    Buffer.from(message.body, "utf8").toString("base64")].join("\r\n"));
}
function remoteDraft(raw: unknown): GmailRemoteDraft {
  if (!isObject(raw) || !str(raw.id) || !isObject(raw.message)) throw malformed("gmail_draft");
  const message = raw.message, payload = (isObject(message.payload) ? message.payload : {}) as GmailPart;
  const to = header(payload, "To").split(",").map(v => sender(v).senderAddress).filter(Boolean);
  return { draftId: raw.id as string, to, subject: header(payload, "Subject"), body: plainText(payload) ?? "",
    threadId: str(message.threadId) };
}

// The picker's view of a sender: the display name, or only the domain. Never the full address.
function senderLabel(from: string): string {
  const { senderAddress, senderName } = sender(from);
  return senderName ?? (senderAddress.includes("@") ? "@" + senderAddress.split("@").pop() : "");
}

export class GmailHttp implements GmailReadPort, GmailDraftPort, GmailThreadListPort {
  constructor(private readonly fetch: GoogleFetch) {}

  // Recent inbox threads with metadata headers only (Subject, From, Date); no body is requested.
  async listRecentThreads(accessToken: string, max: number) {
    const list = await googleCall(this.fetch, `${GMAIL}/threads?${new URLSearchParams({ maxResults: String(Math.min(Math.max(1, max), 20)),
      labelIds: "INBOX", fields: "threads(id)" })}`, json(accessToken, "GET"));
    if (!isObject(list)) throw malformed("gmail_list");
    const ids = (Array.isArray(list.threads) ? list.threads : []).map(t => isObject(t) ? str(t.id) : null);
    if (ids.some(v => v === null)) throw malformed("gmail_list");
    const summaries: GmailThreadSummary[] = [];
    for (const threadId of ids as string[]) {
      const thread = await googleCall(this.fetch, `${GMAIL}/threads/${id(threadId)}?${new URLSearchParams([["format", "metadata"],
        ["metadataHeaders", "Subject"], ["metadataHeaders", "From"], ["metadataHeaders", "Date"],
        ["fields", "id,messages(internalDate,payload/headers)"]])}`, json(accessToken, "GET"));
      const messages = isObject(thread) && Array.isArray(thread.messages) ? thread.messages.filter(isObject) : [];
      const first = messages[0], last = messages.at(-1);
      if (!first || !last || !isObject(first.payload) || !isObject(last.payload)) continue;
      const at = Number(last.internalDate);
      summaries.push({ threadId, subject: header(first.payload as GmailPart, "Subject"),
        date: Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null, sender: senderLabel(header(first.payload as GmailPart, "From")) });
    }
    return summaries;
  }

  async readThread(accessToken: string, threadId: string) {
    const body = await googleCall(this.fetch, `${GMAIL}/threads/${id(threadId)}?format=full`, json(accessToken, "GET"));
    if (!isObject(body) || !Array.isArray(body.messages)) throw malformed("gmail_thread");
    return body.messages.map(gmailMessage);
  }

  async readCourseMessages(accessToken: string, _courseKey: string, senderAddresses: readonly string[]) {
    if (!senderAddresses.length || senderAddresses.some(a => !ADDRESS.test(a))) throw new GoogleApiError(400, "invalid_sender_addresses");
    const q = `from:(${senderAddresses.join(" OR ")})`;
    const list = await googleCall(this.fetch, `${GMAIL}/messages?${new URLSearchParams({ q, maxResults: "20" })}`, json(accessToken, "GET"));
    if (!isObject(list)) throw malformed("gmail_list");
    const ids = (Array.isArray(list.messages) ? list.messages : []).map(m => isObject(m) ? str(m.id) : null);
    if (ids.some(v => v === null)) throw malformed("gmail_list");
    const messages: GmailMessage[] = [];
    for (const messageId of ids as string[])
      messages.push(gmailMessage(await googleCall(this.fetch, `${GMAIL}/messages/${id(messageId)}?format=full`, json(accessToken, "GET"))));
    return messages;
  }

  async createDraft(accessToken: string, message: GmailDraftMessage) {
    const created = await googleCall(this.fetch, `${GMAIL}/drafts`, json(accessToken, "POST",
      { message: { raw: rawDraft(message), ...(message.threadId ? { threadId: message.threadId } : {}) } }));
    if (!isObject(created) || !str(created.id)) throw malformed("gmail_draft");
    return { ...message, to: [...message.to], draftId: created.id as string };
  }

  async getDraft(accessToken: string, draftId: string) {
    const raw = await orNull(googleCall(this.fetch, `${GMAIL}/drafts/${id(draftId)}?format=full`, json(accessToken, "GET")));
    return raw === null ? null : remoteDraft(raw);
  }

  async updateDraft(accessToken: string, draftId: string, message: GmailDraftMessage) {
    const updated = await googleCall(this.fetch, `${GMAIL}/drafts/${id(draftId)}`, json(accessToken, "PUT",
      { id: draftId, message: { raw: rawDraft(message), ...(message.threadId ? { threadId: message.threadId } : {}) } }));
    if (!isObject(updated) || updated.id !== draftId) throw malformed("gmail_draft");
    return { ...message, to: [...message.to], draftId };
  }

  async deleteDraft(accessToken: string, draftId: string) {
    await googleCall(this.fetch, `${GMAIL}/drafts/${id(draftId)}`, json(accessToken, "DELETE"));
  }
}

// ---------- Calendar ----------
const CALENDAR = "https://www.googleapis.com/calendar/v3/calendars";

function calendarEvent(raw: unknown): GoogleCalendarEvent {
  const props = isObject(raw) && isObject(raw.extendedProperties) && isObject(raw.extendedProperties.private)
    ? raw.extendedProperties.private : null;
  if (!isObject(raw) || !str(raw.id) || (raw.status !== "confirmed" && raw.status !== "cancelled" && raw.status !== "tentative")
    || !isObject(raw.start) || !isObject(raw.end) || !props) throw malformed("calendar_event");
  return { id: raw.id as string, summary: str(raw.summary) ?? "", description: str(raw.description) ?? "",
    status: raw.status === "cancelled" ? "cancelled" : "confirmed",
    start: raw.start as GoogleCalendarEvent["start"], end: raw.end as GoogleCalendarEvent["end"],
    extendedProperties: { private: { lmsBotEventKey: str(props.lmsBotEventKey) ?? "", lmsBotContentHash: str(props.lmsBotContentHash) ?? "" } },
    ...(str(raw.htmlLink) ? { htmlLink: raw.htmlLink as string } : {}) };
}

export class GoogleCalendarHttp implements GoogleCalendarPort {
  constructor(private readonly fetch: GoogleFetch) {}

  async findByKey(accessToken: string, calendarId: string, eventKey: string) {
    const body = await googleCall(this.fetch, `${CALENDAR}/${id(calendarId)}/events?${new URLSearchParams({
      privateExtendedProperty: `lmsBotEventKey=${eventKey}`, showDeleted: "true", maxResults: "2" })}`, json(accessToken, "GET"));
    if (!isObject(body) || !Array.isArray(body.items)) throw malformed("calendar_list");
    return body.items.length ? calendarEvent(body.items[0]) : null;
  }

  // The event id is the service's deterministic id for the event key, so
  // a retried insert answers 409; the existing event with the same key is
  // the result. Any other event under that id is a real conflict.
  async insert(accessToken: string, calendarId: string, eventId: string, body: GoogleCalendarEventBody) {
    try {
      return calendarEvent(await googleCall(this.fetch, `${CALENDAR}/${id(calendarId)}/events`,
        json(accessToken, "POST", { ...body, id: eventId })));
    } catch (fault) {
      if (!(fault instanceof GoogleApiError && fault.status === 409)) throw fault;
      const existing = await this.get(accessToken, calendarId, eventId);
      if (existing?.extendedProperties.private.lmsBotEventKey !== body.extendedProperties.private.lmsBotEventKey) throw fault;
      return existing;
    }
  }

  async patch(accessToken: string, calendarId: string, eventId: string, body: GoogleCalendarEventBody) {
    return calendarEvent(await googleCall(this.fetch, `${CALENDAR}/${id(calendarId)}/events/${id(eventId)}`,
      json(accessToken, "PATCH", body)));
  }

  async get(accessToken: string, calendarId: string, eventId: string) {
    const raw = await orNull(googleCall(this.fetch, `${CALENDAR}/${id(calendarId)}/events/${id(eventId)}`, json(accessToken, "GET")));
    return raw === null ? null : calendarEvent(raw);
  }
}
