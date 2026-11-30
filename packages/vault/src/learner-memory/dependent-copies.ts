import type { LearnerDeletionRecord } from "../../../contracts/src/learner-memory.js";
import type { SqlPort } from "../sql.js";

type CopyKind = "projection" | "snapshot" | "learning-example";

/** Application-owned materialized text. Source uploads and original episodes live separately. */
export class LearnerDependentCopies {
  constructor(private readonly sql: SqlPort) {
    sql.run("CREATE TABLE IF NOT EXISTS learner_copy_dependencies(tenant TEXT,kind TEXT,copy_id TEXT,entry_id TEXT,PRIMARY KEY(tenant,kind,copy_id,entry_id))");
    sql.run("CREATE TABLE IF NOT EXISTS learner_copy_deletions(tenant TEXT,entry_id TEXT,PRIMARY KEY(tenant,entry_id))");
    sql.run("CREATE VIRTUAL TABLE IF NOT EXISTS learner_copy_fts USING fts5(tenant UNINDEXED,kind UNINDEXED,copy_id UNINDEXED,body)");
  }

  /** A producer supplies every learner entry used to build this one derived copy. */
  save(tenant: string, kind: CopyKind, copyId: string, entryIds: readonly string[], body: string): void {
    if (!tenant || !copyId || !entryIds.length || entryIds.some(id => !id)) throw new Error("missing copy dependency");
    this.sql.transaction(() => {
      for (const entryId of entryIds) {
        if (this.sql.rows("SELECT 1 FROM learner_copy_deletions WHERE tenant=? AND entry_id=?", tenant, entryId).length)
          throw new Error("derived copy uses a deleted learner entry");
      }
      this.remove(tenant, kind, copyId);
      this.sql.run("INSERT INTO learner_copy_fts VALUES(?,?,?,?)", tenant, kind, copyId, body);
      for (const entryId of new Set(entryIds))
        this.sql.run("INSERT INTO learner_copy_dependencies VALUES(?,?,?,?)", tenant, kind, copyId, entryId);
    });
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
    this.sql.run("DELETE FROM learner_copy_fts WHERE tenant=? AND kind=? AND copy_id=?", tenant, kind, copyId);
    this.sql.run("DELETE FROM learner_copy_dependencies WHERE tenant=? AND kind=? AND copy_id=?", tenant, kind, copyId);
  }
}
