import { randomBytes } from "node:crypto";
import type {
  DraftRemoteVerification, DraftSourceCitation, GmailDraftMessage, GmailDraftPort,
  ProfessorDraft, ProfessorDraftReadback, ProfessorDraftRevision,
} from "../../contracts/src/gmail-drafts.js";
import { hashValue } from "../../core/src/collection.js";
import { GoogleApiError } from "./google-http.js";
import type { SqlPort } from "../../vault/src/sql.js";
import type { WorkspaceConnectionService } from "./workspace-connection.js";

export type GmailDraftRefusalCode =
  | "empty_recipients"
  | "draft_not_found"
  | "draft_discarded"
  | "request_key_reused" // U67: the key already names a request for different content
  | "draft_in_progress"; // U67: the key's first request has not answered yet (or its answer was lost)

export class GmailDraftRefusal extends Error {
  constructor(public readonly code: GmailDraftRefusalCode, message: string) {
    super(message);
  }
}

export interface GmailDraftDeps {
  workspace: WorkspaceConnectionService;
  gmail: GmailDraftPort;
  now?: () => number;
}

export interface CreateDraftInput {
  to: readonly string[];
  subject: string;
  body: string;
  threadId?: string | null;
  citedSources?: readonly DraftSourceCitation[];
  /** U67: one key per draft request. A retry with the same key returns the first draft and creates none. */
  requestKey?: string;
}

// A held key whose first request never recorded an answer frees only after this long: far past any client
// timeout, so a lost answer is retried as "in progress" (no second draft) rather than as a fresh create.
const REQUEST_HOLD_MS = 5 * 60_000;

export interface EditDraftInput {
  to: readonly string[];
  subject: string;
  body: string;
  citedSources?: readonly DraftSourceCitation[];
}

export type DiscardDraftOutput =
  | { status: "discarded"; draft: ProfessorDraft }
  | { status: "absent" };

function contentHashOf(message: GmailDraftMessage): Promise<string> {
  return hashValue([message.to, message.subject, message.body, message.threadId]);
}

export class ProfessorDraftService {
  private readonly now: () => number;

  constructor(
    private readonly tenantId: string,
    private readonly userId: string,
    private readonly sql: SqlPort,
    private readonly deps: GmailDraftDeps,
  ) {
    this.now = deps.now ?? Date.now;
    sql.run(`CREATE TABLE IF NOT EXISTS gmail_drafts (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, draft_key TEXT NOT NULL,
      metadata TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, draft_key))`);
    sql.run(`CREATE TABLE IF NOT EXISTS gmail_draft_requests (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, request_key TEXT NOT NULL, request_hash TEXT NOT NULL,
      draft_key TEXT, held_at INTEGER NOT NULL, PRIMARY KEY (tenant_id, user_id, request_key))`);
    sql.run(`CREATE TABLE IF NOT EXISTS gmail_draft_revisions (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, draft_key TEXT NOT NULL,
      revision INTEGER NOT NULL, metadata TEXT NOT NULL,
      PRIMARY KEY (tenant_id, user_id, draft_key, revision))`);
  }

  async createDraft(input: CreateDraftInput): Promise<ProfessorDraft> {
    this.assertRecipients(input.to);
    const message: GmailDraftMessage = {
      to: [...input.to], subject: input.subject, body: input.body,
      threadId: input.threadId ?? null,
    };
    const cited = input.citedSources ?? [];
    if (input.requestKey === undefined) return this.writeNewDraft(message, cited, null, "create");
    return this.createOnce(input.requestKey, message, cited);
  }

