import type {
  LearnerEntry, LearnerLifecycle,
} from "../../../contracts/src/learner-memory.js";
import type { SqlPort, SqlValue } from "../sql.js";
import type { VaultStore } from "../vault-store.js";

// LearnerMemoryProjection — the UserKnowledgeDO SQLite projection over
// committed learner-entry heads (MY02.1; LM-1 §2.1 table targets
// learner_entries / learner_entry_revisions). Like ArtifactProjection it is
// a cache, never a source of truth: rows are written only from VaultStore
// head reads or from a publication the store just committed, every entries
// write is guarded by the head's chain sequence, and rebuild() replays the
// tenant's committed heads from the store. All readback is tenant-scoped;
// there is no cross-tenant query path.
//
// learner_entry_revisions is an index of the revisions publication flowed
// through this projection (plus head revisions restored by rebuild, whose
// parent is not recoverable from the store alone and is left null). The
// vault's manifest chain stays the authority for history: VaultStore
// .readRevision serves any on-chain revision.
export interface LearnerEntryRow {
  tenantId: string; entryId: string; revisionId: string;
  entryKind: string; scopeKind: string;
  scopeNotebookId: string | null; scopeCourseKey: string | null; scopeConceptId: string | null;
  epistemicState: string; lifecycle: string; sourceStatus: string;
  contentHash: string; observedAt: string; headSequence: number;
}

export interface LearnerRevisionRow {
  tenantId: string; entryId: string; revisionId: string;
  parentRevisionId: string | null; sequence: number;
  lifecycle: string; contentHash: string;
}

const toEntryRow = (r: Record<string, unknown>): LearnerEntryRow => ({
  tenantId: r["tenant_id"] as string, entryId: r["entry_id"] as string,
  revisionId: r["revision_id"] as string, entryKind: r["entry_kind"] as string,
  scopeKind: r["scope_kind"] as string,
  scopeNotebookId: (r["scope_notebook_id"] as string | null) ?? null,
  scopeCourseKey: (r["scope_course_key"] as string | null) ?? null,
  scopeConceptId: (r["scope_concept_id"] as string | null) ?? null,
  epistemicState: r["epistemic_state"] as string, lifecycle: r["lifecycle"] as string,
  sourceStatus: r["source_status"] as string, contentHash: r["content_hash"] as string,
  observedAt: r["observed_at"] as string, headSequence: r["head_sequence"] as number,
});

const toRevisionRow = (r: Record<string, unknown>): LearnerRevisionRow => ({
  tenantId: r["tenant_id"] as string, entryId: r["entry_id"] as string,
  revisionId: r["revision_id"] as string,
  parentRevisionId: (r["parent_revision_id"] as string | null) ?? null,
  sequence: r["sequence"] as number, lifecycle: r["lifecycle"] as string,
  contentHash: r["content_hash"] as string,
});

