import { randomBytes } from "node:crypto";
import type {
  DraftRemoteVerification, DraftSourceCitation, GmailDraftMessage, GmailDraftPort,
  ProfessorDraft, ProfessorDraftReadback, ProfessorDraftRevision,
} from "../../contracts/src/gmail-drafts.js";
import { hashValue } from "../../core/src/collection.js";
import type { SqlPort } from "../../vault/src/sql.js";
import type { WorkspaceConnectionService } from "./workspace-connection.js";

// Professor email drafts (unit GW04). Design source:
// ASTRA_ROUND3_DELTA §6.1 (GW04), contract in
// contracts/gmail-drafts.ts. The service is bound to one
// (tenant, user) at construction and draws its access token only
// from GW01's leaseAccessToken("gmail-drafts") — no other token
// surface. GW01's refusals (no connection, scope not granted,
// revoked) propagate before any Gmail call.
//
// The exposed surface is draft operations only, because the port is:
// GmailDraftPort has create/get/update/delete for drafts and no
// send-shaped method, so this service cannot dispatch a message no
// matter what its callers ask. The user reviews every draft in Gmail
// and sends it independently. (The leased token's gmail.compose
// scope is broader than drafts at the token level — that residual
// breadth is recorded in the contract and never widens this surface.)
//
// Every draft is recorded locally, bound to the sha256 hash of its
// exact content (recipients, subject, body, thread) and its
// recipient set. Revisions are immutable: an edit appends a new
// bound revision and updates the same remote draft, so the history
// shows exactly what was bound at each step. Regeneration creates a
// fresh draft linked to its source and leaves the source untouched.
// Discard deletes the remote draft and closes the record terminally.

export type GmailDraftRefusalCode =
  | "empty_recipients" // a draft must name at least one real recipient to be bound
  | "draft_not_found" // no draft under this key for this tenant/user
  | "draft_discarded"; // the draft is closed; its record is terminal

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
}

export interface EditDraftInput {
  to: readonly string[];
  subject: string;
  body: string;
  citedSources?: readonly DraftSourceCitation[];
}

export type DiscardDraftOutput =
  | { status: "discarded"; draft: ProfessorDraft }
  | { status: "absent" };

// The content binding: the hash of exactly what is written remotely,
// over the canonical fields in a fixed order. Verification recomputes
// it from the remote draft, so the binding is checkable, not trusted.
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
    sql.run(`CREATE TABLE IF NOT EXISTS gmail_draft_revisions (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, draft_key TEXT NOT NULL,
      revision INTEGER NOT NULL, metadata TEXT NOT NULL,
      PRIMARY KEY (tenant_id, user_id, draft_key, revision))`);
  }

  // Creates one remote draft and records its first bound revision.
  // The recipient check runs before the lease: a draft that names
  // nobody cannot be bound, and refusing it must not spend a token
  // lease or a Gmail call.
  async createDraft(input: CreateDraftInput): Promise<ProfessorDraft> {
    this.assertRecipients(input.to);
    const message: GmailDraftMessage = {
      to: [...input.to], subject: input.subject, body: input.body,
      threadId: input.threadId ?? null,
    };
    return this.writeNewDraft(message, input.citedSources ?? [], null, "create");
  }

  // Replaces the draft's content with a new bound revision. The
  // thread is part of the draft's identity and does not change; the
  // remote draft is updated in place, so its Gmail ID is stable
  // across revisions. The earlier revisions stay exactly as bound.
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

  // Produces a fresh draft from new content, linked to the source it
  // replaces. The source draft — local record and remote draft
  // alike — is left untouched; discarding it remains the user's own
  // separate act. The thread carries over: the regenerated draft
  // still answers the same conversation.
  async regenerateDraft(draftKey: string, input: EditDraftInput): Promise<ProfessorDraft> {
    const source = this.mustLoadActive(draftKey);
    this.assertRecipients(input.to);
    const message: GmailDraftMessage = {
      to: [...input.to], subject: input.subject, body: input.body, threadId: source.threadId,
    };
    return this.writeNewDraft(message, input.citedSources ?? source.citedSources,
      draftKey, "regenerate");
  }

  // Discards a draft: the remote draft is deleted through the port
  // and the local record closes as discarded — terminal for edit,
  // regenerate and verify. Repeating a discard reports "absent"
  // (the draft is already gone), while a key that never existed is
  // a refusal, so a typo cannot masquerade as a completed discard.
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

  // The full local truth for one draft: head record plus every bound
  // revision in order. Local only — no lease, no Gmail call.
  readback(draftKey: string): ProfessorDraftReadback {
    const draft = this.loadHead(draftKey);
    if (!draft)
      throw new GmailDraftRefusal("draft_not_found", `no draft ${draftKey} for this tenant/user`);
    return { draft, revisions: this.loadRevisions(draftKey) };
  }

  listDrafts(): readonly ProfessorDraft[] {
    const drafts = this.sql.rows(
      "SELECT metadata FROM gmail_drafts WHERE tenant_id = ? AND user_id = ?",
      this.tenantId, this.userId).map(r => JSON.parse(String(r.metadata)) as ProfessorDraft);
    return drafts.sort((a, b) =>
      (a.createdAt - b.createdAt) || (a.draftKey < b.draftKey ? -1 : a.draftKey > b.draftKey ? 1 : 0));
  }

  // Reads the remote draft back through the port and recomputes its
  // content hash: the exact-draft readback. Divergence (the user
  // edited the draft inside Gmail) and absence (deleted there) are
  // reported as facts, never silently reconciled.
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

  // Shared creation path for create and regenerate: lease, write the
  // remote draft, then record revision 1 and the head bound to the
  // exact content hash and the Gmail-assigned draft ID.
  private async writeNewDraft(message: GmailDraftMessage,
    citedSources: readonly DraftSourceCitation[], regeneratedFrom: string | null,
    action: "create" | "regenerate"): Promise<ProfessorDraft> {
    const lease = await this.deps.workspace.leaseAccessToken("gmail-drafts");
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
