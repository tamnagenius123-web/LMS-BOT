// GW06: the owner's Google Workspace connection, hosted inside the
// owner's secret authority (same SQLite, same vault master key). Every
// method authorizes the owner first and answers a plain value, because
// errors do not keep their class across the Durable Object RPC boundary.
import { WORKSPACE_SCOPES, type GoogleOAuthPort, type WorkspaceScope } from "../../../../packages/contracts/src/workspace-connection.js";
import { OPERATIONS, type WorkspaceProofReceipt, type WorkspaceProofRecord } from "../../../../packages/contracts/src/workspace-proof-status.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../../../../packages/providers/src/env-provider.js";
import type { GmailMessageSource } from "../../../../packages/contracts/src/gmail-context.js";
import type { DraftSourceCitation } from "../../../../packages/contracts/src/gmail-drafts.js";
import { GmailProfessorContextReader } from "../../../../packages/providers/src/gmail-context.js";
import { GmailDraftRefusal, ProfessorDraftService } from "../../../../packages/providers/src/gmail-drafts.js";
import { GoogleApiError, type GoogleFetch, type GoogleReason } from "../../../../packages/providers/src/google-http.js";
import { GmailHttp, GoogleCalendarHttp, GoogleDriveHttp } from "../../../../packages/providers/src/google-workspace-http.js";
import type { CalendarEventData } from "../../../../packages/contracts/src/digest.js";
import type { CalendarExportEvent } from "../../../../packages/contracts/src/workspace-calendar.js";
import { hashValue } from "../../../../packages/core/src/collection.js";
import { CalendarSyncRefusal, WorkspaceCalendarSyncService } from "../../../../packages/providers/src/workspace-calendar.js";
import { DriveRefusal, WorkspaceDriveService } from "../../../../packages/providers/src/workspace-drive.js";
import type { ObjectStorePort } from "../../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../../packages/vault/src/vault-store.js";
import { APP_FOLDER_NAME, type RecordingChoice, type WorkspacePickRequest, type WorkspacePickValue } from "../../../../packages/contracts/src/workspace-pickers.js";
import type { SlidesExportPlan } from "../../../../packages/core/src/slides-export-plan.js";
import { GoogleSlidesHttp } from "../../../../packages/providers/src/google-slides-http.js";
import { exportDeckToSlides, type SlidesExportReceipt } from "../../../../packages/providers/src/workspace-slides-export.js";
import { GoogleOAuthHttp, googleAuthorizationUrl } from "../../../../packages/providers/src/google-oauth.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService, type WorkspaceRefusalCode } from "../../../../packages/providers/src/workspace-connection.js";
import { masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../../../../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

export const GOOGLE_OAUTH_CLIENT_ID_ENV = "GOOGLE_OAUTH_CLIENT_ID";
export const GOOGLE_OAUTH_CLIENT_SECRET_ENV = "GOOGLE_OAUTH_CLIENT_SECRET";

export type WorkspaceBeginResult = { status: "redirect"; authorizationUrl: string } | { status: "unavailable" };
export type WorkspaceCompleteResult =
  | { status: "connected"; grantedScopes: WorkspaceScope[] }
  | { status: "refused"; code: WorkspaceRefusalCode }
  | { status: "failed" } // Google refused or failed the exchange
  | { status: "unavailable" };

// A proof operation's answer. "refused" names a service refusal code
// (consent, scope, recipients, citation); "failed" is Google's status.
export type WorkspaceOperationResult<T> =
  | { status: "ok"; value: T }
  | { status: "refused"; code: string; url?: string }
  | { status: "failed"; googleStatus: number; googleReason?: GoogleReason }
  | { status: "unavailable" };

// U80: one attempt's own idempotency key, as the client sent it: a draft's request key, a recording+folder upload,
// a calendar event key. The attempt read answers whether the server holds what that attempt asked for.
export type WorkspaceAttempt =
  | { operation: "professorDraft"; requestKey: string }
  | { operation: "driveUpload"; revisionId: string; folderId: string }
  | { operation: "calendarCreate"; eventKey: string }
  | { operation: "slidesExport"; attemptKey: string };

export interface WorkspaceDraftRequest {
  to: string[];
  subject: string;
  body: string;
  threadId: string;
  citedSources: DraftSourceCitation[];
  requestKey: string;
}

// Google's `state` carries the consent id and its nonce; the consent is
// looked up only in the signed-in owner's own store.
const packState = (consentId: string, state: string) => `${consentId}.${state}`;
const unpackState = (value: string) => /^([0-9a-f]{32})\.([0-9a-f]{32})$/.exec(value);

// Without a configured client nothing can reach Google; a local revoke
// still works and its remote call fails quietly inside the service.
const offline: GoogleOAuthPort = {
  exchangeCode: () => Promise.reject(new Error("no Google OAuth client configured")),
  refresh: () => Promise.reject(new Error("no Google OAuth client configured")),
  revoke: () => Promise.reject(new Error("no Google OAuth client configured")),
};

export class WorkspaceAuthority {
  constructor(
    private readonly sql: SqlPort,
    private readonly env: Readonly<Record<string, string | undefined>>,
    private readonly authorize: (tenantId: string, userId: string) => Promise<void>,
    private readonly fetch: GoogleFetch = (url, init) => globalThis.fetch(url, init),
    private readonly objects?: ObjectStorePort, // the VAULT bucket holding recordings
  ) {
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_proof_receipts (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, operation TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('real', 'synthetic')), recorded_at INTEGER NOT NULL,
      remote_id TEXT NOT NULL)`);
    // U133: the Google account a receipt was recorded under (the connection's accountKey). Added in place to a table an
    // earlier constructor made; its existing rows keep NULL, which belongs to no account and is never shown as any
    // connection's own.
    if (!sql.rows("PRAGMA table_info(workspace_proof_receipts)").some(column => column.name === "account_key"))
      sql.run("ALTER TABLE workspace_proof_receipts ADD COLUMN account_key TEXT");
    // GW03 source records of the threads the owner chose to read; a draft
    // may cite only these, so every citation traces to a read message.
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_gmail_sources (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, message_id TEXT NOT NULL, source_hash TEXT NOT NULL,
      PRIMARY KEY (tenant_id, user_id, message_id, source_hash))`);
    // U102: one Slides export attempt per (owner, attempt key), as gmail_draft_requests keeps a draft's request key.
    // request_hash is the plan the key was first sent with; presentation_id is set the moment Google names the new
    // presentation (before any content write); answer is the route's value once the export finished. Retention: none
    // yet, like gmail_draft_requests (rows stay with the owner's authority).
    sql.run(`CREATE TABLE IF NOT EXISTS slides_export_requests (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, attempt_key TEXT NOT NULL, request_hash TEXT NOT NULL,
      presentation_id TEXT, answer TEXT, held_at INTEGER NOT NULL, PRIMARY KEY (tenant_id, user_id, attempt_key))`);
  }

  private client(redirectUri: string) {
    const clientId = this.env[GOOGLE_OAUTH_CLIENT_ID_ENV], clientSecret = this.env[GOOGLE_OAUTH_CLIENT_SECRET_ENV];
    return clientId && clientSecret ? { clientId, clientSecret, redirectUri } : null;
  }

  private service(tenantId: string, userId: string, oauth: GoogleOAuthPort) {
    const credentials = new ProviderCredentialVault(this.sql,
      masterKeyFromEnv(this.env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
    return new WorkspaceConnectionService(tenantId, userId, this.sql, { credentials, oauth });
  }

  async workspaceBegin(tenantId: string, userId: string, redirectUri: string): Promise<WorkspaceBeginResult> {
    await this.authorize(tenantId, userId);
    const client = this.client(redirectUri);
    if (!client) return { status: "unavailable" };
    // The proof needs all four operations; Google's granular consent lets
    // the owner grant fewer, and the grant records exactly what was given.
    const begun = this.service(tenantId, userId, offline).beginConnect(WORKSPACE_SCOPES);
    return { status: "redirect", authorizationUrl: googleAuthorizationUrl(client, {
      state: packState(begun.consent.consentId, begun.consent.state), scopeUris: begun.scopeUris, codeChallenge: begun.codeChallenge }) };
  }

  async workspaceComplete(tenantId: string, userId: string, redirectUri: string, state: string, code: string): Promise<WorkspaceCompleteResult> {
    await this.authorize(tenantId, userId);
    const client = this.client(redirectUri);
    if (!client) return { status: "unavailable" };
    const parts = unpackState(state);
    if (!parts) return { status: "refused", code: "consent_not_found" };
    try {
      const record = await this.service(tenantId, userId, new GoogleOAuthHttp(client, this.fetch))
        .completeConnect(parts[1]!, parts[2]!, code);
      return { status: "connected", grantedScopes: record.grantedScopes };
    } catch (fault) {
      if (fault instanceof WorkspaceConnectionRefusal) return { status: "refused", code: fault.code };
      return { status: "failed" };
    }
  }

  async workspaceRevoke(tenantId: string, userId: string, redirectUri: string): Promise<{ status: "revoked" | "absent" }> {
    await this.authorize(tenantId, userId);
    const client = this.client(redirectUri);
    return this.service(tenantId, userId, client ? new GoogleOAuthHttp(client, this.fetch) : offline).revoke();
  }

  async workspaceRecord(tenantId: string, userId: string): Promise<WorkspaceProofRecord> {
    await this.authorize(tenantId, userId);
    const readback = this.service(tenantId, userId, offline).readback();
    // U133: only the connected account's own receipts; an unknown account (accountKey null) has none.
    const account = readback.connection?.accountKey ?? null;
    const receipts = (account === null ? [] : this.sql.rows(`SELECT operation, kind, recorded_at, remote_id FROM workspace_proof_receipts
      WHERE tenant_id = ? AND user_id = ? AND account_key = ?`, tenantId, userId, account))
      .filter(row => (OPERATIONS as readonly unknown[]).includes(row.operation))
      .map((row): WorkspaceProofReceipt => ({ tenantId, userId, operation: row.operation as WorkspaceProofReceipt["operation"],
        kind: row.kind === "real" ? "real" : "synthetic", recordedAt: Number(row.recorded_at), remoteId: String(row.remote_id) }));
    return { readback, receipts };
  }

  // Runs one proof operation with a live connection and, only when the
  // service returned a Google resource id, records a real receipt for it.
  private async operate<T>(tenantId: string, userId: string, redirectUri: string,
    run: (service: WorkspaceConnectionService) => Promise<{ value: T; receipt?: { operation: WorkspaceProofReceipt["operation"]; remoteId: string } }>,
    refusal: (fault: unknown) => WorkspaceOperationResult<T> | null = () => null,
  ): Promise<WorkspaceOperationResult<T>> {
    await this.authorize(tenantId, userId);
    const client = this.client(redirectUri);
    if (!client) return { status: "unavailable" };
    const service = this.service(tenantId, userId, new GoogleOAuthHttp(client, this.fetch));
    // U133: a live connection that names no Google account (made before U133) runs nothing: whatever it made could not
    // be told apart from another account's. One reconnect names the account.
    const connection = service.readback().connection;
    if (connection?.status === "active" && !connection.accountKey) return { status: "refused", code: "account_unknown" };
    try {
      const { value, receipt } = await run(service);
      if (receipt?.remoteId) this.sql.run(`INSERT INTO workspace_proof_receipts
        (tenant_id, user_id, operation, kind, recorded_at, remote_id, account_key) VALUES (?, ?, ?, 'real', ?, ?, ?)`,
        tenantId, userId, receipt.operation, Date.now(), receipt.remoteId, connection?.accountKey ?? null);
      return { status: "ok", value };
    } catch (fault) {
      const own = refusal(fault);
      if (own) return own;
      if (fault instanceof WorkspaceConnectionRefusal || fault instanceof GmailDraftRefusal || fault instanceof DriveRefusal
        || fault instanceof CalendarSyncRefusal) return { status: "refused", code: fault.code };
      if (fault instanceof CitationRefusal) return { status: "refused", code: "citation_not_read" };
      // U65: 401 means Google no longer honours this grant (the student revoked it in Google): reconnecting is the
      // way back, so the connection says so. Any other Google status stays a worded failure.
      if (fault instanceof GoogleApiError && fault.status === 401) { service.grantRejected(); return { status: "refused", code: "reauth_required" }; }
      // U95: a missing scope is a consent problem for that one operation; storage and rate limits stay worded failures
      // that carry Google's typed reason (never its message text).
      if (fault instanceof GoogleApiError && fault.reason === "scope_insufficient") { service.scopeRejected(); return { status: "refused", code: "scope_not_granted" }; }
      if (fault instanceof GoogleApiError) return { status: "failed", googleStatus: fault.status, ...fault.reason ? { googleReason: fault.reason } : {} };
      throw fault;
    }
  }

  // GW03 read of exactly one thread the owner selected. The answer is the
  // source records (no bodies); they become citable by a later draft.
  workspaceReadThread(tenantId: string, userId: string, redirectUri: string, threadId: string) {
    return this.operate(tenantId, userId, redirectUri, async workspace => {
      const context = await new GmailProfessorContextReader({ workspace, gmail: new GmailHttp(this.fetch) })
        .read({ kind: "threads", threadIds: [threadId] });
      for (const message of context.messages) this.sql.run(`INSERT OR IGNORE INTO workspace_gmail_sources
        (tenant_id, user_id, message_id, source_hash) VALUES (?, ?, ?, ?)`, tenantId, userId, message.messageId, message.sourceHash);
      return { value: { threadId, messages: context.messages as readonly GmailMessageSource[], dateCandidates: context.dateCandidates.length },
        receipt: context.messages.length ? { operation: "gmailRead", remoteId: threadId } : undefined };
    });
  }

  // GW04 professor draft: created in Gmail Drafts and never sent (the
  // adapter has no send path). Every citation must be a read source.
  workspaceCreateDraft(tenantId: string, userId: string, redirectUri: string, request: WorkspaceDraftRequest) {
    return this.operate(tenantId, userId, redirectUri, async workspace => {
      for (const cite of request.citedSources) if (!this.sql.rows(`SELECT 1 FROM workspace_gmail_sources
        WHERE tenant_id = ? AND user_id = ? AND message_id = ? AND source_hash = ?`, tenantId, userId, cite.messageId, cite.sourceHash).length)
        throw new CitationRefusal();
      const draft = await new ProfessorDraftService(tenantId, userId, this.sql, { workspace, gmail: new GmailHttp(this.fetch) })
        .createDraft(request);
      // the route answers { status: "ok", ...value }: the draft's own status must not take that key (U67)
      return { value: { draftKey: draft.draftKey, remoteDraftId: draft.remoteDraftId, draftStatus: draft.status },
        receipt: { operation: "professorDraft", remoteId: draft.remoteDraftId } };
    });
  }

  // U80: the Google id this attempt produced, read from the owner's own local records only (no lease, no Google call),
  // or null when the server holds nothing for it. Readers: the option C Workspace pane, after an unknown answer.
  async workspaceAttempt(tenantId: string, userId: string, attempt: WorkspaceAttempt): Promise<string | null> {
    await this.authorize(tenantId, userId);
    const workspace = this.service(tenantId, userId, offline);
    if (attempt.operation === "professorDraft")
      return new ProfessorDraftService(tenantId, userId, this.sql, { workspace, gmail: new GmailHttp(this.fetch) })
        .requestedDraft(attempt.requestKey)?.remoteDraftId ?? null;
    if (attempt.operation === "driveUpload") {
      if (!this.objects) return null;
      return new WorkspaceDriveService(tenantId, userId, this.sql, { workspace, drive: new GoogleDriveHttp(this.fetch),
        objects: this.objects, vault: new VaultStore(this.objects) }).links()
        .find(l => l.sha256 === attempt.revisionId && l.folderId === attempt.folderId)?.driveFileId ?? null;
    }
    if (attempt.operation === "slidesExport") {
      const id = this.sql.rows(`SELECT presentation_id FROM slides_export_requests WHERE tenant_id = ? AND user_id = ? AND attempt_key = ?`,
        tenantId, userId, attempt.attemptKey)[0]?.presentation_id;
      return typeof id === "string" ? id : null;
    }
    return new WorkspaceCalendarSyncService(tenantId, userId, this.sql, { workspace, calendar: new GoogleCalendarHttp(this.fetch) })
      .readback().links.find(l => l.eventKey === attempt.eventKey && l.state === "confirmed")?.remoteEventId ?? null;
  }

  // GW02 upload of one of the owner's own stored recordings. The object key
  // is derived from the owner and the content hash exactly as the recording
  // route stores it, so a request can only name this owner's bytes; the
  // service re-hashes them and checks Drive's own checksum after upload.
  workspaceUploadRecording(tenantId: string, userId: string, redirectUri: string, revisionId: string, folderId: string) {
    return this.operate(tenantId, userId, redirectUri, async workspace => {
      if (!this.objects) throw new DriveRefusal("recording_missing", "no recording store is bound");
      const owner = await hashValue(["student-recording-owner", tenantId, userId]);
      const objectKey = `student-recording-audio/${owner}/${revisionId}`;
      const stored = await this.objects.get(objectKey);
      if (!stored) throw new DriveRefusal("recording_missing", "no stored recording with that revision");
      const { link } = await new WorkspaceDriveService(tenantId, userId, this.sql, { workspace, drive: new GoogleDriveHttp(this.fetch),
        objects: this.objects, vault: new VaultStore(this.objects) }).exportRecording({
        recording: { recording: { tenantId, artifactId: `recordings/${owner}/${revisionId}`, revisionId },
          objectKey, sha256: revisionId, byteSize: stored.body.length, mimeType: "audio/wav" },
        folderId, fileName: `lms-bot-recording-${revisionId.slice(0, 12)}.wav` });
      return { value: { driveFileId: link.driveFileId, folderId: link.folderId, sha256: link.sha256 },
        receipt: { operation: "driveUpload", remoteId: link.driveFileId } };
    });
  }

  // GW05 write of one collected course event the owner chose. Choosing
  // this exact event is the first-sync approval for it; a receipt is
  // recorded only when the remote event reads back present.
  workspaceCreateEvent(tenantId: string, userId: string, redirectUri: string, event: CalendarExportEvent) {
    return this.operate(tenantId, userId, redirectUri, async workspace => {
      const calendar = new WorkspaceCalendarSyncService(tenantId, userId, this.sql, { workspace, calendar: new GoogleCalendarHttp(this.fetch) });
      if (!calendar.readback().settings.enabled) calendar.setEnabled(true, "primary");
      const synced = await calendar.sync([event], { approveFirstSync: true });
      const remote = await calendar.verifyRemote(event.eventKey);
      return { value: { eventKey: event.eventKey, remoteEventId: remote.remoteEventId, present: remote.present,
        action: synced.plan.entries[0]?.action ?? "noop" },
        receipt: remote.present ? { operation: "calendarCreate", remoteId: remote.remoteEventId } : undefined };
    });
  }

  // SK03.7 export of a planned SK03 deck into a new presentation in the owner's Drive (drive.file). The Drive lease is
  // taken first, so a connection without the Drive grant refuses before any Slides call. It is not a proof operation and
  // records no receipt; the answer carries the plan's named losses and the target readback.
  // U102: the attempt key makes it idempotent. A repeat of a finished attempt returns its stored answer with no Google
  // call; a repeat of one whose outcome was never recorded answers attempt_unknown (with the presentation's link when
  // Google had already named it) and makes nothing. A failure before any request reached Google, or Google refusing
  // the create (4xx), leaves no row, so the same attempt may run again.
  workspaceExportSlides(tenantId: string, userId: string, redirectUri: string, plan: SlidesExportPlan,
    attempt: { key: string; hash: string }): Promise<WorkspaceOperationResult<SlidesExportReceipt>> {
    const scope = [tenantId, userId, attempt.key] as const;
    return this.operate<SlidesExportReceipt>(tenantId, userId, redirectUri, async workspace => {
      const row = this.sql.rows(`SELECT request_hash, presentation_id, answer FROM slides_export_requests
        WHERE tenant_id = ? AND user_id = ? AND attempt_key = ?`, ...scope)[0];
      if (row) {
        if (row.request_hash !== attempt.hash) throw new SlidesAttemptRefusal("attempt_conflict");
        if (typeof row.answer === "string") return { value: JSON.parse(row.answer) as SlidesExportReceipt };
        throw new SlidesAttemptRefusal("attempt_unknown", typeof row.presentation_id === "string" ? row.presentation_id : undefined);
      }
      this.sql.run(`INSERT INTO slides_export_requests(tenant_id, user_id, attempt_key, request_hash, presentation_id, answer, held_at)
        VALUES(?,?,?,?,NULL,NULL,?)`, ...scope, attempt.hash, Date.now());
      const reached: { create: boolean; created: string | null } = { create: false, created: null };
      try {
        const receipt = await exportDeckToSlides({ workspace, slides: new GoogleSlidesHttp(this.fetch) }, plan, {
          creating: () => { reached.create = true; },
          created: id => { reached.created = id; this.sql.run(`UPDATE slides_export_requests SET presentation_id = ?
            WHERE tenant_id = ? AND user_id = ? AND attempt_key = ?`, id, ...scope); },
        });
        this.sql.run(`UPDATE slides_export_requests SET answer = ? WHERE tenant_id = ? AND user_id = ? AND attempt_key = ?`,
          JSON.stringify(receipt), ...scope);
        return { value: receipt };
      } catch (fault) {
        // Definite nothing (no request reached Google, or Google refused the create): forget the attempt and say why.
        if (!reached.create || (!reached.created && fault instanceof GoogleApiError && fault.status >= 400 && fault.status < 500)) {
          this.sql.run("DELETE FROM slides_export_requests WHERE tenant_id = ? AND user_id = ? AND attempt_key = ?", ...scope);
          throw fault;
        }
        // Otherwise a presentation may exist (or does, when Google named it): the first answer is already unknown, so the
        // student is never offered a plain retry that would make a second copy.
        throw new SlidesAttemptRefusal("attempt_unknown", reached.created ?? undefined);
      }
    }, fault => fault instanceof SlidesAttemptRefusal ? { status: "refused", code: fault.code,
      ...(fault.presentationId ? { url: `https://docs.google.com/presentation/d/${fault.presentationId}/edit` } : {}) } : null);
  }

  // GW06.2 pickers. Gmail threads and Drive folders go through the live connection (and its scope checks); a picker
  // records no receipt. Recordings are this owner's stored revisions, read from the vault under the owner's prefix.
  async workspacePick(tenantId: string, userId: string, redirectUri: string, request: WorkspacePickRequest): Promise<WorkspaceOperationResult<WorkspacePickValue>> {
    if (request.kind === "recordings") {
      await this.authorize(tenantId, userId);
      if (!this.objects) return { status: "unavailable" };
      const owner = await hashValue(["student-recording-owner", tenantId, userId]);
      const vault = new VaultStore(this.objects), prefix = `student-recording-audio/${owner}/`;
      const revisions = (await this.objects.list(prefix)).map(key => key.slice(prefix.length)).filter(rev => /^[0-9a-f]{64}$/.test(rev));
      const recordings: RecordingChoice[] = [];
      for (const revisionId of revisions.slice(0, 50)) {
        const head = await vault.readHead(tenantId, `recordings/${owner}/${revisionId}`).catch(() => null);
        const data = head?.data as { totalSeconds?: unknown; byteSize?: unknown } | undefined;
        recordings.push({ revisionId, recordedAt: typeof head?.observedAt === "string" ? head.observedAt : null,
          seconds: typeof data?.totalSeconds === "number" ? data.totalSeconds : null, bytes: typeof data?.byteSize === "number" ? data.byteSize : null });
      }
      recordings.sort((a, b) => (b.recordedAt ?? "").localeCompare(a.recordedAt ?? ""));
      return { status: "ok", value: { kind: "recordings", recordings } };
    }
    return this.operate<WorkspacePickValue>(tenantId, userId, redirectUri, async workspace => {
      if (request.kind === "threads") {
        const { accessToken } = await workspace.leaseAccessToken("gmail-read");
        return { value: { kind: "threads" as const, threads: await new GmailHttp(this.fetch).listRecentThreads(accessToken, 10) } };
      }
      const { accessToken } = await workspace.leaseAccessToken("drive");
      const drive = new GoogleDriveHttp(this.fetch);
      const folders = await drive.listAppFolders(accessToken);
      // Creating is idempotent by name: an app folder that already exists is returned instead of a duplicate.
      if (request.kind === "create-folder" && !folders.some(f => f.name === APP_FOLDER_NAME))
        folders.unshift(await drive.createAppFolder(accessToken, APP_FOLDER_NAME));
      return { value: { kind: "folders" as const, folders } };
    });
  }
}

class CitationRefusal extends Error {}
class SlidesAttemptRefusal extends Error {
  constructor(readonly code: "attempt_conflict" | "attempt_unknown", readonly presentationId?: string) { super(code); }
}
