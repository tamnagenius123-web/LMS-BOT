import { z } from "zod";
import type { ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import { browserRefSchema as id } from "../../../packages/contracts/src/browser.js";
import type { AuditPort, AuthContext } from "../../../packages/contracts/src/gateway.js";
import { assertProposalDecision, MAX_PENDING_PROPOSALS, type EpisodeRef, type LearnerDeletionRecord, type LearnerEntryData, type LearnerEntryKind, type LearnerScope,
  type MemoryProposal } from "../../../packages/contracts/src/learner-memory.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { MemoryReviewItem, MemoryReviewPage } from "../../../packages/contracts/src/memory-review.js";
import { studentNotebookPinSchema } from "../../../packages/contracts/src/student-notebooks.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue, revisionIdOf } from "../../../packages/core/src/collection.js";
import { LearnerMemoryStore, StaleLearnerRevision, type SweepLearnerCopies } from "../../../packages/vault/src/learner-memory/store.js";
import { LearnerDependentCopies } from "../../../packages/vault/src/learner-memory/dependent-copies.js";
import { materializeReadableProjection, projectionKindFor, projectionPaths, type ProjectionGeneration } from "../../../packages/vault/src/learner-memory/projections.js";
import { LearnerGraphProjection } from "../../../packages/vault/src/learner-memory/graph-projection.js";
import type { SqlPort } from "../../../packages/vault/src/sql.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayAccessStudentMemory, mayManageOwnStudentMemory } from "./student-connection.js";
import type { EpisodeIntent, EpisodeReply } from "./episode-history.js";
import type { EpisodicMemoryStore } from "../../../packages/vault/src/learner-memory/episodes.js";
import { readMemoryOriginal, type MemoryOriginalEnv } from "./memory-original.js";

const common = { requestId: id, operationId: id }, target = { artifactId: id, revisionId: id, contentHash: id };
const statement = z.string().trim().min(1).max(512);
const inputSchema = z.discriminatedUnion("action", [
  z.strictObject({ requestId: id, action: z.literal("read-projection"), kind: z.enum(["user", "memory"]) }),
  z.strictObject({ ...common, action: z.literal("propose"), sessionId: id, turnRevision: id }),
  z.strictObject({ ...common, action: z.literal("read") }),
  z.strictObject({ ...common, ...target, action: z.literal("read-evidence") }),
  z.strictObject({ ...common, ...target, action: z.literal("read-original"),
    source: studentNotebookPinSchema }),
  z.strictObject({ ...common, action: z.literal("delete"), deletionId: id, artifactId: id, includeEpisodes: z.boolean() }),
  z.strictObject({ ...common, action: z.literal("cancel-generation") }),
  z.strictObject({ ...common, ...target, action: z.enum(["keep", "not-now", "dont-remember"]) }),
  z.strictObject({ ...common, ...target, action: z.literal("edit-and-keep"), statement }),
  z.strictObject({ ...common, ...target, action: z.literal("edit-confirmed"), statement }),
]);
type Input = z.infer<typeof inputSchema>;
type Owner = Pick<AuthContext, "tenantId" | "userId">;
type Reply = { status: number; state?: string; operationId?: string; card?: MemoryProposal; ref?: ArtifactRef;
  path?: string; projection?: ProjectionGeneration; episode?: { text: string }; scope?: LearnerScope };
interface EpisodeSignal extends Owner {
  episode: EpisodeRef; evidence: EvidenceRef; summary: string; scope: LearnerScope;
  entryKind: Exclude<LearnerEntryKind, "tuning_overlay">; expiresAt?: string | null;
}
interface EpisodeSource extends Partial<Pick<EpisodicMemoryStore, "search" | "discoverBlocks" | "capture" | "erase" | "readEpisodeByKey" | "fenceKnownEpisode" | "bindErasureTarget" | "eraseBoundEpisode">> {
  readEpisode(owner: Owner, sessionId: string, turnRevision: string): Promise<EpisodeSignal | null>;
}
const suggestion = z.strictObject({ statement, reason: z.string().trim().min(1).max(320) });
const time = () => new Date().toISOString();
const forgotten: Reply = { status: 410, state: "deleted" };
const entryIdOf = async (tenantId: string, userId: string, operationId: string) =>
  "memory-" + await hashValue([tenantId, userId, operationId]);

/** Per-owner proposal journal. The model can suggest wording. Only a verified user decision can publish it. */
export class MemoryBroker {
  private readonly restored = new Map<string, Promise<void>>();
  private readonly copies: LearnerDependentCopies;
  private readonly edges: LearnerGraphProjection;

  constructor(private sql: SqlPort, private entries: LearnerMemoryStore, private episodes: EpisodeSource,
    private model: ModelPort, private now: () => string = time, private sweepDependencies?: SweepLearnerCopies,
    private turnSource?: { readPermittedTurn(owner: Owner, ref: EpisodeRef): Promise<unknown | null> }) {
    this.copies = new LearnerDependentCopies(sql);
    this.edges = new LearnerGraphProjection(sql);
    sql.run(`CREATE TABLE IF NOT EXISTS memory_proposals (
      tenant TEXT, user TEXT, op TEXT, episode_key TEXT NOT NULL, phase TEXT NOT NULL, proposal TEXT, expires_ms REAL,
      decision_hash TEXT, decided_at TEXT, result TEXT, PRIMARY KEY(tenant,user,op))`);
    sql.run(`CREATE TABLE IF NOT EXISTS memory_edit_times (
      tenant TEXT, user TEXT, op TEXT, revision TEXT, confirmed_at TEXT NOT NULL, PRIMARY KEY(tenant,user,op,revision))`);
  }

  private async sweepCopies(record: Readonly<LearnerDeletionRecord>): Promise<void> {
    this.copies.erase(record);
    this.edges.removeEdgesForEntry(record.tenantId, record.entryId);
    let episodeErased = record.includeEpisodes && await this.episodes.eraseBoundEpisode?.(record.tenantId, record.entryId);
    // Earlier SQLite backups may predate the artifact's publication. The stable
    // operation-derived ID still identifies its generating or pending journal row.
    const rows = this.sql.rows("SELECT user,op,episode_key FROM memory_proposals WHERE tenant=? AND (phase='deleted' OR result IS NULL OR json_extract(result,'$.ref.artifactId')=?)",
      record.tenantId, record.entryId);
    for (const row of rows) {
      const user = String(row.user), op = String(row.op);
      if (await entryIdOf(record.tenantId, user, op) !== record.entryId) continue;
      if (record.includeEpisodes && !episodeErased && this.episodes.fenceKnownEpisode) {
        await this.episodes.fenceKnownEpisode({ tenantId: record.tenantId, userId: user }, String(row.episode_key));
        episodeErased = true;
      }
      this.sql.run("DELETE FROM memory_edit_times WHERE tenant=? AND user=? AND op=?", record.tenantId, user, op);
      this.sql.run("UPDATE memory_proposals SET phase='deleted',proposal=NULL,result=?,decision_hash=NULL,expires_ms=NULL WHERE tenant=? AND user=? AND op=?",
        JSON.stringify(forgotten), record.tenantId, user, op);
    }
    if (this.sweepDependencies) await this.sweepDependencies(record);
    else if (!this.episodes.fenceKnownEpisode || (record.includeEpisodes && record.status === "pending" && !episodeErased))
      throw new Error("learner copy cleanup unavailable");
  }

  /** An application restore opens a fresh broker before serving the restored SQLite state. */
  private beforeServing(tenantId: string): Promise<void> {
    const existing = this.restored.get(tenantId);
    if (existing) return existing;
    const restore = this.entries.reconcileDeletions(tenantId, r => this.sweepCopies(r)).catch(error => {
      this.restored.delete(tenantId);
      throw error;
    });
    this.restored.set(tenantId, restore);
    return restore;
  }

  async history(owner: Owner, input: EpisodeIntent): Promise<EpisodeReply> {
    await this.beforeServing(owner.tenantId);
    if (input.action === "search")
      return this.episodes.search ? { status: 200, episodes: await this.episodes.search(owner, input.scope, input.query, input.limit) } : { status: 503 };
    if (input.action === "erase") {
      if (!this.episodes.erase) return { status: 503 };
      return await this.episodes.erase(owner, input.sessionId, input.turnRevision) ? { status: 200, state: "deleted" } : { status: 404 };
    }
    if (!this.turnSource || !this.episodes.capture) return { status: 503 };
    const ref = { tenantId: owner.tenantId, sessionId: input.sessionId, turnRevision: input.turnRevision };
    const turn = await this.turnSource.readPermittedTurn(owner, ref);
    if (!turn) return { status: 404 };
    return await this.episodes.capture(owner, turn, ref) === "retained" ? { status: 200, state: "retained" } : { status: 404 };
  }

  async discoverBlocks(owner: Owner, scope: LearnerScope, query: string, limit: number) {
    await this.beforeServing(owner.tenantId);
    if (!this.episodes.discoverBlocks) throw new Error("episode block index unavailable");
    return this.episodes.discoverBlocks(owner, scope, query, limit);
  }

  async review(owner: Owner, after: string): Promise<MemoryReviewPage> {
    await this.beforeServing(owner.tenantId);
    const rows = this.sql.rows(`SELECT op FROM memory_proposals WHERE tenant=? AND user=? AND op>?
      AND phase IN ('pending','keep','edit-and-keep') ORDER BY op LIMIT 21`, owner.tenantId, owner.userId, after);
    const items: MemoryReviewItem[] = [];
    for (const row of rows.slice(0, 20)) {
      const operationId = String(row.op);
      const artifactId = await entryIdOf(owner.tenantId, owner.userId, operationId);
      const entry = await this.entries.readCurrentEntry(owner.tenantId, artifactId);
      if (!entry) continue;
      const stored = this.sql.rows("SELECT phase,proposal FROM memory_proposals WHERE tenant=? AND user=? AND op=?",
        owner.tenantId, owner.userId, operationId)[0];
      const state = entry.data.lifecycle;
      let proposal: MemoryProposal | null = null;
      if (state === "proposed" && stored?.phase === "pending" && stored.proposal) {
        proposal = JSON.parse(String(stored.proposal)) as MemoryProposal;
        if (proposal.candidate.revisionId !== entry.revisionId || proposal.candidate.contentHash !== entry.contentHash
          || (proposal.expiresAt !== null && Date.parse(proposal.expiresAt) <= Date.parse(this.now()))) continue;
      } else if (!stored || (stored.phase !== "keep" && stored.phase !== "edit-and-keep")) continue;
      else if (state === "confirmed" && entry.data.confirmation?.userId !== owner.userId) continue;
      else if (state !== "confirmed" && state !== "active_derived" && state !== "contested") continue;
      items.push({ operationId, artifactId, revisionId: entry.revisionId, contentHash: entry.contentHash, state,
        ...(state === "confirmed" ? { updatedAt: entry.observedAt } : {}),
        statement: entry.data.statement, scope: entry.data.scope, reason: proposal?.reason ?? null,
        expiresAt: proposal?.expiresAt ?? null, evidence: entry.evidenceRefs.map(({ artifactId, revisionId, anchor }) =>
          ({ artifactId, revisionId, anchor })) });
    }
    // Another decision, expiry, or deletion can land while later entries are read.
    const heads = await Promise.all(items.map(item => this.entries.readCurrentEntry(owner.tenantId, item.artifactId)));
    const deletions = new Set((await this.entries.listDeletions(owner.tenantId)).map(row => row.entryId));
    const now = Date.parse(this.now());
    const visible = items.filter((item, index) => {
      if (heads[index]?.revisionId !== item.revisionId || deletions.has(item.artifactId)
        || (item.expiresAt && Date.parse(item.expiresAt) <= now)) return false;
      const phase = this.sql.rows("SELECT phase FROM memory_proposals WHERE tenant=? AND user=? AND op=?",
        owner.tenantId, owner.userId, item.operationId)[0]?.phase;
      return item.state === "proposed" ? phase === "pending" : phase === "keep" || phase === "edit-and-keep";
    });
    return { items: visible, next: rows.length > 20 ? String(rows[19]!.op) : null };
  }

  async handle(owner: Owner, input: Input): Promise<Reply> {
    const { tenantId, userId } = owner;
    await this.beforeServing(tenantId);
    if (input.action === "read-projection")
      return { status: 200, path: projectionPaths[input.kind], projection:
        await materializeReadableProjection(this.entries, this.copies, tenantId, userId, input.kind, this.now) };
    const key = [tenantId, userId, input.operationId];
    const entryId = await entryIdOf(tenantId, userId, input.operationId);
    const row = () => this.sql.rows("SELECT * FROM memory_proposals WHERE tenant=? AND user=? AND op=?", ...key)[0];
    const deletion = await this.entries.deletionFor(tenantId, entryId);
    if (input.action === "delete") {
      if (input.artifactId !== entryId || (!row() && !deletion)) return { status: 404 };
      const operationId = await hashValue(["learner-deletion", tenantId, userId, input.deletionId]);
      const used = (await this.entries.listDeletions(tenantId)).find(r => r.operationId === operationId);
      if (used && (used.entryId !== entryId || used.includeEpisodes !== input.includeEpisodes))
        return { status: 409 };
      if (!used && deletion) return { status: 409 };
      if (!used && !(await this.entries.readCurrentEntry(tenantId, entryId)))
        return { status: (await this.entries.deletionFor(tenantId, entryId)) ? 409 : 404 };
      try {
        const journal = row();
        if (input.includeEpisodes && journal && this.episodes.bindErasureTarget)
          await this.episodes.bindErasureTarget(owner, input.operationId, String(journal.episode_key));
        await this.entries.eraseEntry({ operationId, tenantId, entryId, recordedAt: this.now(),
          includeEpisodes: input.includeEpisodes, status: "pending" }, r => this.sweepCopies(r));
        return { status: 200, state: "deleted" };
      } catch {
        const records = await this.entries.listDeletions(tenantId);
        if (records.some(r => r.operationId === operationId && r.entryId === entryId && r.includeEpisodes === input.includeEpisodes))
          return { status: 503, state: "deletion-pending" };
        if (records.some(r => r.entryId === entryId || r.operationId === operationId)) return { status: 409 };
        throw new Error("learner deletion unavailable");
      }
    }
    if (deletion) return deletion.status === "complete" ? forgotten : { status: 410, state: "deletion-pending" };
    if (input.action === "read-evidence" || input.action === "read-original") {
      const journal = row();
      if (input.artifactId !== entryId || !journal || !["pending", "keep", "edit-and-keep"].includes(String(journal.phase)))
        return { status: 404 };
      const current = await this.entries.readCurrentEntry(tenantId, entryId);
      if (!current) return { status: 404 };
      if (current.revisionId !== input.revisionId || current.contentHash !== input.contentHash) return { status: 409 };
      const lifecycle = current.data.lifecycle;
      if (journal.phase === "pending" ? lifecycle !== "proposed"
        : !(lifecycle === "active_derived" || lifecycle === "contested" || (lifecycle === "confirmed" && current.data.confirmation?.userId === userId)))
        return { status: 404 };
      if (input.action === "read-original") {
        if (!current.evidenceRefs.some(ref => ref.tenantId === tenantId && ref.artifactId === input.source.artifactId
          && ref.revisionId === input.source.revisionId)) return { status: 404 };
        if (await this.entries.deletionFor(tenantId, entryId)) return { status: 410 };
        const live = row();
        if (!live || live.phase !== journal.phase || (live.phase === "pending" && live.expires_ms != null
          && Number(live.expires_ms) <= Date.parse(this.now()))) return { status: 404 };
        return { status: 200, scope: current.data.scope };
      }
      if (!this.episodes.readEpisodeByKey) return { status: 503 };
      const episodeKey = String(journal.episode_key);
      const source = await this.episodes.readEpisodeByKey(owner, episodeKey);
      if (!source || source.tenantId !== tenantId || source.userId !== userId) return { status: 404 };
      const final = await this.entries.readCurrentEntry(tenantId, entryId);
      if (final?.revisionId !== input.revisionId) return { status: 409 };
      const retained = await this.episodes.readEpisodeByKey(owner, episodeKey);
      if (await this.entries.deletionFor(tenantId, entryId)) return { status: 410 };
      const live = row();
      if (!retained || (retained.expiresAt != null && Date.parse(retained.expiresAt) <= Date.parse(this.now()))
        || retained.tenantId !== tenantId || retained.userId !== userId || retained.evidence.tenantId !== tenantId
        || !final.evidenceRefs.some(ref => ref.artifactId === retained.evidence.artifactId && ref.revisionId === retained.evidence.revisionId
          && JSON.stringify(ref.anchor) === JSON.stringify(retained.evidence.anchor))
        || !live || live.phase !== journal.phase || (live.phase === "pending" && live.expires_ms != null
        && Number(live.expires_ms) <= Date.parse(this.now()))) return { status: 404 };
      return { status: 200, episode: { text: retained.summary } };
    }
    if (input.action === "edit-confirmed") {
      const phase = row()?.phase;
      if (input.artifactId !== entryId || (phase !== "keep" && phase !== "edit-and-keep")) return { status: 404 };
      const current = await this.entries.readCurrentEntry(tenantId, entryId);
      if (!current) return { status: 404 };
      if (current.data.lifecycle !== "confirmed" || current.data.confirmation?.userId !== userId) return { status: 409 };
      const previous = { tenantId, artifactId: entryId, revisionId: input.revisionId };
      const wording = { ...current.data, statement: input.statement, confirmation: null, supersedes: [previous] };
      const contentHash = await hashValue({ previousContentHash: input.contentHash, wording });
      const revisionId = await revisionIdOf(input.revisionId, contentHash);
      // Recover a committed write whose projection or HTTP reply was interrupted.
      if (current.revisionId !== revisionId) {
        if (current.revisionId !== input.revisionId || current.contentHash !== input.contentHash) return { status: 409 };
        // Immutable vault bytes include confirmedAt. Preserve it across an interrupted head commit.
        this.sql.run("INSERT OR IGNORE INTO memory_edit_times VALUES (?,?,?,?,?)", ...key, revisionId, this.now());
        const confirmedAt = String(this.sql.rows("SELECT confirmed_at FROM memory_edit_times WHERE tenant=? AND user=? AND op=? AND revision=?",
          ...key, revisionId)[0]!.confirmed_at);
        const data = { ...wording, confirmation: { userId, confirmedAt, contentHash, revisionId } };
        try {
          await this.entries.publishEntry({ ...current, data, contentHash,
            provenance: { state: "user-confirmed", userId, confirmedAt } }, () => confirmedAt, current.revisionId);
        } catch (error) {
          if (await this.entries.deletionFor(tenantId, entryId)) return forgotten;
          if (!(error instanceof StaleLearnerRevision)) throw error;
          const winner = await this.entries.readCurrentEntry(tenantId, entryId);
          if (winner?.revisionId !== revisionId) {
            this.sql.run("DELETE FROM memory_edit_times WHERE tenant=? AND user=? AND op=? AND revision=?", ...key, revisionId);
            return { status: 409 };
          }
        }
      }
      await materializeReadableProjection(this.entries, this.copies, tenantId, userId, projectionKindFor(current), this.now);
      this.sql.run("DELETE FROM memory_edit_times WHERE tenant=? AND user=? AND op=? AND revision=?", ...key, revisionId);
      return { status: 200, state: "edit-confirmed", ref: { tenantId, artifactId: entryId, revisionId } };
    }
    const isSuppressed = (episode: string) => !!this.sql.rows(
      "SELECT 1 FROM memory_proposals WHERE tenant=? AND user=? AND episode_key=? AND phase IN ('dont-remember','deleted')", tenantId, userId, episode)[0];
    const expired: Reply = { status: 409, state: "expired" };
    const expireDue = () => this.sql.run("UPDATE memory_proposals SET phase='expired',proposal=NULL,result=? WHERE tenant=? AND user=? AND result IS NULL AND decision_hash IS NULL AND expires_ms<=?",
      JSON.stringify(expired), tenantId, userId, Date.parse(this.now()));
    expireDue();
    let stored = row();
    if (input.action === "propose") {
      const episodeKey = await hashValue([input.sessionId, input.turnRevision]);
      if (stored && stored.episode_key !== episodeKey) return { status: 409 };
      if (!stored) {
        const signal = await this.episodes.readEpisode(owner, input.sessionId, input.turnRevision);
        if (!signal || signal.tenantId !== tenantId || signal.userId !== userId || signal.episode.tenantId !== tenantId
          || signal.evidence.tenantId !== tenantId || signal.episode.sessionId !== input.sessionId
          || signal.episode.turnRevision !== input.turnRevision) return { status: 404 };
        if (!signal.summary.trim() || signal.summary.length > 4000 || (signal.expiresAt != null
          && (!Number.isFinite(Date.parse(signal.expiresAt)) || Date.parse(signal.expiresAt) <= Date.parse(this.now()))))
          return { status: 422 };
        // Reserve a single paid generation per pending episode, inside the user's pending-card limit.
        const booking = this.sql.transaction(() => {
          if (row()) return "existing";
          if (isSuppressed(episodeKey)) return "suppressed";
          const pending = this.sql.rows("SELECT op,episode_key FROM memory_proposals WHERE tenant=? AND user=? AND phase IN ('generating','prepared','pending')", tenantId, userId);
          const same = pending.find(item => item.episode_key === episodeKey);
          if (same) return { operationId: String(same.op) };
          if (pending.length >= MAX_PENDING_PROPOSALS) return "pending-limit";
          this.sql.run("INSERT INTO memory_proposals(tenant,user,op,episode_key,phase,expires_ms) VALUES (?,?,?,?,'generating',?)",
            ...key, episodeKey, signal.expiresAt ? Date.parse(signal.expiresAt) : null);
          return "new";
        });
        if (typeof booking === "object") {
          const reply = await this.handle(owner, { action: "read", requestId: input.requestId, operationId: booking.operationId });
          return { ...reply, operationId: booking.operationId };
        }
        if (booking === "suppressed" || booking === "pending-limit") return { status: 409, state: booking };
        if (booking === "new") {
          const result = await this.model.generate({ tenantId, requestId: await hashValue(key), task: "daily-chat",
            effort: "low", instructions: "Suggest one personal learning memory of kind " + signal.entryKind + " from the evidence. Return JSON containing only statement and reason.",
            input: signal.summary, maxOutputTokens: 256 });
          expireDue();
          if (row()?.phase === "expired") return expired;
          let raw: unknown;
          try { raw = JSON.parse(result.text); } catch { raw = null; }
          const parsed = suggestion.safeParse(raw);
          if (!parsed.success) {
            this.sql.run("UPDATE memory_proposals SET phase='invalid' WHERE tenant=? AND user=? AND op=? AND phase='generating'", ...key);
            return row()?.phase === "cancelled" ? { status: 200, state: "cancelled" } : { status: 422 };
          }
          const createdAt = this.now(), artifactId = entryId;
          const data: LearnerEntryData = { entryKind: signal.entryKind, scope: signal.scope, statement: parsed.data.statement,
            epistemicState: "inferred", lifecycle: "proposed", confirmation: null, validFrom: null, validUntil: null,
            evidenceWindow: null, supersedes: [], contradictedBy: [], alternatives: [], sourceStatus: "current" };
          const contentHash = await hashValue(data);
          const proposal: MemoryProposal = { operationId: input.operationId, tenantId, reason: parsed.data.reason,
            episodeRefs: [signal.episode], expiresAt: signal.expiresAt ?? null, createdAt,
            candidate: { tenantId, artifactId, revisionId: await revisionIdOf(null, contentHash), contentHash,
              schemaVersion: "1", kind: "learner-entry", state: "draft", observedAt: createdAt, data,
              inputRefs: [signal.evidence], evidenceRefs: [signal.evidence], provenance: { state: "derived", method: "semantic-proposal" },
              producer: { pluginId: "memory-broker", version: "1", release: "1", runId: input.operationId } } };
          expireDue();
          this.sql.run("UPDATE memory_proposals SET phase='prepared',proposal=? WHERE tenant=? AND user=? AND op=? AND phase='generating'",
            JSON.stringify(proposal), ...key);
        }
        stored = row();
      }
      if (stored?.episode_key !== episodeKey) return { status: 409 };
    }
    if (!stored) return { status: 404 };
    if (input.action === "cancel-generation") {
      const cancelled: Reply = { status: 200, state: "cancelled" };
      this.sql.run("UPDATE memory_proposals SET phase='cancelled',result=? WHERE tenant=? AND user=? AND op=? AND phase='generating'",
        JSON.stringify(cancelled), ...key);
      return row()?.phase === "cancelled" ? cancelled : { status: 409 };
    }
    const edited = input.action === "edit-and-keep" ? input.statement : null;
    const signature = "artifactId" in input ? await hashValue([input.action, tenantId, input.artifactId,
      input.revisionId, input.contentHash, edited]) : null;
    if (stored.result) return signature === null || signature === stored.decision_hash
      ? JSON.parse(String(stored.result)) as Reply : { status: 409 };
    if (isSuppressed(String(stored.episode_key))) return { status: 409 };
    if (!stored.proposal) return stored.phase === "invalid" ? { status: 422 } : { status: 409, state: "generation-unresolved" };
    const proposal: MemoryProposal = JSON.parse(String(stored.proposal));
    const { candidate } = proposal;
    const stale = () => {
      const reply: Reply = { status: 409, state: "stale" };
      this.sql.run("UPDATE memory_proposals SET phase='stale',proposal=NULL,result=? WHERE tenant=? AND user=? AND op=? AND decision_hash IS NULL AND result IS NULL",
        JSON.stringify(reply), ...key);
      return reply;
    };
    if (stored.phase === "prepared") {
      try { await this.entries.publishEntry(candidate, () => proposal.createdAt, null); }
      catch (error) { if (error instanceof StaleLearnerRevision) return stale(); throw error; }
      this.sql.run("UPDATE memory_proposals SET phase='pending' WHERE tenant=? AND user=? AND op=? AND phase='prepared'", ...key);
    }
    if (input.action === "propose" || input.action === "read") {
      const current = await this.entries.readCurrentEntry(tenantId, candidate.artifactId);
      expireDue();
      const result = row()?.result;
      if (result) return JSON.parse(String(result)) as Reply;
      if (current?.revisionId !== candidate.revisionId || current.data.lifecycle !== "proposed") return stale();
      return { status: 200, state: "pending", card: proposal };
    }
    if (input.artifactId !== candidate.artifactId || input.revisionId !== candidate.revisionId
      || input.contentHash !== candidate.contentHash) return { status: 409 };
    if (!stored.decision_hash) {
      const current = await this.entries.readCurrentEntry(tenantId, candidate.artifactId);
      if (current?.revisionId !== candidate.revisionId || current.data.lifecycle !== "proposed") return stale();
      const decidedAt = this.now();
      expireDue();
      this.sql.run("UPDATE memory_proposals SET decision_hash=?,decided_at=? WHERE tenant=? AND user=? AND op=? AND decision_hash IS NULL AND result IS NULL",
        signature, decidedAt, ...key);
      stored = row()!;
    }
    if (stored.decision_hash !== signature) return { status: 409 };
    if (stored.result) return JSON.parse(String(stored.result)) as Reply;
    const decidedAt = String(stored.decided_at);
    const proposed = edited === null ? candidate.data : { ...candidate.data, statement: edited };
    const proposedHash = await hashValue(proposed);
    const revisionId = await revisionIdOf(candidate.revisionId, proposedHash);
    assertProposalDecision(proposal, { operationId: input.operationId, decision: input.action, decidedByUserId: userId,
      candidateContentHash: candidate.contentHash, candidateRevisionId: candidate.revisionId, decidedAt,
      ...(edited === null ? {} : { editedCandidate: { ...candidate, data: proposed, contentHash: proposedHash, revisionId } }),
      ...(input.action === "dont-remember" ? { suppressionKey: String(stored.episode_key) } : {}) });
    const keep = input.action === "keep" || input.action === "edit-and-keep";
    const data: LearnerEntryData = keep ? { ...proposed, epistemicState: "self_report", lifecycle: "confirmed",
      confirmation: { userId, revisionId, contentHash: proposedHash, confirmedAt: decidedAt } }
      : { ...proposed, lifecycle: "archived" };
    try {
      const { ref } = await this.entries.publishEntry({ ...candidate, data, state: keep ? "complete" : candidate.state,
        contentHash: keep ? proposedHash : await hashValue(data),
        provenance: keep ? { state: "user-confirmed", userId, confirmedAt: decidedAt } : candidate.provenance,
      }, () => decidedAt, candidate.revisionId);
      if (keep && data.scope.kind === "user")
        await materializeReadableProjection(this.entries, this.copies, tenantId, userId, projectionKindFor(candidate), this.now);
      const reply: Reply = { status: 200, state: input.action, ref };
      this.sql.run("UPDATE memory_proposals SET phase=?,result=?,proposal=NULL WHERE tenant=? AND user=? AND op=? AND phase!='deleted'",
        input.action, JSON.stringify(reply), ...key);
      return reply;
    } catch (error) {
      if (!(error instanceof StaleLearnerRevision)) throw error;
      const reply: Reply = { status: 409, state: "stale" };
      this.sql.run("UPDATE memory_proposals SET phase='stale',proposal=NULL,result=? WHERE tenant=? AND user=? AND op=? AND decision_hash=? AND result IS NULL",
        JSON.stringify(reply), ...key, signature);
      return JSON.parse(String(row()!.result)) as Reply;
    }
  }
}

export interface MemoryBrokerEnv extends Pick<BrowserAuthEnv, "APP_SESSIONS">, MemoryOriginalEnv {
  MEMORY_BROKER?: Pick<MemoryBroker, "handle"> & Partial<Pick<MemoryBroker, "review" | "history">>;
  MEMORY_AUDIT?: AuditPort;
}

/** DP04.37: every answer of the memory routes, refusals and failures included, is personal and never cached. */
const privateJson = (body: unknown, init: ResponseInit) =>
  Response.json(body, { ...init, headers: { ...init.headers as Record<string, string> | undefined, "cache-control": "private, no-store" } });

export async function handleMemoryProposal(request: Request, env: MemoryBrokerEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin)
    return privateJson({ ok: false }, { status: 403 });
  const token = sessionCookie(request);
  if (!token) return privateJson({ ok: false }, { status: 401 });
  if (!env.APP_SESSIONS) return privateJson({ ok: false }, { status: 503 });
  let auth: Awaited<ReturnType<typeof readAppSession>>;
  try { auth = await readAppSession(token, env.APP_SESSIONS); }
  catch { return privateJson({ ok: false }, { status: 503 }); }
  if (!auth) return privateJson({ ok: false }, { status: 401 });
  if (!mayAccessStudentMemory(auth)) return privateJson({ ok: false }, { status: 403 });
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  const isProjection = url.pathname === "/memory/projections";
  const isEvidence = url.pathname === "/memory/evidence";
  const isStudentDecision = url.pathname === "/api/student/memory/decisions";
  if (!input.success || isProjection !== (input.data.action === "read-projection")
    || isEvidence !== (input.data.action === "read-evidence" || input.data.action === "read-original"))
    return privateJson({ ok: false }, { status: 400 });
  if (isStudentDecision) {
    if (!mayManageOwnStudentMemory(auth)) return privateJson({ ok: false }, { status: 403 });
    if (!["keep", "edit-and-keep", "edit-confirmed", "not-now", "dont-remember", "delete"].includes(input.data.action))
      return privateJson({ ok: false }, { status: 400 });
  }
  const { MEMORY_BROKER: broker, MEMORY_AUDIT: audit } = env;
  if (!broker || !audit) return privateJson({ ok: false }, { status: 503 });
  const actionId = isProjection ? "memory.projection" : isEvidence ? "memory.evidence" : isStudentDecision ? "student.memory-decision" : "memory.proposal";
  const capability = isProjection || isEvidence || isStudentDecision ? "read-source" : "write-internal";
  const result = await dispatchAction(auth, { requestId: "memory:" + input.data.requestId, tenantId: auth.tenantId,
    actionId, pluginId: "memory", resourceRefs: [], input: input.data }, {
    id: actionId, capabilities: [capability], manifest: { id: "memory", version: "1",
      contractVersion: "1", inputs: [isProjection ? "ProjectionIntent" : "ProposalIntent"],
      outputs: [isProjection ? "ProjectionResult" : "ProposalResult"], capabilities: [capability], stages: {} },
    inputTenant: () => auth.tenantId, validateInput: (value): value is Input => value === input.data,
    nonReplayable: true, secretInput: ["statement"], secretResult: ["card", "projection", "episode"],
    execute: async value => {
      // Audit only the authorized access. Resolve the retained text after the audit has committed.
      if (isProjection || isEvidence) return { status: 200 } as Reply;
      if (isStudentDecision) {
        const current = await readAppSession(token, env.APP_SESSIONS!);
        if (!current || current.tenantId !== auth.tenantId || current.userId !== auth.userId
          || !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source"))
          throw new AuthorityChanged();
      }
      return broker.handle({ tenantId: auth.tenantId, userId: auth.userId }, value);
    },
  }, audit, time);
  if (!result.ok) return privateJson({ ok: false, code: result.code }, {
    status: result.code === "permission_denied" ? 403 : result.code === "request_conflict" ? 409 : 503 });
  let output = result.value;
  if (isProjection || isEvidence) {
    const mayDisclose = async () => {
      const current = await readAppSession(token, env.APP_SESSIONS!).catch(() => null);
      return current && current.tenantId === auth.tenantId && current.userId === auth.userId
        && mayAccessStudentMemory(current) && current.enabledCapabilities.includes("read-source");
    };
    if (!await mayDisclose()) return privateJson({ ok: false }, { status: 403 });
    if (input.data.action === "read-original") {
      if (!mayManageOwnStudentMemory(auth)) return privateJson({}, { status: 403 });
      const owner = { tenantId: auth.tenantId, userId: auth.userId };
      const intent = input.data;
      return readMemoryOriginal(env, owner, intent, () => broker.handle(owner, intent), async () => {
        const current = await readAppSession(token, env.APP_SESSIONS!);
        if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId
          || !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source"))
          throw new AuthorityChanged();
      });
    }
    try { output = await broker.handle({ tenantId: auth.tenantId, userId: auth.userId }, input.data); }
    catch { return privateJson({ ok: false }, { status: 503 }); }
    if (!await mayDisclose()) return privateJson({ ok: false }, { status: 403 });
  }
  return privateJson(output, { status: output.status });
}
