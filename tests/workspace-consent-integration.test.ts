import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import type { GmailMessage, GmailReadPort } from "../packages/contracts/src/gmail-context.js";
import type { GmailDraftPort, GmailRemoteDraft } from "../packages/contracts/src/gmail-drafts.js";
import type { GoogleCalendarEvent, GoogleCalendarPort } from "../packages/contracts/src/workspace-calendar.js";
import { WORKSPACE_SCOPES, WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type WorkspaceScope } from "../packages/contracts/src/workspace-connection.js";
import type { DriveExportRequest, GoogleDriveFile, GoogleDrivePort } from "../packages/contracts/src/workspace-drive.js";
import { hashValue } from "../packages/core/src/collection.js";
import { GmailProfessorContextReader } from "../packages/providers/src/gmail-context.js";
import { ProfessorDraftService } from "../packages/providers/src/gmail-drafts.js";
import { WorkspaceCalendarSyncService } from "../packages/providers/src/workspace-calendar.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { WorkspaceDriveService } from "../packages/providers/src/workspace-drive.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";

// Actual package services and a reopened SQLite vault; only Google and object storage are synthetic.
// Remote Calendar readback is not evidence of real account or phone-side visibility.
const owner = { tenantId: "fixture-campus", userId: "fixture-owner" };
const now = () => 1_700_000_000_000;
const bytes = new TextEncoder().encode("synthetic immutable lecture recording");
const sha256 = (body: Uint8Array) => createHash("sha256").update(body).digest("hex");
const message: GmailMessage = {
  messageId: "selected-message", threadId: "selected-thread", senderAddress: "professor@example.invalid",
  senderName: "합성 교수", subject: "기말 일정", body: "기말시험은 12월 7일 오전 9시에 있습니다.",
  sentAt: "2026-11-25T09:00:00+09:00",
};
const draftInput = { to: [message.senderAddress], subject: "일정 확인", body: "안내해 주신 일정을 확인했습니다.", threadId: message.threadId };
const event = (tenantId: string): CalendarEventData => ({
  eventKey: "course#notice#0", status: "confirmed", reason: null, courseKey: "fixture-course", itemId: "notice", candidateIndex: 0,
  candidate: { text: "12월 7일 09:00", span: { start: 0, end: 10 }, status: "resolved", basis: "absolute",
    date: "2026-12-07", endDate: null, time: "09:00", weekday: null, reason: null, flags: [], segmentIndex: null },
  date: "2026-12-07", time: "09:00", periodStart: null,
  source: { tenantId, artifactId: "notices/original", revisionId: "r1" },
  digest: { tenantId, artifactId: "digests/notice", revisionId: "r1" }, occurrence: null, supersedesRevision: null,
});
const refused = (code: string) => (error: unknown) => error instanceof WorkspaceConnectionRefusal && error.code === code;

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "workspace-consent-integration-"));
  const path = join(directory, "workspace.sqlite");
  let db = nodeSqlitePort(path);
  const key = masterKeyFromBase64(Buffer.alloc(32, 9).toString("base64"), "fixture-v1");
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const calls: { operation: string; token: string; selected?: string }[] = [];
  const files = new Map<string, { token: string; file: GoogleDriveFile; body: Uint8Array }>();
  const drafts = new Map<string, { token: string; draft: GmailRemoteDraft }>();
  const events = new Map<string, { token: string; calendarId: string; event: GoogleCalendarEvent }>();
  const issued = new Map<string, { token: string; scopes: readonly WorkspaceScope[] }>();
  const external = (operation: string, token: string, selected?: string) => calls.push({ operation, token, selected });
  const drive: GoogleDrivePort = {
    async findByRecordingKey(token, folder, recordingKey) {
      external("drive.find", token, folder);
      return [...files.values()].find(x => x.token === token && x.file.parents.includes(folder)
        && x.file.appProperties.lmsBotRecordingKey === recordingKey)?.file ?? null;
    },
    async create(token, metadata, body) {
      external("drive.create", token, metadata.parents[0]);
      const file: GoogleDriveFile = { id: `file-${files.size + 1}`, ...structuredClone(metadata),
        size: body.length, sha256Checksum: sha256(body) };
      files.set(file.id, { token, file, body: new Uint8Array(body) }); return file;
    },
    async get(token, id) {
      external("drive.get", token, id);
      // U131: the student-chosen destination folders exist in Drive; the upload reads them before creating a file.
      if (id.endsWith("student-chosen-folder")) return { id, name: id, mimeType: "application/vnd.google-apps.folder", parents: ["root"],
        size: 0, sha256Checksum: null, appProperties: {} };
      const found = files.get(id); return found?.token === token ? found.file : null;
    },
    async download(token, id) {
      external("drive.download", token, id); const found = files.get(id); assert.equal(found?.token, token); return new Uint8Array(found!.body);
    },
  };
  const gmail: GmailReadPort = {
    async readThread(token, id) { external("gmail.read", token, id); return id === message.threadId ? [message] : []; },
    async readCourseMessages() { assert.fail("the selected-thread flow must not scan course mail"); },
  };
  const gmailDrafts: GmailDraftPort = {
    async createDraft(token, input) {
      external("draft.create", token); const draft = { draftId: `draft-${drafts.size + 1}`, ...structuredClone(input) };
      drafts.set(draft.draftId, { token, draft }); return draft;
    },
    async getDraft(token, id) { external("draft.get", token, id); const found = drafts.get(id); return found?.token === token ? found.draft : null; },
    async updateDraft() { assert.fail("this flow only creates a draft"); },
    async deleteDraft() { assert.fail("revoking a connection must not delete a remote draft"); },
  };
  const calendar: GoogleCalendarPort = {
    async findByKey(token, calendarId, eventKey) {
      external("calendar.find", token, calendarId);
      return [...events.values()].find(x => x.token === token && x.calendarId === calendarId
        && x.event.extendedProperties.private.lmsBotEventKey === eventKey)?.event ?? null;
    },
    async insert(token, calendarId, id, body) {
      external("calendar.insert", token, calendarId); const item = { id, ...structuredClone(body) };
      events.set(JSON.stringify([token, calendarId, id]), { token, calendarId, event: item }); return item;
    },
    async patch() { assert.fail("unchanged event replay must not patch"); },
    async get(token, calendarId, id) {
      external("calendar.get", token, calendarId); return events.get(JSON.stringify([token, calendarId, id]))?.event ?? null;
    },
  };
  const oauth: GoogleOAuthPort = {
    async exchangeCode(code) {
      const grant = issued.get(code); assert.ok(grant);
      return { accessToken: grant.token, expiresInSec: 3600, grantedScopeUris: grant.scopes.map(scope => WORKSPACE_SCOPE_URIS[scope]) };
    },
    async refresh() { assert.fail("the fixed-clock fixture does not expire"); },
    async revoke() { /* Synthetic provider accepts revocation; local denial is tested independently. */ },
  };
  function services(principal = owner) {
    const credentials = new ProviderCredentialVault(db.sql, key);
    const workspace = new WorkspaceConnectionService(principal.tenantId, principal.userId, db.sql, { credentials, oauth, now });
    return {
      principal, credentials, workspace,
      drive: new WorkspaceDriveService(principal.tenantId, principal.userId, db.sql, { workspace, drive, objects, vault, now }),
      gmail: new GmailProfessorContextReader({ workspace, gmail }),
      drafts: new ProfessorDraftService(principal.tenantId, principal.userId, db.sql, { workspace, gmail: gmailDrafts, now }),
      calendar: new WorkspaceCalendarSyncService(principal.tenantId, principal.userId, db.sql, { workspace, calendar, now }),
    };
  }
  async function connect(s: ReturnType<typeof services>, scopes: readonly WorkspaceScope[]) {
    const { consent } = s.workspace.beginConnect(scopes);
    issued.set(consent.consentId, { token: `synthetic-${s.principal.tenantId}-${s.principal.userId}`, scopes });
    return s.workspace.completeConnect(consent.consentId, consent.state, consent.consentId);
  }
  async function recording(principal = owner): Promise<DriveExportRequest> {
    const objectKey = `recordings/${principal.tenantId}/${principal.userId}/r1`;
    await objects.put(objectKey, bytes);
    return { folderId: "student-chosen-folder", fileName: "lecture.webm", recording: {
      recording: { tenantId: principal.tenantId, artifactId: `recordings/${principal.userId}`, revisionId: "r1" },
      objectKey, sha256: sha256(bytes), byteSize: bytes.length, mimeType: "audio/webm",
    } };
  }
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  return { services, connect, recording, calls, files, drafts, events,
    reopen() { db.close(); db = nodeSqlitePort(path); },
  };
}