  // U67: the key is checked and held in one synchronous step (no await between), so two concurrent requests with
  // one key cannot both reach Gmail. The hold is freed only when nothing can exist at Gmail: the failure came
  // before the create call, or Google answered it with a 4xx. Any other fault may have created the draft.
  private async createOnce(requestKey: string, message: GmailDraftMessage,
    cited: readonly DraftSourceCitation[]): Promise<ProfessorDraft> {
    const requestHash = await hashValue([message.to, message.subject, message.body, message.threadId, cited]);
    const scope = [this.tenantId, this.userId, requestKey] as const;
    const held = this.sql.rows(`SELECT request_hash, draft_key, held_at FROM gmail_draft_requests
      WHERE tenant_id = ? AND user_id = ? AND request_key = ?`, ...scope)[0];
    if (held) {
      if (String(held.request_hash) !== requestHash)
        throw new GmailDraftRefusal("request_key_reused", "this request key was used for a different draft");
      const first = held.draft_key === null ? null : this.loadHead(String(held.draft_key));
      if (first) return first;
      if (this.now() - Number(held.held_at) < REQUEST_HOLD_MS)
        throw new GmailDraftRefusal("draft_in_progress", "the first request with this key has not answered yet");
    }
    this.sql.run(`INSERT INTO gmail_draft_requests(tenant_id, user_id, request_key, request_hash, draft_key, held_at)
      VALUES(?,?,?,?,NULL,?) ON CONFLICT(tenant_id, user_id, request_key)
      DO UPDATE SET draft_key = NULL, held_at = excluded.held_at`, ...scope, requestHash, this.now());
    const reached = { gmail: false };
    try {
      const draft = await this.writeNewDraft(message, cited, null, "create", reached);
      this.sql.run(`UPDATE gmail_draft_requests SET draft_key = ? WHERE tenant_id = ? AND user_id = ? AND request_key = ?`,
        draft.draftKey, ...scope);
      return draft;
    } catch (fault) {
      if (!reached.gmail || (fault instanceof GoogleApiError && fault.status >= 400 && fault.status < 500))
        this.sql.run("DELETE FROM gmail_draft_requests WHERE tenant_id = ? AND user_id = ? AND request_key = ?", ...scope);
      throw fault;
    }
  }

  async editDraft(draftKey: string, input: EditDraftInput): Promise<ProfessorDraft> {
    const head = this.mustLoadActive(draftKey);
    this.assertRecipients(input.to);
    const message: GmailDraftMessage = {
      to: [...input.to], subject: input.subject, body: input.body, threadId: head.threadId,
    };
    const lease = await this.deps.workspace.leaseAccessToken("gmail-drafts");
    await this.deps.gmail.updateDraft(lease.accessToken, head.remoteDraftId, message);
    const bodyHash = await contentHashOf(message);
    const revision: ProfessorDraftRevision = {
      draftKey, revision: head.revision + 1, remoteDraftId: head.remoteDraftId,
      to: message.to, subject: message.subject, bodyHash, threadId: head.threadId,
      citedSources: input.citedSources ?? head.citedSources, action: "edit",
      createdAt: this.now(),
    };
    this.saveRevision(revision);
    return this.saveHead({
      ...head, revision: revision.revision, to: message.to, subject: message.subject,
      bodyHash, citedSources: revision.citedSources, updatedAt: this.now(),
    });
  }

  async regenerateDraft(draftKey: string, input: EditDraftInput): Promise<ProfessorDraft> {
    const source = this.mustLoadActive(draftKey);
    this.assertRecipients(input.to);
    const message: GmailDraftMessage = {
      to: [...input.to], subject: input.subject, body: input.body, threadId: source.threadId,
    };
    return this.writeNewDraft(message, input.citedSources ?? source.citedSources,
      draftKey, "regenerate");
  }

  async discardDraft(draftKey: string): Promise<DiscardDraftOutput> {
    const head = this.loadHead(draftKey);
    if (!head)
      throw new GmailDraftRefusal("draft_not_found", `no draft ${draftKey} for this tenant/user`);
    if (head.status === "discarded") return { status: "absent" };
    const lease = await this.deps.workspace.leaseAccessToken("gmail-drafts");
    await this.deps.gmail.deleteDraft(lease.accessToken, head.remoteDraftId);
    const closed = this.saveHead({ ...head, status: "discarded", updatedAt: this.now() });
    return { status: "discarded", draft: closed };
  }

  readback(draftKey: string): ProfessorDraftReadback {
    const draft = this.loadHead(draftKey);
    if (!draft)
      throw new GmailDraftRefusal("draft_not_found", `no draft ${draftKey} for this tenant/user`);
    return { draft, revisions: this.loadRevisions(draftKey) };
  }

  /** U80: the active draft this request key created, or null (never created, still in flight, or discarded). Read-only. */
  requestedDraft(requestKey: string): ProfessorDraft | null {
    const row = this.sql.rows(`SELECT draft_key FROM gmail_draft_requests WHERE tenant_id = ? AND user_id = ? AND request_key = ?`,
      this.tenantId, this.userId, requestKey)[0];
    const draft = row?.draft_key == null ? null : this.loadHead(String(row.draft_key));
    return draft?.status === "active" ? draft : null;
  }

