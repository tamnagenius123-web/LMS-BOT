import type { LearnerDeletionRecord } from "../../../contracts/src/learner-memory.js";
import type { SqlPort } from "../sql.js";

type CopyKind = "projection" | "snapshot" | "learning-example";

interface ProjectionReceipt {
  key: string; contentHash: string; generatedAt: string;
}

/** Application-owned materialized text. Source uploads and original episodes live separately. */
export class LearnerDependentCopies {
  constructor(private readonly sql: SqlPort) {
    sql.run("CREATE TABLE IF NOT EXISTS learner_copy_dependencies(tenant TEXT,kind TEXT,copy_id TEXT,entry_id TEXT,PRIMARY KEY(tenant,kind,copy_id,entry_id))");
    sql.run("CREATE TABLE IF NOT EXISTS learner_copy_deletions(tenant TEXT,entry_id TEXT,PRIMARY KEY(tenant,entry_id))");
    sql.run("CREATE TABLE IF NOT EXISTS learner_projection_receipts(tenant TEXT,copy_id TEXT,cache_key TEXT NOT NULL,content_hash TEXT NOT NULL,generated_at TEXT NOT NULL,PRIMARY KEY(tenant,copy_id))");
    sql.run("CREATE VIRTUAL TABLE IF NOT EXISTS learner_copy_fts USING fts5(tenant UNINDEXED,kind UNINDEXED,copy_id UNINDEXED,body)");
  }

  /** A producer supplies every learner entry used to build this one derived copy. */
  save(tenant: string, kind: CopyKind, copyId: string, entryIds: readonly string[], body: string, receipt?: ProjectionReceipt): void {
    if (!tenant || !copyId || !entryIds.length || entryIds.some(id => !id)) throw new Error("missing copy dependency");
    this.sql.transaction(() => {
      for (const entryId of entryIds) {
        if (this.sql.rows("SELECT 1 FROM learner_copy_deletions WHERE tenant=? AND entry_id=?", tenant, entryId).length)
          throw new Error("derived copy uses a deleted learner entry");
      }
      this.remove(tenant, kind, copyId);
      this.sql.run("INSERT INTO learner_copy_fts VALUES(?,?,?,?)", tenant, kind, copyId, body);
      if (kind === "projection" && receipt)
        this.sql.run("INSERT INTO learner_projection_receipts VALUES(?,?,?,?,?)", tenant, copyId, receipt.key, receipt.contentHash, receipt.generatedAt);
      for (const entryId of new Set(entryIds))
        this.sql.run("INSERT INTO learner_copy_dependencies VALUES(?,?,?,?)", tenant, kind, copyId, entryId);
    });
  }

  hasProjectionReceipt(tenant: string, copyId: string, key: string): boolean {
    return this.sql.rows("SELECT 1 FROM learner_projection_receipts WHERE tenant=? AND copy_id=? AND cache_key=?", tenant, copyId, key).length > 0;
  }

  readProjection(tenant: string, copyId: string, key: string) {
    const [row] = this.sql.rows(`SELECT f.body,r.content_hash,r.generated_at
      FROM learner_projection_receipts r JOIN learner_copy_fts f
      ON f.tenant=r.tenant AND f.copy_id=r.copy_id AND f.kind='projection'
      WHERE r.tenant=? AND r.copy_id=? AND r.cache_key=?`, tenant, copyId, key);
    return row ? { body: String(row.body), contentHash: String(row.content_hash), generatedAt: String(row.generated_at) } : null;
  }

  erase({ tenantId, entryId }: Pick<LearnerDeletionRecord, "tenantId" | "entryId">): void {
    this.sql.transaction(() => {
      this.sql.run("INSERT OR IGNORE INTO learner_copy_deletions VALUES(?,?)", tenantId, entryId);
      const dependent = this.sql.rows("SELECT kind,copy_id FROM learner_copy_dependencies WHERE tenant=? AND entry_id=?", tenantId, entryId);
      for (const row of dependent) this.remove(tenantId, String(row.kind), String(row.copy_id));
    });
  }

  discard(tenant: string, kind: CopyKind, copyId: string): void {
    this.sql.transaction(() => this.remove(tenant, kind, copyId));
  }

  private remove(tenant: string, kind: string, copyId: string): void {
    if (kind === "projection") this.sql.run("DELETE FROM learner_projection_receipts WHERE tenant=? AND copy_id=?", tenant, copyId);
    this.sql.run("DELETE FROM learner_copy_fts WHERE tenant=? AND kind=? AND copy_id=?", tenant, kind, copyId);
    this.sql.run("DELETE FROM learner_copy_dependencies WHERE tenant=? AND kind=? AND copy_id=?", tenant, kind, copyId);
  }
}
