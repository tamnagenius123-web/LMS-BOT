import { z } from "zod";
import { browserRefSchema as id } from "../../../contracts/src/browser.js";
import type { AuthContext } from "../../../contracts/src/gateway.js";
import type { EvidenceRef } from "../../../contracts/src/artifacts.js";
import type { EpisodeRef, LearnerScope } from "../../../contracts/src/learner-memory.js";
import { assertEvidenceAnchor, scopeKey } from "../../../contracts/src/sparse-retrieval.js";
import { hashValue } from "../../../core/src/collection.js";
import type { ObjectStorePort } from "../object-store.js";
import type { SqlPort } from "../sql.js";
import { SparseEpisodeIndex } from "./sparse-episode-index.js";

export const EPISODE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_EPISODES = 10_000;
const queryTerms = (query: string) => query.normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
export const episodeQuerySchema = z.string().trim().min(1).max(128).refine(query => {
  const count = queryTerms(query).length;
  return count >= 1 && count <= 8;
});
export const episodeScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user") }), z.strictObject({ kind: z.literal("course"), courseKey: id }),
  z.strictObject({ kind: z.literal("notebook"), notebookId: id }),
  z.strictObject({ kind: z.literal("concept"), courseKey: id, conceptId: id }),
]);
const anchorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("body") }), z.strictObject({ kind: z.literal("page"), page: z.int() }),
  z.strictObject({ kind: z.literal("span"), start: z.int(), end: z.int() }),
  z.strictObject({ kind: z.literal("time"), startSeconds: z.number(), endSeconds: z.number() }),
]);
const turnSchema = z.strictObject({
  tenantId: id, userId: id, episode: z.strictObject({ tenantId: id, sessionId: id, turnRevision: id }),
  scope: episodeScopeSchema, source: z.enum(["conversation", "feedback"]), permission: z.literal("permitted"),
  recordedAt: z.iso.datetime({ offset: true }), pinned: z.boolean(), text: z.string().trim().min(1).max(4000),
  conceptIds: z.array(id).max(16).optional(), entityIds: z.array(id).max(16).optional(),
  evidence: z.strictObject({ tenantId: id, artifactId: id, revisionId: id, anchor: anchorSchema }),
  entryKind: z.enum(["profile_attribute", "preference", "goal", "saved_note", "concept_hypothesis",
    "misconception_hypothesis", "bridge", "procedural_hint"]).nullable(),
});
type Owner = Pick<AuthContext, "tenantId" | "userId">;
type PermittedTurn = z.infer<typeof turnSchema>;
export interface RetainedEpisode {
  corpus: "episode"; ref: EpisodeRef; scope: LearnerScope; recordedAt: string; text: string;
}