test("one scoped consent joins four actual services, durable evidence and revocation without any live Google connection", async t => {
  const f = fixture(t);
  let s = f.services();
  const upload = await f.recording(), calendarEvent = event(owner.tenantId);
  assert.equal(s.workspace.readback().connection, null);
  await f.connect(s, ["drive"]);
  assert.deepEqual(s.workspace.readback().scopes.filter(x => x.granted).map(x => x.scope), ["drive"]);
  s.calendar.setEnabled(true);
  for (const call of [
    () => s.gmail.read({ kind: "threads", threadIds: [message.threadId] }),
    () => s.drafts.createDraft(draftInput),
    () => s.calendar.sync([calendarEvent], { approveFirstSync: true }),
  ]) await assert.rejects(call, refused("scope_not_granted"));
  assert.equal(f.calls.length, 0);

  const exported = await s.drive.exportRecording(upload);
  assert.equal(exported.status, "uploaded");
  const remoteRecording = f.files.get(exported.link.driveFileId)!;
  assert.deepEqual(remoteRecording.body, bytes);
  assert.deepEqual(remoteRecording.file.parents, [upload.folderId]);
  assert.equal(exported.link.sha256, sha256(bytes));
  assert.deepEqual(exported.link.recording, upload.recording.recording);
  await f.connect(s, WORKSPACE_SCOPES);
  const context = await s.gmail.read({ kind: "threads", threadIds: [message.threadId] });
  assert.deepEqual(f.calls.filter(c => c.operation === "gmail.read").map(c => c.selected), [message.threadId]);
  assert.equal(context.messages[0]?.messageId, message.messageId);
  assert.equal(context.messages[0]?.sentAt, message.sentAt);
  assert.equal(context.messages[0]?.epistemicStatus, "sender-statement-unconfirmed");
  const sourceHash = await hashValue([message.messageId, message.threadId, message.senderAddress, message.sentAt, message.subject, message.body]);
  assert.equal(context.messages[0]?.sourceHash, sourceHash);
  const draft = await s.drafts.createDraft({ ...draftInput, citedSources: [{ messageId: message.messageId, sourceHash }] });
  assert.deepEqual(f.drafts.get(draft.remoteDraftId)!.draft, { draftId: draft.remoteDraftId, ...draftInput });
  const verification = await s.drafts.verifyDraft(draft.draftKey);
  assert.equal(verification.matches, true);
  assert.equal(verification.boundHash, await hashValue([draftInput.to, draftInput.subject, draftInput.body, draftInput.threadId]));

  const beforeApproval = f.calls.length;
  const proposed = await s.calendar.sync([calendarEvent]);
  assert.equal(proposed.status, "approval_required");
  assert.equal(f.calls.length, beforeApproval);
  const expectedBody = proposed.plan.entries[0]!.body;
  assert.equal(expectedBody?.start.dateTime, "2026-12-07T09:00:00+09:00");
  const synced = await s.calendar.sync([calendarEvent], { approveFirstSync: true });
  assert.equal(synced.status, "synced");
  const remoteEvent = [...f.events.values()][0]!.event;
  const { id: remoteId, ...remoteBody } = remoteEvent;
  assert.deepEqual(remoteBody, expectedBody);
  assert.deepEqual(await s.calendar.verifyRemote(calendarEvent.eventKey), {
    eventKey: calendarEvent.eventKey, remoteEventId: remoteId, present: true, status: "confirmed",
    contentHash: expectedBody!.extendedProperties.private.lmsBotContentHash,
  });

  f.reopen(); s = f.services();
  assert.deepEqual(s.workspace.readback().connection?.grantedScopes, WORKSPACE_SCOPES);
  assert.deepEqual(s.drive.links(), [exported.link]);
  assert.deepEqual(s.drafts.readback(draft.draftKey).draft, draft);
  assert.equal(s.calendar.readback().links[0]?.remoteEventId, remoteId);
  assert.equal((await s.drive.exportRecording(upload)).status, "already-uploaded");
  const repeated = await s.calendar.sync([calendarEvent]);
  assert.equal(repeated.status, "synced");
  if (repeated.status === "synced") assert.deepEqual(repeated.applied, []);
  assert.equal(f.files.size, 1); assert.equal(f.events.size, 1);

  await s.workspace.revoke();
  f.reopen(); s = f.services();
  assert.equal(s.workspace.readback().connection?.status, "disabled");
  assert.ok(s.workspace.readback().scopes.every(scope => !scope.granted));
  assert.equal(s.credentials.storedEnvelope({ ...owner, connectionId: "google-workspace" }), null);
  const beforeRevokedCalls = f.calls.length;
  for (const call of [
    () => s.drive.exportRecording({ ...upload, folderId: "new-student-chosen-folder" }),
    () => s.gmail.read({ kind: "threads", threadIds: [message.threadId] }),
    () => s.drafts.createDraft(draftInput),
    () => s.calendar.sync([{ ...calendarEvent, eventKey: "new-event" }]),
    () => s.drafts.verifyDraft(draft.draftKey),
    () => s.calendar.verifyRemote(calendarEvent.eventKey),
  ]) await assert.rejects(call, refused("connection_not_active"));
  assert.equal(f.calls.length, beforeRevokedCalls);
  assert.equal(f.files.size, 1); assert.equal(f.drafts.size, 1); assert.equal(f.events.size, 1);
});

