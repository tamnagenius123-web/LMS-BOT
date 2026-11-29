import type { SqlPort, SqlValue } from "./sql.js";
import type { HeadEntry, VaultStore } from "./vault-store.js";

// ArtifactProjection — the SQLite index over committed vault heads (DESIGN
// §4.1). One row per (tenant, artifact): the revision the authoritative head
// currently names. The projection is a cache, never a source of truth — it is
// written only from VaultStore head reads, and rebuild() replays every head of
// a tenant from the store, so wiping or corrupting the table loses nothing.
// All readback is tenant-scoped; there is no cross-tenant query path.
//
// Store reads are asynchronous and SQL writes happen later, so every write is
// guarded by the head's chain sequence: a row is only replaced by a head at the
// same or a later sequence. A projector that read an older head and lands late
// is a no-op, and a head never disappears, so a late "no head" read writes nothing.
export interface ArtifactIndexRow {
  tenantId: string; artifactId: string; revisionId: string; kind: string;
  courseKey: string | null; weekKey: string | null;
  state: string; contentHash: string; observedAt: string; headSequence: number;
}

const toRow = (r: Record<string, unknown>): ArtifactIndexRow => ({
  tenantId: r["tenant_id"] as string, artifactId: r["artifact_id"] as string,
  revisionId: r["revision_id"] as string, kind: r["kind"] as string,
  courseKey: (r["course_key"] as string | null) ?? null,
  weekKey: (r["week_key"] as string | null) ?? null,
  state: r["state"] as string, contentHash: r["content_hash"] as string,
  observedAt: r["observed_at"] as string, headSequence: r["head_sequence"] as number,
});

export class ArtifactProjection {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS artifact_index (
      tenant_id TEXT NOT NULL, artifact_id TEXT NOT NULL, revision_id TEXT NOT NULL,
      kind TEXT NOT NULL, course_key TEXT, week_key TEXT,
      state TEXT NOT NULL, content_hash TEXT NOT NULL, observed_at TEXT NOT NULL,
      head_sequence INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, artifact_id))`);
  }

  // Project one artifact's current head. An artifact with no committed head
  // projects to no row — orphans never enter the index.
  async projectHead(store: VaultStore, tenantId: string, artifactId: string): Promise<void> {
    const head = await store.readHeadEntry(tenantId, artifactId);
    if (head) this.upsert(tenantId, artifactId, head);
  }

  // Replay every committed head of the tenant from the store. Deterministic:
  // the same committed state always rebuilds the same rows. Rows are observed
  // BEFORE the store is read, so a row that claims more than a later head read
  // shows (no head, or a lower sequence) is provably wrong and is removed;
  // rows written by a concurrent projector meanwhile are left alone.
  async rebuild(store: VaultStore, tenantId: string): Promise<void> {
    const observed = this.sql.rows(
      "SELECT artifact_id, head_sequence FROM artifact_index WHERE tenant_id = ?", tenantId)
      .map(r => ({ artifactId: r["artifact_id"] as string, sequence: r["head_sequence"] as number }));
    const artifactIds = new Set([
      ...observed.map(row => row.artifactId),
      ...(await store.listHeads(tenantId)).map(ref => ref.artifactId),
    ]);
    const heads = new Map<string, HeadEntry>();
    for (const artifactId of artifactIds) {
      const head = await store.readHeadEntry(tenantId, artifactId);
      if (head) heads.set(artifactId, head);
    }
    this.sql.run("BEGIN");
    try {
      for (const row of observed) {
        const head = heads.get(row.artifactId);
        if (!head || head.sequence < row.sequence) {
          this.sql.run(
            "DELETE FROM artifact_index WHERE tenant_id = ? AND artifact_id = ? AND head_sequence = ?",
            tenantId, row.artifactId, row.sequence);
        }
      }
      for (const [artifactId, head] of heads) this.upsert(tenantId, artifactId, head);
      this.sql.run("COMMIT");
    } catch (err) {
      this.sql.run("ROLLBACK");
      throw err;
    }
  }

  readBack(tenantId: string, artifactId: string): ArtifactIndexRow | null {
    const rows = this.sql.rows(
      "SELECT * FROM artifact_index WHERE tenant_id = ? AND artifact_id = ?", tenantId, artifactId);
    return rows.length ? toRow(rows[0]!) : null;
  }

  listByCourse(tenantId: string, courseKey: string): ArtifactIndexRow[] {
    return this.sql.rows(
      "SELECT * FROM artifact_index WHERE tenant_id = ? AND course_key = ? ORDER BY artifact_id",
      tenantId, courseKey).map(toRow);
  }

  private upsert(tenantId: string, artifactId: string, head: HeadEntry): void {
    const a = head.artifact;
    const values: SqlValue[] = [
      tenantId, artifactId, a.revisionId, a.kind,
      a.courseKey ?? null, a.weekKey ?? null, a.state, a.contentHash, a.observedAt, head.sequence,
    ];
    this.sql.run(
      "INSERT INTO artifact_index(tenant_id,artifact_id,revision_id,kind,course_key,week_key,state,content_hash,"
      + "observed_at,head_sequence) VALUES(?,?,?,?,?,?,?,?,?,?)"
      + " ON CONFLICT(tenant_id, artifact_id) DO UPDATE SET revision_id = excluded.revision_id,"
      + " kind = excluded.kind, course_key = excluded.course_key, week_key = excluded.week_key,"
      + " state = excluded.state, content_hash = excluded.content_hash, observed_at = excluded.observed_at,"
      + " head_sequence = excluded.head_sequence"
      + " WHERE excluded.head_sequence >= artifact_index.head_sequence", ...values);
  }
}
