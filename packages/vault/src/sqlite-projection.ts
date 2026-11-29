import type { Artifact } from "../../contracts/src/artifacts.js";
import type { SqlPort, SqlValue } from "./sql.js";
import type { VaultStore } from "./vault-store.js";

// ArtifactProjection — the SQLite index over committed vault heads (DESIGN
// §4.1). One row per (tenant, artifact): the revision the authoritative head
// currently names. The projection is a cache, never a source of truth — it is
// written only from VaultStore head reads, and rebuild() replays every head of
// a tenant from the store, so wiping or corrupting the table loses nothing.
// All readback is tenant-scoped; there is no cross-tenant query path.
export interface ArtifactIndexRow {
  tenantId: string; artifactId: string; revisionId: string; kind: string;
  courseKey: string | null; weekKey: string | null;
  state: string; contentHash: string; observedAt: string;
}

const toRow = (r: Record<string, unknown>): ArtifactIndexRow => ({
  tenantId: r["tenant_id"] as string, artifactId: r["artifact_id"] as string,
  revisionId: r["revision_id"] as string, kind: r["kind"] as string,
  courseKey: (r["course_key"] as string | null) ?? null,
  weekKey: (r["week_key"] as string | null) ?? null,
  state: r["state"] as string, contentHash: r["content_hash"] as string,
  observedAt: r["observed_at"] as string,
});

export class ArtifactProjection {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS artifact_index (
      tenant_id TEXT NOT NULL, artifact_id TEXT NOT NULL, revision_id TEXT NOT NULL,
      kind TEXT NOT NULL, course_key TEXT, week_key TEXT,
      state TEXT NOT NULL, content_hash TEXT NOT NULL, observed_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, artifact_id))`);
  }

  // Project one artifact's current head. An artifact with no committed head
  // projects to no row — orphans never enter the index.
  async projectHead(store: VaultStore, tenantId: string, artifactId: string): Promise<void> {
    const head = await store.readHead(tenantId, artifactId);
    this.sql.transaction(() => {
      this.sql.run("DELETE FROM artifact_index WHERE tenant_id = ? AND artifact_id = ?", tenantId, artifactId);
      if (head) this.insertRow(head);
    });
  }

  // Replay every committed head of the tenant from the store. Deterministic:
  // the same committed state always rebuilds the same rows.
  async rebuild(store: VaultStore, tenantId: string): Promise<void> {
    const heads = await store.listHeads(tenantId);
    const artifacts: Artifact<unknown>[] = [];
    for (const ref of heads) {
      const head = await store.readHead(ref.tenantId, ref.artifactId);
      if (head) artifacts.push(head);
    }
    this.sql.transaction(() => {
      this.sql.run("DELETE FROM artifact_index WHERE tenant_id = ?", tenantId);
      for (const a of artifacts) if (a) this.insertRow(a);
    });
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

  private insertRow(a: {
    tenantId: string; artifactId: string; revisionId: string; kind: string;
    courseKey?: string; weekKey?: string; state: string; contentHash: string; observedAt: string;
  }): void {
    const values: SqlValue[] = [
      a.tenantId, a.artifactId, a.revisionId, a.kind,
      a.courseKey ?? null, a.weekKey ?? null, a.state, a.contentHash, a.observedAt,
    ];
    this.sql.run(
      "INSERT INTO artifact_index(tenant_id,artifact_id,revision_id,kind,course_key,week_key,state,content_hash,observed_at)"
      + " VALUES(?,?,?,?,?,?,?,?,?)", ...values);
  }
}
