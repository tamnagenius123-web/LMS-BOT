import { createHash } from "node:crypto";
import { refKey, type ArtifactRef } from "../../../contracts/src/artifacts.js";
import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL } from "../../../contracts/src/provider-connection.js";
import { sameEmbeddingProfile, type EmbeddingProfile } from "../../../contracts/src/retrieval.js";
import { hashValue } from "../../../core/src/collection.js";
import { noticePassages, type SourcePassage } from "../../../core/src/retrieval/source-passages.js";
import type { CourseDocumentBatch } from "../../../providers/src/document-indexing.js";
import { hostedEmbeddingProfile, MAX_EMBEDDING_INPUTS, MAX_EMBEDDING_TOKENS } from "../../../providers/src/embedding-batch.js";
import type { EmbeddingResult } from "../../../providers/src/embedding-broker.js";
import { ObservedNotebookOriginals } from "../learner-memory/notebook-originals.js";
import { NotebookSourceSetRepository, type NotebookOwner } from "../learner-memory/notebooks.js";
import type { ObjectStorePort } from "../object-store.js";
import type { SqlPort } from "../sql.js";
import { VaultStore } from "../vault-store.js";
import { NotebookCourseCatalog, type NotebookCourseReceipt } from "./notebook-course-catalog.js";

export interface NotebookDensePin {
  notebookId: string; sourceSetRevisionId: string; indexRevision: string; profile: EmbeddingProfile;
}
export interface NotebookDenseChunk { id: string; mode: "bounded" | "lexical-only"; tokens: number | null }
type Document = { contentHash: string; passages: SourcePassage[] };
type Checked = { id: string; text: string; parent: string };
type DenseResult = Extract<EmbeddingResult, { mode: "dense" }>;

export async function notebookDenseGeneration(owner: NotebookOwner, notebookId: string, profile: EmbeddingProfile): Promise<string> {
  if (!owner.tenantId || !owner.userId || !notebookId) throw Error("missing notebook scope");
  if (profile.id !== OPENAI_EMBEDDING_MODEL && profile.id !== QWEN_EMBEDDING_MODEL) throw Error("unsupported notebook embedding profile");
  const canonical = hostedEmbeddingProfile({ ...profile, model: profile.id });
  if (!sameEmbeddingProfile(profile, canonical)) throw Error("incompatible notebook embedding profile");
  // Same privately granted source and payer need one purchase even when two notebooks select it.
  // Each operation separately verifies the requested notebook's current selection and exact owner.
  return hashValue(["owner-course-dense-1", owner.tenantId, owner.userId, canonical]);
}

function unitVector(vector: unknown): vector is number[] {
  return Array.isArray(vector) && vector.length === 1024 && vector.every(Number.isFinite) && Math.abs(Math.hypot(...vector) - 1) <= 0.001;
}

function rowDigest(scope: string[], ref: ArtifactRef, row: Record<string, unknown>) {
  return createHash("sha256").update(JSON.stringify([...scope, ref.artifactId, ref.revisionId, row.chunk, row.parent,
    row.source_hash, row.batch, row.digest, row.receipt, row.vector])).digest("hex");
}

function storedVector(scope: string[], ref: ArtifactRef, row: Record<string, unknown>): number[] | null {
  if (row.seal !== rowDigest(scope, ref, row)) return null;
  try { const vector: unknown = JSON.parse(String(row.vector)); return unitVector(vector) ? vector : null; }
  catch { return null; }
}

function scalarBoundary(text: string, offset: number) {
  const at = text.charCodeAt(offset);
  return at < 0xdc00 || at > 0xdfff || offset === text.length;
}

/** Reconstruct the trusted runtime's token-counted partition against the current original, including all
 * lexical-only ranges. The knowledge worker never estimates a provider token count. */
