import { createHash } from "node:crypto";
import { refKey, type ArtifactRef } from "../../../contracts/src/artifacts.js";
import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL } from "../../../contracts/src/provider-connection.js";
import { sameEmbeddingProfile, type EmbeddingProfile } from "../../../contracts/src/retrieval.js";
import type { VectorizeManifest } from "../../../contracts/src/vectorize-lifecycle.js";
import { hashValue } from "../../../core/src/collection.js";
import { noticePassages, type SourcePassage } from "../../../core/src/retrieval/source-passages.js";
import type { CourseDocumentBatch } from "../../../providers/src/document-indexing.js";
import { hostedEmbeddingProfile, MAX_EMBEDDING_INPUTS, MAX_EMBEDDING_TOKENS } from "../../../providers/src/embedding-batch.js";
import type { EmbeddingResult } from "../../../providers/src/embedding-broker.js";
import { ObservedNotebookOriginals } from "../learner-memory/notebook-originals.js";
import type { NotebookOwner } from "../learner-memory/notebooks.js";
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
  private readonly grants: ObservedNotebookOriginals;
  constructor(private readonly sql: SqlPort, objects: ObjectStorePort) {
    this.originals = new NotebookCourseCatalog(sql, objects);
    this.grants = new ObservedNotebookOriginals(objects, new VaultStore(objects));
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
    const set = await this.visit(owner, pin, source => originals.add(refKey(source)));
    return set ? set.sources.filter(ref => originals.has(refKey(ref))) : null;
  }

  async documents(owner: NotebookOwner, pin: NotebookDensePin, ref: ArtifactRef): Promise<Document | null> {
    if (ref.tenantId !== owner.tenantId || !await this.valid(owner, pin)) return null;
    let doc: Document | null = null;
    const set = await this.visit(owner, pin, source => {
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

  /** An owner may reuse a paid original after deselecting and reselecting it. A lost original/grant
   * evicts only its exact generation and revision. Notebook membership remains a separate read gate. */
  async pruneUnavailable(owner: NotebookOwner, pin: NotebookDensePin, ref: ArtifactRef) {
    if (ref.tenantId !== owner.tenantId || !await this.valid(owner, pin) || await this.grants.canRead(owner, ref)) return;
    this.sql.run("DELETE FROM notebook_dense_vector WHERE tenant=? AND actor=? AND generation=? AND source=? AND revision=?",
      ...this.scope(owner, pin), ref.artifactId, ref.revisionId);
  }

  private async visit(owner: NotebookOwner, pin: NotebookDensePin, accepted: Parameters<NotebookCourseCatalog["visitOriginals"]>[3]) {
    const denied: ArtifactRef[] = [];
    const set = await this.originals.visitOriginals(owner, pin.notebookId, pin.sourceSetRevisionId, accepted, ref => denied.push(ref));
    for (const ref of denied) await this.pruneUnavailable(owner, pin, ref);
    return set;
  }

  private *vectorRows(scope: string[], ref: ArtifactRef, contentHash: string) {
    let cursor = "";
    for (;;) {
      const rows = this.sql.rows(`SELECT chunk,parent,batch,digest,source_hash,receipt,vector,seal FROM notebook_dense_vector WHERE tenant=? AND actor=? AND generation=?
        AND source=? AND revision=? AND source_hash=? AND chunk>? ORDER BY chunk LIMIT 24`,
        ...scope, ref.artifactId, ref.revisionId, contentHash, cursor);
      yield* rows;
      if (rows.length < 24) return;
      cursor = String(rows[rows.length - 1]!.chunk);
    }
  }

  /** Compare Runtime's completed manifest to the exact vectors surviving in this Knowledge store.
   * Only source hashes and passage IDs cross the grant checks. All SQL pages share one snapshot. */
  async coverageStamp(owner: NotebookOwner, pin: NotebookDensePin): Promise<{ count: number; digest: string } | null> {
    if (!await this.valid(owner, pin)) return null;
    const manifests = new Map<string, { hash: string; parents: Set<string> }>();
    const set = await this.visit(owner, pin, source => {
      manifests.set(refKey(source), { hash: source.contentHash, parents: new Set(noticePassages(source).map(p => p.id)) });
    });
    if (!set) return null;
    const scope = this.scope(owner, pin);
    return this.sql.transaction(() => {
      const hash = createHash("sha256").update(JSON.stringify(["notebook-dense-coverage-v1", pin.indexRevision, set.revisionId]));
      let count = 0;
      // Source-set order and SQLite's chunk order are independent of grant-read completion and insertion order.
      for (const ref of set.sources) {
        const manifest = manifests.get(refKey(ref));
        if (!manifest) continue;
        for (const row of this.vectorRows(scope, ref, manifest.hash)) {
          if (!manifest.parents.has(String(row.parent)) || !storedVector(scope, ref, row)) return null;
          hash.update(String(row.seal));
          count++;
        }
      }
      return count ? { count, digest: hash.digest("hex") } : null;
    });
  }

  private async ranked(owner: NotebookOwner, pin: NotebookDensePin, vector: readonly number[] | null, limit: number): Promise<NotebookCourseReceipt | null> {
    if (!await this.valid(owner, pin) || !Number.isSafeInteger(limit) || limit < 1 || limit > 30 || (vector && !unitVector(vector))) return null;
    const top: { id: string; score: number; hit: NotebookCourseReceipt["hits"][number] }[] = [], scope = this.scope(owner, pin);
    const set = await this.visit(owner, pin, source => {
      if (vector === null && top.length) return;
      const passages = new Map(noticePassages(source).map(p => [p.id, p.candidate]));
      for (const row of this.vectorRows(scope, source, source.contentHash)) {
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
    });
    return set ? { sourceSetRevisionId: set.revisionId, hits: top.map(r => r.hit) } : null;
  }

  async coverage(owner: NotebookOwner, pin: NotebookDensePin): Promise<boolean> {
    return !!(await this.ranked(owner, pin, null, 1))?.hits.length;
  }

  /** Export only sealed paid vectors mapped back to this owner's current selected originals.
   * This is a derived projection input, not permission for an index to return source text. */
  async projection(owner: NotebookOwner, pin: NotebookDensePin) {
    if (!await this.valid(owner, pin)) return null;
    const sources = new Map<string, { hash: string; passages: ReturnType<typeof noticePassages> }>();
    const set = await this.visit(owner, pin, source => {
      sources.set(refKey(source), { hash: source.contentHash, passages: noticePassages(source) });
    });
    if (!set) return null;
    const scope = this.scope(owner, pin);
    return this.sql.transaction(() => {
      const records: VectorizeManifest["records"][number][] = [];
      const hash = createHash("sha256").update(JSON.stringify(["notebook-dense-coverage-v1", pin.indexRevision, set.revisionId]));
      for (const ref of set.sources) {
        const source = sources.get(refKey(ref));
        if (!source) continue;
        const ranges = new Map<string, { start: number; end: number }[]>();
        for (const row of this.vectorRows(scope, ref, source.hash)) {
          const candidate = source.passages.find(p => p.id === row.parent)?.candidate;
          const values = storedVector(scope, ref, row);
          if (!candidate || !values) return null;
          const parts: unknown = JSON.parse(String(row.chunk));
          if (!Array.isArray(parts) || parts.length !== 5 || parts[0] !== row.parent ||
            parts[1] !== JSON.stringify([pin.profile.tokenizerRevision, MAX_EMBEDDING_TOKENS]) ||
            !Number.isSafeInteger(parts[2]) || !Number.isSafeInteger(parts[3]) || parts[4] !== 0) return null;
          const group = ranges.get(String(row.parent)) ?? [];
          group.push({ start: parts[2], end: parts[3] }); ranges.set(String(row.parent), group);
          records.push({ key: String(row.chunk), candidate, values });
          hash.update(String(row.seal));
        }
        // A restored projection can retain valid seals for only part of a source. A shadow
        // must cover every current passage, not redefine its expected manifest as those survivors.
        for (const passage of source.passages) {
          const parts = ranges.get(passage.id) ?? [];
          let end = 0;
          for (const part of parts.sort((a, b) => a.start - b.start)) {
            if (part.start !== end || part.end <= part.start || part.end > passage.text.length) return null;
            end = part.end;
          }
          if (end !== passage.text.length) return null;
        }
      }
      return records.length ? { records, stamp: { count: records.length, digest: hash.digest("hex") } } : null;
    });
  }
  search(owner: NotebookOwner, pin: NotebookDensePin, vector: number[], limit: number) {
    return this.ranked(owner, pin, vector, limit);
  }
}