  listDrafts(): readonly ProfessorDraft[] {
    const drafts = this.sql.rows(
      "SELECT metadata FROM gmail_drafts WHERE tenant_id = ? AND user_id = ?",
      this.tenantId, this.userId).map(r => JSON.parse(String(r.metadata)) as ProfessorDraft);
    return drafts.sort((a, b) =>
      (a.createdAt - b.createdAt) || (a.draftKey < b.draftKey ? -1 : a.draftKey > b.draftKey ? 1 : 0));
  }

  async verifyDraft(draftKey: string): Promise<DraftRemoteVerification> {
    const head = this.mustLoadActive(draftKey);
    const lease = await this.deps.workspace.leaseAccessToken("gmail-drafts");
    const remote = await this.deps.gmail.getDraft(lease.accessToken, head.remoteDraftId);
    if (!remote)
      return { draftKey, present: false, matches: false, boundHash: head.bodyHash, remoteHash: null };
    const remoteHash = await contentHashOf(remote);
    return {
      draftKey, present: true, matches: remoteHash === head.bodyHash,
      boundHash: head.bodyHash, remoteHash,
    };
  }

  private async writeNewDraft(message: GmailDraftMessage,
    citedSources: readonly DraftSourceCitation[], regeneratedFrom: string | null,
    action: "create" | "regenerate", reached?: { gmail: boolean }): Promise<ProfessorDraft> {
    const lease = await this.deps.workspace.leaseAccessToken("gmail-drafts");
    if (reached) reached.gmail = true;
    const remote = await this.deps.gmail.createDraft(lease.accessToken, message);
    const bodyHash = await contentHashOf(message);
    const draftKey = randomBytes(16).toString("hex");
    const now = this.now();
    const revision: ProfessorDraftRevision = {
      draftKey, revision: 1, remoteDraftId: remote.draftId,
      to: message.to, subject: message.subject, bodyHash, threadId: message.threadId,
      citedSources, action, createdAt: now,
    };
    this.saveRevision(revision);
    return this.saveHead({
      draftKey, remoteDraftId: remote.draftId, revision: 1,
      to: message.to, subject: message.subject, bodyHash, threadId: message.threadId,
      citedSources, status: "active", regeneratedFrom, createdAt: now, updatedAt: now,
    });
  }

  private assertRecipients(to: readonly string[]): void {
    if (!to.length || to.some(a => a.trim() === ""))
      throw new GmailDraftRefusal("empty_recipients",
        "a draft must name at least one non-blank recipient to be bound");
  }

  private mustLoadActive(draftKey: string): ProfessorDraft {
    const head = this.loadHead(draftKey);
    if (!head)
      throw new GmailDraftRefusal("draft_not_found", `no draft ${draftKey} for this tenant/user`);
    if (head.status === "discarded")
      throw new GmailDraftRefusal("draft_discarded", `draft ${draftKey} has been discarded; its record is terminal`);
    return head;
  }

  private loadHead(draftKey: string): ProfessorDraft | null {
    const rows = this.sql.rows(
      "SELECT metadata FROM gmail_drafts WHERE tenant_id = ? AND user_id = ? AND draft_key = ?",
      this.tenantId, this.userId, draftKey);
    return rows.length ? JSON.parse(String(rows[0]!.metadata)) as ProfessorDraft : null;
  }

  private saveHead(draft: ProfessorDraft): ProfessorDraft {
    this.sql.run(`INSERT INTO gmail_drafts(tenant_id, user_id, draft_key, metadata) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, draft_key) DO UPDATE SET metadata = excluded.metadata`,
      this.tenantId, this.userId, draft.draftKey, JSON.stringify(draft));
    return draft;
  }

  private loadRevisions(draftKey: string): ProfessorDraftRevision[] {
    return this.sql.rows(
      "SELECT metadata FROM gmail_draft_revisions WHERE tenant_id = ? AND user_id = ? AND draft_key = ? ORDER BY revision",
      this.tenantId, this.userId, draftKey)
      .map(r => JSON.parse(String(r.metadata)) as ProfessorDraftRevision);
  }

  private saveRevision(revision: ProfessorDraftRevision): void {
    this.sql.run(`INSERT INTO gmail_draft_revisions(tenant_id, user_id, draft_key, revision, metadata) VALUES(?,?,?,?,?)
      ON CONFLICT(tenant_id, user_id, draft_key, revision) DO UPDATE SET metadata = excluded.metadata`,
      this.tenantId, this.userId, revision.draftKey, revision.revision, JSON.stringify(revision));
  }
}