function groups(source: Document, pin: NotebookDensePin, layout: readonly NotebookDenseChunk[]): Checked[][] | null {
  const budget = JSON.stringify([pin.profile.tokenizerRevision, MAX_EMBEDDING_TOKENS]);
  const output: Checked[][] = [];
  let group: Checked[] = [], tokens = 0, pos = 0;
  for (const p of source.passages) {
    let offset = 0;
    while (offset < p.text.length) {
      const chunk = layout[pos++];
      if (!chunk || typeof chunk.id !== "string") return null;
      let parts: unknown;
      try { parts = JSON.parse(chunk.id); } catch { return null; }
      if (!Array.isArray(parts) || parts.length !== 5) return null;
      const [parent, key, start, end, headerEnd] = parts;
      if (parent !== p.id || key !== budget || start !== offset || headerEnd !== 0 ||
          !Number.isSafeInteger(end) || end <= start || end > p.text.length || !scalarBoundary(p.text, end) ||
          chunk.id !== JSON.stringify(parts)) return null;
      offset = end;
      if (chunk.mode === "lexical-only") { if (chunk.tokens !== null) return null; continue; }
      const count = chunk.tokens;
      if (chunk.mode !== "bounded" || typeof count !== "number" || !Number.isSafeInteger(count) || count < 1 || count > MAX_EMBEDDING_TOKENS) return null;
      if (group.length === MAX_EMBEDDING_INPUTS || tokens + count > MAX_EMBEDDING_TOKENS) {
        output.push(group); group = []; tokens = 0;
      }
      group.push({ id: chunk.id, text: p.header + "\n" + p.text.slice(start, end), parent: p.id });
      tokens += count;
    }
  }
  if (group.length) output.push(group);
  return pos === layout.length ? output : null;
}

export class NotebookDenseCatalog {
  private readonly originals: NotebookCourseCatalog;
  constructor(private readonly sql: SqlPort, private readonly objects: ObjectStorePort) {
    this.originals = new NotebookCourseCatalog(sql, objects);
    sql.run(`CREATE TABLE IF NOT EXISTS notebook_dense_vector (
      tenant TEXT, actor TEXT, generation TEXT, source TEXT, revision TEXT, chunk TEXT,
      parent TEXT NOT NULL, source_hash TEXT NOT NULL, batch TEXT NOT NULL, digest TEXT NOT NULL, receipt TEXT NOT NULL,
      vector TEXT NOT NULL, seal TEXT NOT NULL,
      PRIMARY KEY(tenant,actor,generation,source,revision,chunk))`);
  }

  private scope(owner: NotebookOwner, pin: NotebookDensePin) {
    return [owner.tenantId, owner.userId, pin.indexRevision];
  }

  private async valid(owner: NotebookOwner, pin: NotebookDensePin) {
    if (!owner.tenantId || !owner.userId || !pin.notebookId || !pin.sourceSetRevisionId) return false;
    try { return pin.indexRevision === await notebookDenseGeneration(owner, pin.notebookId, pin.profile); }
    catch { return false; }
  }

  async sources(owner: NotebookOwner, pin: NotebookDensePin): Promise<readonly ArtifactRef[] | null> {
    if (!await this.valid(owner, pin)) return null;
    const originals = new Set<string>();
    const set = await this.originals.visitOriginals(owner, pin.notebookId, pin.sourceSetRevisionId, source => originals.add(refKey(source)));
    return set ? set.sources.filter(ref => originals.has(refKey(ref))) : null;
  }

  async documents(owner: NotebookOwner, pin: NotebookDensePin, ref: ArtifactRef): Promise<Document | null> {
    if (ref.tenantId !== owner.tenantId || !await this.valid(owner, pin)) return null;
    let doc: Document | null = null;
    const set = await this.originals.visitOriginals(owner, pin.notebookId, pin.sourceSetRevisionId, source => {
      if (refKey(source) === refKey(ref)) doc = { contentHash: source.contentHash, passages: noticePassages(source) };
    });
    return set ? doc : null;
  }