// A trusted conversation/feedback producer supplies the admission and a content-only turn.
// Refuse recognizable embedded credential representations as a second check on that producer.
const credentialText = /(?:\b(?:authorization|proxy-authorization|set-cookie|cookie|password|passwd|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret)\s*["']?\s*[:=]|\bBearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{16,})\b|(?:비밀번호|인증키)\s*[:=])/iu;
const ownerParts = (owner: Owner) => [id.parse(owner.tenantId), id.parse(owner.userId)] as const;
const markerPrefix = (owner: Owner) => "memory/" + encodeURIComponent(owner.tenantId) + "/episode-deletions/" + encodeURIComponent(owner.userId) + "/";
const linkedPath = (tenant: string, entry: string) => "memory/" + encodeURIComponent(id.parse(tenant)) + "/episode-erasure-targets/" + encodeURIComponent(id.parse(entry));
const linkedTarget = z.strictObject({ userId: id, operationId: id, episodeKey: z.string().regex(/^[0-9a-f]{64}$/) });
const episodeKey = (session: string, turn: string) => hashValue([id.parse(session), id.parse(turn)]);

/** Tenant-private episode authority. The FTS row is the sole application copy of the turn text. */
export class EpisodicMemoryStore {
  private readonly blocks: SparseEpisodeIndex;
  constructor(private readonly sql: SqlPort, private readonly objects: ObjectStorePort, private readonly now = Date.now) {
    sql.run(`CREATE TABLE IF NOT EXISTS learner_episodes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tenant TEXT NOT NULL, actor TEXT NOT NULL, ek TEXT NOT NULL,
      session TEXT NOT NULL, turn TEXT NOT NULL, scope TEXT NOT NULL, scope_json TEXT NOT NULL,
      recorded INTEGER NOT NULL, pinned INTEGER NOT NULL, evidence TEXT NOT NULL, entry_kind TEXT, digest TEXT NOT NULL,
      UNIQUE(tenant,actor,ek))`);
    sql.run("CREATE INDEX IF NOT EXISTS learner_episode_age ON learner_episodes(tenant,actor,pinned,recorded,id)");
    sql.run("CREATE VIRTUAL TABLE IF NOT EXISTS learner_episode_fts USING fts5(text)");
    sql.run(`CREATE TRIGGER IF NOT EXISTS learner_episode_forget AFTER DELETE ON learner_episodes
      BEGIN DELETE FROM learner_episode_fts WHERE rowid=OLD.id; END`);
    sql.run("CREATE TABLE IF NOT EXISTS learner_episode_erased(tenant TEXT,actor TEXT,ek TEXT,PRIMARY KEY(tenant,actor,ek))");
    this.blocks = new SparseEpisodeIndex(sql);
  }

  private forget(owner: Owner, key: string) {
    const parts = ownerParts(owner);
    this.sql.run("INSERT OR IGNORE INTO learner_episode_erased VALUES(?,?,?)", ...parts, key);
    this.sql.run("DELETE FROM learner_episodes WHERE tenant=? AND actor=? AND ek=?", ...parts, key);
  }

  private prune(owner: Owner, now: number) {
    const parts = ownerParts(owner);
    this.sql.run("DELETE FROM learner_episodes WHERE tenant=? AND actor=? AND pinned=0 AND recorded<=?", ...parts, now - EPISODE_RETENTION_MS);
    const pinned = Number(this.sql.rows("SELECT COUNT(*) AS n FROM learner_episodes WHERE tenant=? AND actor=? AND pinned=1", ...parts)[0]?.n);
    if (pinned > MAX_EPISODES) throw new Error("episode capacity reached");
    this.sql.run(`DELETE FROM learner_episodes WHERE id IN (SELECT id FROM learner_episodes WHERE tenant=? AND actor=? AND pinned=0
      ORDER BY recorded DESC,id DESC LIMIT -1 OFFSET ?)`, ...parts, MAX_EPISODES - pinned);
  }

  private async reconcile(owner: Owner) {
    ownerParts(owner);
    const prefix = markerPrefix(owner), keys = await this.objects.list(prefix);
    this.sql.transaction(() => {
      for (const path of keys) {
        const key = path.slice(prefix.length);
        if (!path.startsWith(prefix) || !/^[0-9a-f]{64}$/.test(key)) throw new Error("invalid episode erasure marker");
        this.forget(owner, key);
      }
      this.prune(owner, this.now());
    });
  }

  private async beforeDisclosure(owner: Owner, keys: string[]) {
    const prefix = markerPrefix(owner);
    const markers = await Promise.all(keys.map(key => this.objects.get(prefix + key)));
    this.sql.transaction(() => {
      for (const [i, marker] of markers.entries()) if (marker) this.forget(owner, keys[i]!);
      this.prune(owner, this.now());
    });
  }

  /** Only the trusted turn producer may call capture. Browser clients supply exact references separately. */
  async capture(owner: Owner, value: unknown, expected?: EpisodeRef): Promise<"retained" | "unavailable"> {
    const parts = ownerParts(owner), turn = turnSchema.parse(value);
    if (expected && (turn.episode.tenantId !== expected.tenantId || turn.episode.sessionId !== expected.sessionId
      || turn.episode.turnRevision !== expected.turnRevision)) return "unavailable";
    if (turn.tenantId !== owner.tenantId || turn.userId !== owner.userId || turn.episode.tenantId !== owner.tenantId
      || turn.evidence.tenantId !== owner.tenantId || credentialText.test(turn.text)
      || [...turn.conceptIds ?? [], ...turn.entityIds ?? []].some(link => credentialText.test(link))) throw new Error("episode admission refused");
    assertEvidenceAnchor(turn.evidence.anchor);
    const key = await episodeKey(turn.episode.sessionId, turn.episode.turnRevision), digest = await hashValue(turn);
    await this.reconcile(owner);
    if (await this.objects.get(markerPrefix(owner) + key)) {
      this.sql.transaction(() => this.forget(owner, key));
      return "unavailable";
    }
    return this.sql.transaction(() => {
      const now = this.now(), recorded = Date.parse(turn.recordedAt);
      if (recorded > now || (!turn.pinned && recorded <= now - EPISODE_RETENTION_MS)
        || this.sql.rows("SELECT 1 FROM learner_episode_erased WHERE tenant=? AND actor=? AND ek=?", ...parts, key).length) return "unavailable";
      const row = this.sql.rows("SELECT digest FROM learner_episodes WHERE tenant=? AND actor=? AND ek=?", ...parts, key)[0];
      if (row) {
        if (row.digest !== digest) throw new Error("conflicting episode revision");
        return "retained";
      }
      const saved = this.sql.rows(`INSERT INTO learner_episodes(tenant,actor,ek,session,turn,scope,scope_json,recorded,pinned,evidence,entry_kind,digest)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, ...parts, key, turn.episode.sessionId, turn.episode.turnRevision,
        scopeKey(turn.scope), JSON.stringify(turn.scope), recorded, Number(turn.pinned), JSON.stringify(turn.evidence), turn.entryKind, digest)[0]!;
      this.sql.run("INSERT INTO learner_episode_fts(rowid,text) VALUES(?,?)", Number(saved.id), turn.text);
      this.blocks.add(Number(saved.id), owner, turn.scope, turn.episode.sessionId, recorded, digest, turn.text, turn.conceptIds, turn.entityIds);
      this.prune(owner, now);
      return this.sql.rows("SELECT 1 FROM learner_episodes WHERE id=?", Number(saved.id)).length ? "retained" : "unavailable";
    });
  }

  async search(owner: Owner, scope: LearnerScope, query: string, limit: number): Promise<RetainedEpisode[]> {
    const parts = ownerParts(owner), selectedScope = episodeScopeSchema.parse(scope), partition = scopeKey(selectedScope);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error("invalid episode search bounds");
    const terms = queryTerms(episodeQuerySchema.parse(query));
    await this.reconcile(owner);
    const hits = this.sql.rows(`SELECT e.ek FROM learner_episode_fts f JOIN learner_episodes e ON e.id=f.rowid
      WHERE learner_episode_fts MATCH ? AND e.tenant=? AND e.actor=? AND e.scope=? ORDER BY e.recorded DESC,e.id DESC LIMIT ?`,
      terms.map(term => '"' + term + '"').join(" AND "), ...parts, partition, limit);
    const keys = hits.map(hit => String(hit.ek));
    await this.beforeDisclosure(owner, keys);
    const rows = this.sql.rows(`SELECT e.session,e.turn,e.recorded,f.text FROM learner_episodes e JOIN learner_episode_fts f ON e.id=f.rowid
      WHERE e.tenant=? AND e.actor=? AND e.scope=? AND e.ek IN (SELECT value FROM json_each(?)) ORDER BY e.recorded DESC,e.id DESC`,
      ...parts, partition, JSON.stringify(keys));
    return rows.map(r => ({ corpus: "episode", ref: { tenantId: owner.tenantId, sessionId: String(r.session), turnRevision: String(r.turn) },
      scope: selectedScope, recordedAt: new Date(Number(r.recorded)).toISOString(), text: String(r.text) }));
  }

  /** A bounded retrieval hint and exact leaf references; the private History search remains the original-text path. */
  async discoverBlocks(owner: Owner, scope: LearnerScope, query: string, limit: number) {
    ownerParts(owner);
    const selected = episodeScopeSchema.parse(scope), exact = episodeQuerySchema.parse(query);
    if (!Number.isInteger(limit) || limit < 1 || limit > 12) throw new Error("invalid block search bounds");
    const expression = queryTerms(exact).map(term => '"' + term + '"').join(" AND ");
    await this.reconcile(owner);
    for (let attempt = 0; attempt < 3; attempt++) {
      const { epoch, candidates } = this.sql.transaction(() => ({ epoch: this.blocks.epoch(owner, selected),
        candidates: this.blocks.candidates(owner, selected, exact, expression, limit) }));
      const descriptors = await Promise.all(candidates.map(c => this.blocks.describe(owner, selected, c, epoch.removed)));
      await this.beforeDisclosure(owner, candidates.flatMap(c => c.leaves.map(leaf => String(leaf.ek))));
      if (this.blocks.epoch(owner, selected).version === epoch.version) return descriptors;
    }
    throw new Error("episode block membership changed during discovery");
  }

  async readEpisode(owner: Owner, sessionId: string, turnRevision: string) {
    return this.readEpisodeByKey(owner, await episodeKey(sessionId, turnRevision));
  }

  /** The proposal journal stores this digest, never a copy of the source turn. */
  async readEpisodeByKey(owner: Owner, key: string) {
    if (!/^[0-9a-f]{64}$/.test(key)) return null;
    await this.reconcile(owner);
    await this.beforeDisclosure(owner, [key]);
    const row = this.sql.rows(`SELECT e.*, f.text FROM learner_episodes e JOIN learner_episode_fts f ON e.id=f.rowid
      WHERE e.tenant=? AND e.actor=? AND e.ek=?`, ...ownerParts(owner), key)[0];
    if (!row?.entry_kind) return null;
    return { ...owner, episode: { tenantId: owner.tenantId, sessionId: String(row.session), turnRevision: String(row.turn) }, summary: String(row.text),
      scope: JSON.parse(String(row.scope_json)) as LearnerScope, evidence: JSON.parse(String(row.evidence)) as EvidenceRef,
      entryKind: row.entry_kind as NonNullable<PermittedTurn["entryKind"]>,
      expiresAt: row.pinned ? null : new Date(Number(row.recorded) + EPISODE_RETENTION_MS).toISOString() };
  }

  async erase(owner: Owner, sessionId: string, turnRevision: string): Promise<boolean> {
    return this.eraseEpisodeByKey(owner, await episodeKey(sessionId, turnRevision));
  }

  async eraseEpisodeByKey(owner: Owner, key: string): Promise<boolean> {
    const parts = ownerParts(owner);
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("invalid episode key");
    const path = markerPrefix(owner) + key;
    const found = this.sql.rows("SELECT 1 FROM learner_episodes WHERE tenant=? AND actor=? AND ek=?", ...parts, key).length;
    if (!found && !await this.objects.get(path)) return false;
    await this.fenceKnownEpisode(owner, key);
    return true;
  }

  /** An owned proposal journal proves this reference, even before a delayed turn capture reaches SQLite. */
  async fenceKnownEpisode(owner: Owner, key: string): Promise<void> {
    ownerParts(owner);
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("invalid episode key");
    await this.objects.putIfMatch(markerPrefix(owner) + key, new Uint8Array(), null);
    this.sql.transaction(() => this.forget(owner, key));
  }

  /** Preserve only the requested erase target before a pending learner deletion can outlive its SQLite journal. */
  async bindErasureTarget(owner: Owner, operationId: string, key: string): Promise<void> {
    const target = linkedTarget.parse({ userId: owner.userId, operationId, episodeKey: key });
    const entry = "memory-" + await hashValue([owner.tenantId, owner.userId, operationId]);
    const path = linkedPath(owner.tenantId, entry), body = JSON.stringify(target);
    if (!await this.objects.putIfMatch(path, new TextEncoder().encode(body), null)) {
      const existing = await this.objects.get(path);
      if (!existing || new TextDecoder().decode(existing.body) !== body) throw new Error("conflicting episode erasure target");
    }
  }

  async eraseBoundEpisode(tenantId: string, entryId: string): Promise<boolean> {
    const stored = await this.objects.get(linkedPath(tenantId, entryId));
    if (!stored) return false;
    const target = linkedTarget.parse(JSON.parse(new TextDecoder().decode(stored.body)));
    if ("memory-" + await hashValue([tenantId, target.userId, target.operationId]) !== entryId)
      throw new Error("episode erasure target ownership mismatch");
    await this.fenceKnownEpisode({ tenantId, userId: target.userId }, target.episodeKey);
    return true;
  }
}