export class LearnerMemoryProjection {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS learner_entries (
      tenant_id TEXT NOT NULL, entry_id TEXT NOT NULL, revision_id TEXT NOT NULL,
      entry_kind TEXT NOT NULL, scope_kind TEXT NOT NULL,
      scope_notebook_id TEXT, scope_course_key TEXT, scope_concept_id TEXT,
      epistemic_state TEXT NOT NULL, lifecycle TEXT NOT NULL, source_status TEXT NOT NULL,
      content_hash TEXT NOT NULL, observed_at TEXT NOT NULL, head_sequence INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, entry_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS learner_entry_revisions (
      tenant_id TEXT NOT NULL, entry_id TEXT NOT NULL, revision_id TEXT NOT NULL,
      parent_revision_id TEXT, sequence INTEGER NOT NULL,
      lifecycle TEXT NOT NULL, content_hash TEXT NOT NULL,
      PRIMARY KEY (tenant_id, entry_id, revision_id))`);
  }

  // Project one committed head. The revision row is insert-or-ignore: the
  // first projection of a revision keeps its parent link, and a rebuild can
  // never erase a parent an earlier publication recorded.
  applyHead(entry: LearnerEntry, sequence: number, parentRevisionId: string | null): void {
    this.sql.transaction(() => {
      this.upsertEntry(entry, sequence);
      this.sql.run(
        "INSERT OR IGNORE INTO learner_entry_revisions(tenant_id,entry_id,revision_id,"
        + "parent_revision_id,sequence,lifecycle,content_hash) VALUES(?,?,?,?,?,?,?)",
        entry.tenantId, entry.artifactId, entry.revisionId, parentRevisionId,
        sequence, entry.data.lifecycle, entry.contentHash);
    });
  }

  // Deletion removes the projection copies (LM-1 §4.3): the current-entry
  // row and the revision index rows. The vault objects themselves are the
  // deletion coordinator's concern (MY03.2); retrieval refusal does not
  // depend on them being gone, only on the deletion record.
  removeEntry(tenantId: string, entryId: string): void {
    this.sql.transaction(() => this.deleteRows(tenantId, entryId));
  }

  // Replay every committed learner-entry head of the tenant from the store.
  // Entries under a deletion record are excluded even though their heads
  // still exist in the vault: a restore/rebuild must apply deletions before
  // serving memory (LM-1 §4.3). Rows observed before the store read that no
  // head (or only a lower-sequence head) backs are removed.
  async rebuild(store: VaultStore, tenantId: string,
    deletedEntryIds: ReadonlySet<string>): Promise<void> {
    const observed = this.sql.rows(
      "SELECT entry_id, head_sequence FROM learner_entries WHERE tenant_id = ?", tenantId)
      .map(r => ({ entryId: r["entry_id"] as string, sequence: r["head_sequence"] as number }));
    const entryIds = new Set([
      ...observed.map(row => row.entryId),
      ...(await store.listHeads(tenantId)).map(ref => ref.artifactId),
    ]);
    const heads = new Map<string, { entry: LearnerEntry; sequence: number }>();
    for (const entryId of entryIds) {
      if (deletedEntryIds.has(entryId)) continue;
      const head = await store.readHeadEntry(tenantId, entryId);
      if (head && head.artifact.kind === "learner-entry") {
        heads.set(entryId, { entry: head.artifact as LearnerEntry, sequence: head.sequence });
      }
    }
    this.sql.run("BEGIN");
    try {
      for (const row of observed) {
        const head = heads.get(row.entryId);
        if (!head || head.sequence < row.sequence) this.deleteRows(tenantId, row.entryId);
      }
      for (const [entryId, head] of heads) {
        if (deletedEntryIds.has(entryId)) continue;
        this.upsertEntry(head.entry, head.sequence);
        this.sql.run(
          "INSERT OR IGNORE INTO learner_entry_revisions(tenant_id,entry_id,revision_id,"
          + "parent_revision_id,sequence,lifecycle,content_hash) VALUES(?,?,?,?,?,?,?)",
          tenantId, entryId, head.entry.revisionId, null,
          head.sequence, head.entry.data.lifecycle, head.entry.contentHash);
      }
      this.sql.run("COMMIT");
    } catch (err) {
      this.sql.run("ROLLBACK");
      throw err;
    }
  }

  readEntry(tenantId: string, entryId: string): LearnerEntryRow | null {
    const rows = this.sql.rows(
      "SELECT * FROM learner_entries WHERE tenant_id = ? AND entry_id = ?", tenantId, entryId);
    return rows.length ? toEntryRow(rows[0]!) : null;
  }

  listByLifecycle(tenantId: string, lifecycle: LearnerLifecycle): LearnerEntryRow[] {
    return this.sql.rows(
      "SELECT * FROM learner_entries WHERE tenant_id = ? AND lifecycle = ? ORDER BY entry_id",
      tenantId, lifecycle).map(toEntryRow);
  }

  listRevisions(tenantId: string, entryId: string): LearnerRevisionRow[] {
    return this.sql.rows(
      "SELECT * FROM learner_entry_revisions WHERE tenant_id = ? AND entry_id = ? ORDER BY sequence",
      tenantId, entryId).map(toRevisionRow);
  }

  private deleteRows(tenantId: string, entryId: string): void {
    this.sql.run("DELETE FROM learner_entries WHERE tenant_id = ? AND entry_id = ?", tenantId, entryId);
    this.sql.run(
      "DELETE FROM learner_entry_revisions WHERE tenant_id = ? AND entry_id = ?", tenantId, entryId);
  }

  private upsertEntry(entry: LearnerEntry, sequence: number): void {
    const scope = entry.data.scope;
    const values: SqlValue[] = [
      entry.tenantId, entry.artifactId, entry.revisionId, entry.data.entryKind, scope.kind,
      scope.kind === "notebook" ? scope.notebookId : null,
      scope.kind === "course" || scope.kind === "concept" ? scope.courseKey : null,
      scope.kind === "concept" ? scope.conceptId : null,
      entry.data.epistemicState, entry.data.lifecycle, entry.data.sourceStatus,
      entry.contentHash, entry.observedAt, sequence,
    ];
    this.sql.run(
      "INSERT INTO learner_entries(tenant_id,entry_id,revision_id,entry_kind,scope_kind,"
      + "scope_notebook_id,scope_course_key,scope_concept_id,epistemic_state,lifecycle,"
      + "source_status,content_hash,observed_at,head_sequence) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
      + " ON CONFLICT(tenant_id, entry_id) DO UPDATE SET revision_id = excluded.revision_id,"
      + " entry_kind = excluded.entry_kind, scope_kind = excluded.scope_kind,"
      + " scope_notebook_id = excluded.scope_notebook_id, scope_course_key = excluded.scope_course_key,"
      + " scope_concept_id = excluded.scope_concept_id, epistemic_state = excluded.epistemic_state,"
      + " lifecycle = excluded.lifecycle, source_status = excluded.source_status,"
      + " content_hash = excluded.content_hash, observed_at = excluded.observed_at,"
      + " head_sequence = excluded.head_sequence"
      + " WHERE excluded.head_sequence >= learner_entries.head_sequence", ...values);
  }
}