  private async checkedBatch(owner: NotebookOwner, pin: NotebookDensePin, batch: CourseDocumentBatch, layout: readonly NotebookDenseChunk[]) {
    if (batch.tenantId !== owner.tenantId || batch.userId !== owner.userId || batch.indexRevision !== pin.indexRevision ||
        !sameEmbeddingProfile(batch.index, pin.profile) || !batch.passageIds.length || batch.passageIds.length > MAX_EMBEDDING_INPUTS) return null;
    const doc = await this.documents(owner, pin, batch.source);
    if (!doc || doc.contentHash !== batch.sourceHash) return null;
    const batches = groups(doc, pin, layout);
    if (!batches) return null;
    const ordinal = batches.findIndex(rows => rows[0]?.id === batch.passageIds[0]);
    const rows = batches[ordinal];
    if (!rows || rows.length !== batch.passageIds.length || rows.some((r, i) => r.id !== batch.passageIds[i])) return null;
    const [id, digest] = await Promise.all([hashValue(["course-document-batch", owner.tenantId, owner.userId,
      pin.indexRevision, refKey(batch.source), ordinal]), hashValue(rows.map(({ id, text }) => ({ id, text })))]);
    if (batch.id !== id || batch.inputDigest !== digest || !await this.originals.current(owner, pin.notebookId, pin.sourceSetRevisionId)) return null;
    return rows;
  }

  private status(owner: NotebookOwner, pin: NotebookDensePin, batch: CourseDocumentBatch, expected: readonly Checked[],
    write?: { receipt: string; vectors: string[] }) {
    const scope = this.scope(owner, pin);
    const entries = this.sql.rows(`SELECT chunk,parent,batch,digest,source_hash,receipt,vector,seal FROM notebook_dense_vector
      WHERE tenant=? AND actor=? AND generation=? AND source=? AND revision=? AND (batch=? OR chunk IN (SELECT value FROM json_each(?)))`,
      ...scope, batch.source.artifactId, batch.source.revisionId, batch.id, JSON.stringify(batch.passageIds));
    if (!entries.length) return "eligible";
    const valid = entries.length === expected.length && entries.every(row => {
      const i = expected.findIndex(chunk => chunk.id === row.chunk && chunk.parent === row.parent);
      return i >= 0 && row.batch === batch.id && row.digest === batch.inputDigest && row.source_hash === batch.sourceHash &&
        (!write || (row.receipt === write.receipt && row.vector === write.vectors[i])) && storedVector(scope, batch.source, row);
    });
    return valid ? "indexed" : "paused";
  }

  async batchState(owner: NotebookOwner, pin: NotebookDensePin, batch: CourseDocumentBatch, layout: readonly NotebookDenseChunk[]): Promise<"indexed" | "eligible" | "paused"> {
    const expected = await this.checkedBatch(owner, pin, batch, layout);
    return expected ? this.status(owner, pin, batch, expected) : "paused";
  }

  async publish(owner: NotebookOwner, pin: NotebookDensePin, batch: CourseDocumentBatch, layout: readonly NotebookDenseChunk[], result: DenseResult): Promise<boolean> {
    if (result.mode !== "dense" || !sameEmbeddingProfile(result.profile, pin.profile) || !result.reservationId || !result.requestId ||
        result.vectors.length !== batch.passageIds.length || !result.vectors.every(unitVector)) return false;
    const write = { vectors: result.vectors.map(v => JSON.stringify(v)),
      receipt: await hashValue([result.provider, result.requestId, result.reservationId]) };
    const rows = await this.checkedBatch(owner, pin, batch, layout);
    if (!rows) return false;
    return this.sql.transaction(() => {
      const state = this.status(owner, pin, batch, rows, write);
      if (state !== "eligible") return state === "indexed";
      const scope = this.scope(owner, pin);
      rows.forEach((r, i) => {
        const row = { chunk: r.id, parent: r.parent, source_hash: batch.sourceHash, batch: batch.id,
          digest: batch.inputDigest, receipt: write.receipt, vector: write.vectors[i]! };
        this.sql.run("INSERT INTO notebook_dense_vector VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", ...scope,
          batch.source.artifactId, batch.source.revisionId, r.id, r.parent, batch.sourceHash, batch.id, batch.inputDigest,
          row.receipt, row.vector, rowDigest(scope, batch.source, row));
      });
      return true;
    });
  }