test("peer users and tenants cannot reuse the owner's consent or persisted results", async t => {
  const f = fixture(t), s = f.services();
  await f.connect(s, WORKSPACE_SCOPES);
  const uploaded = await s.drive.exportRecording(await f.recording());
  const draft = await s.drafts.createDraft(draftInput);
  s.calendar.setEnabled(true);
  await s.calendar.sync([event(owner.tenantId)], { approveFirstSync: true });
  for (const principal of [
    { ...owner, userId: "fixture-peer" }, { ...owner, tenantId: "fixture-other-campus" },
  ]) {
    const peer = f.services(principal), pending = s.workspace.beginConnect(["drive"]);
    assert.equal(peer.workspace.readback().connection, null);
    assert.deepEqual(peer.drive.links(), []);
    assert.deepEqual(peer.drafts.listDrafts(), []);
    assert.deepEqual(peer.calendar.readback().links, []);
    assert.throws(() => peer.drafts.readback(draft.draftKey), /no draft/);
    await assert.rejects(peer.workspace.completeConnect(pending.consent.consentId, pending.consent.state, "unused"), refused("consent_not_found"));
    peer.calendar.setEnabled(true);
    const peerUpload = await f.recording(principal), before = f.calls.length;
    for (const call of [
      () => peer.drive.exportRecording(peerUpload),
      () => peer.gmail.read({ kind: "threads", threadIds: [message.threadId] }),
      () => peer.drafts.createDraft(draftInput),
      () => peer.calendar.sync([event(principal.tenantId)], { approveFirstSync: true }),
    ]) await assert.rejects(call, refused("no_connection"));
    assert.deepEqual(await peer.workspace.revoke(), { status: "absent" });
    assert.equal(f.calls.length, before);
  }
  assert.equal(s.workspace.readback().connection?.status, "active");
  assert.deepEqual(s.drive.links(), [uploaded.link]);
  assert.equal((await s.drafts.verifyDraft(draft.draftKey)).matches, true);
  assert.equal((await s.calendar.verifyRemote(event(owner.tenantId).eventKey)).present, true);
});