  /** Only discard sources that no current notebook of this owner retains. A sibling may have selected
   * a source without ever querying the derived index. SQL activity is not proof of membership. */
  async prune(owner: NotebookOwner, notebookId: string): Promise<void> {
    if (!notebookId) return;
    const rows = this.sql.rows("SELECT DISTINCT source,revision FROM notebook_dense_vector WHERE tenant=? AND actor=?", owner.tenantId, owner.userId);
    const unused = new Set(rows.map(row => JSON.stringify([row.source,row.revision])));
    if (!unused.size) return;
    const vault = new VaultStore(this.objects);
    const repo = new NotebookSourceSetRepository(this.objects, vault, null, owner, new ObservedNotebookOriginals(this.objects, vault));
    let cursor: string | undefined;
    do {
      const page = await repo.listCurrentNotebooks(cursor);
      for (const name of page.notebooks) {
        const selection = await repo.readSelectionForEdit(name);
        const refs = selection?.sourceSet?.sources ?? selection?.reselection?.sources ?? [];
        for (const ref of refs) unused.delete(JSON.stringify([ref.artifactId,ref.revisionId]));
        if (!unused.size) return;
      }
      cursor = page.cursor ?? undefined;
    } while (cursor);
    this.sql.run(`DELETE FROM notebook_dense_vector WHERE tenant=? AND actor=? AND EXISTS
      (SELECT 1 FROM json_each(?) s WHERE json_extract(s.value,'$[0]')=source AND json_extract(s.value,'$[1]')=revision)`,
      owner.tenantId, owner.userId, JSON.stringify([...unused].map(s => JSON.parse(s))));
  }

  private async ranked(owner: NotebookOwner, pin: NotebookDensePin, vector: readonly number[] | null, limit: number): Promise<NotebookCourseReceipt | null> {
    if (!await this.valid(owner, pin) || !Number.isSafeInteger(limit) || limit < 1 || limit > 30 || (vector && !unitVector(vector))) return null;
    const top: { id: string; score: number; hit: NotebookCourseReceipt["hits"][number] }[] = [], scope = this.scope(owner, pin);
    const set = await this.originals.visitOriginals(owner, pin.notebookId, pin.sourceSetRevisionId, source => {
      if (vector === null && top.length) return;
      const passages = new Map(noticePassages(source).map(p => [p.id, p.candidate]));
      let cursor = "";
      for (;;) {
        const rows = this.sql.rows(`SELECT chunk,parent,batch,digest,source_hash,receipt,vector,seal FROM notebook_dense_vector WHERE tenant=? AND actor=? AND generation=?
          AND source=? AND revision=? AND source_hash=? AND chunk>? ORDER BY chunk LIMIT 24`,
          ...scope, source.artifactId, source.revisionId, source.contentHash, cursor);
        for (const row of rows) {
          cursor = String(row.chunk);
          const candidate = passages.get(String(row.parent)), stored = storedVector(scope, source, row);
          if (!candidate || !stored) continue;
          const score = vector ? stored.reduce((s, n, i) => s + n * vector[i]!, 0) : 0;
          const id = String(row.parent), prior = top.findIndex(r => r.id === id);
          if (prior >= 0 && top[prior]!.score >= score) continue;
          if (prior >= 0) top.splice(prior, 1);
          top.push({ id, score, hit: { ref: candidate.ref, contentHash: candidate.contentHash } });
          top.sort((a, b) => b.score - a.score || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)));
          if (top.length > limit) top.pop();
          if (!vector) return;
        }
        if (rows.length < 24) break;
      }
    });
    if (!set) { await this.prune(owner, pin.notebookId); return null; }
    return { sourceSetRevisionId: set.revisionId, hits: top.map(r => r.hit) };
  }

  async coverage(owner: NotebookOwner, pin: NotebookDensePin): Promise<boolean> {
    return !!(await this.ranked(owner, pin, null, 1))?.hits.length;
  }
  search(owner: NotebookOwner, pin: NotebookDensePin, vector: number[], limit: number) {
    return this.ranked(owner, pin, vector, limit);
  }
}
