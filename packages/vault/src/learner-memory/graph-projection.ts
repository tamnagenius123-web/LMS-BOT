import type { LearnerRelation, LearnerRelationKind } from "../../../contracts/src/learner-memory.js";
import type { SqlPort, SqlValue } from "../sql.js";
import type { LearnerGraphRepository } from "./graph.js";

// LearnerGraphProjection — the UserKnowledgeDO SQLite projection over
// committed learner-relation heads (MY02.2; LM-1 §2.1 table targets
// learner_edges / learner_evidence_links). Like LearnerMemoryProjection
// it is a cache, never a source of truth: rows are written only from a
// relation head the repository just committed (or replays on rebuild),
// every edge write is guarded by the revision's chain depth so a stale
// apply can never move an edge backwards, and rebuild() replays the
// tenant's committed relation heads from the repository. All readback
// is tenant-scoped; there is no cross-tenant query path.
//
// learner_evidence_links indexes the CURRENT head's evidence: the
// source/assessment links into the learner graph. learner_edge_revisions
// keeps the revision lineage (parent + depth) the repository minted;
// the object store stays the authority for the revision bodies.
export interface LearnerEdgeRow {
  tenantId: string; relationId: string; revisionId: string;
  fromEntryId: string; toEntryId: string; kind: string;
  provenanceState: string; validFrom: string | null; validUntil: string | null;
  depth: number;
}

export interface LearnerEdgeRevisionRow {
  tenantId: string; relationId: string; revisionId: string;
  parentRevisionId: string | null; depth: number; kind: string;
}

export interface LearnerEvidenceLinkRow {
  tenantId: string; relationId: string; revisionId: string;
  artifactId: string; evidenceRevisionId: string; anchorKind: string;
}

const toEdgeRow = (r: Record<string, unknown>): LearnerEdgeRow => ({
  tenantId: r["tenant_id"] as string, relationId: r["relation_id"] as string,
  revisionId: r["revision_id"] as string, fromEntryId: r["from_entry_id"] as string,
  toEntryId: r["to_entry_id"] as string, kind: r["kind"] as string,
  provenanceState: r["provenance_state"] as string,
  validFrom: (r["valid_from"] as string | null) ?? null,
  validUntil: (r["valid_until"] as string | null) ?? null,
  depth: r["depth"] as number,
});

const toEdgeRevisionRow = (r: Record<string, unknown>): LearnerEdgeRevisionRow => ({
  tenantId: r["tenant_id"] as string, relationId: r["relation_id"] as string,
  revisionId: r["revision_id"] as string,
  parentRevisionId: (r["parent_revision_id"] as string | null) ?? null,
  depth: r["depth"] as number, kind: r["kind"] as string,
});

const toLinkRow = (r: Record<string, unknown>): LearnerEvidenceLinkRow => ({
  tenantId: r["tenant_id"] as string, relationId: r["relation_id"] as string,
  revisionId: r["revision_id"] as string, artifactId: r["artifact_id"] as string,
  evidenceRevisionId: r["evidence_revision_id"] as string,
  anchorKind: r["anchor_kind"] as string,
});

export class LearnerGraphProjection {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS learner_edges (
      tenant_id TEXT NOT NULL, relation_id TEXT NOT NULL, revision_id TEXT NOT NULL,
      from_entry_id TEXT NOT NULL, to_entry_id TEXT NOT NULL, kind TEXT NOT NULL,
      provenance_state TEXT NOT NULL, valid_from TEXT, valid_until TEXT,
      depth INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, relation_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS learner_edge_revisions (
      tenant_id TEXT NOT NULL, relation_id TEXT NOT NULL, revision_id TEXT NOT NULL,
      parent_revision_id TEXT, depth INTEGER NOT NULL, kind TEXT NOT NULL,
      PRIMARY KEY (tenant_id, relation_id, revision_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS learner_evidence_links (
      tenant_id TEXT NOT NULL, relation_id TEXT NOT NULL, revision_id TEXT NOT NULL,
      artifact_id TEXT NOT NULL, evidence_revision_id TEXT NOT NULL, anchor_kind TEXT NOT NULL,
      PRIMARY KEY (tenant_id, relation_id, revision_id, artifact_id, evidence_revision_id, anchor_kind))`);
  }

  // Project one committed relation head. The revision row is
  // insert-or-ignore (a replay keeps the first parent link), and the
  // edge row plus its evidence links advance only when the incoming
  // revision is at least as deep as the stored head.
  applyHead(relation: LearnerRelation, parentRevisionId: string | null, depth: number): void {
    this.sql.transaction(() => this.applyHeadRows(relation, parentRevisionId, depth));
  }

  private applyHeadRows(
    relation: LearnerRelation, parentRevisionId: string | null, depth: number,
  ): void {
      this.sql.run(
        "INSERT OR IGNORE INTO learner_edge_revisions(tenant_id,relation_id,revision_id,"
        + "parent_revision_id,depth,kind) VALUES(?,?,?,?,?,?)",
        relation.tenantId, relation.relationId, relation.revisionId, parentRevisionId,
        depth, relation.kind);
      const stored = this.sql.rows(
        "SELECT depth FROM learner_edges WHERE tenant_id = ? AND relation_id = ?",
        relation.tenantId, relation.relationId);
      if (stored.length && (stored[0]!["depth"] as number) > depth) return;
      const values: SqlValue[] = [
        relation.tenantId, relation.relationId, relation.revisionId,
        relation.fromEntryId, relation.toEntryId, relation.kind,
        relation.provenance.state, relation.validFrom, relation.validUntil, depth,
      ];
      this.sql.run(
        "INSERT INTO learner_edges(tenant_id,relation_id,revision_id,from_entry_id,"
        + "to_entry_id,kind,provenance_state,valid_from,valid_until,depth)"
        + " VALUES(?,?,?,?,?,?,?,?,?,?)"
        + " ON CONFLICT(tenant_id, relation_id) DO UPDATE SET revision_id = excluded.revision_id,"
        + " from_entry_id = excluded.from_entry_id, to_entry_id = excluded.to_entry_id,"
        + " kind = excluded.kind, provenance_state = excluded.provenance_state,"
        + " valid_from = excluded.valid_from, valid_until = excluded.valid_until,"
        + " depth = excluded.depth WHERE excluded.depth >= learner_edges.depth", ...values);
      this.sql.run(
        "DELETE FROM learner_evidence_links WHERE tenant_id = ? AND relation_id = ?",
        relation.tenantId, relation.relationId);
      for (const ref of relation.evidenceRefs) {
        this.sql.run(
          "INSERT OR IGNORE INTO learner_evidence_links(tenant_id,relation_id,revision_id,"
          + "artifact_id,evidence_revision_id,anchor_kind) VALUES(?,?,?,?,?,?)",
          relation.tenantId, relation.relationId, relation.revisionId,
          ref.artifactId, ref.revisionId, ref.anchor.kind);
      }
  }

  // Deletion removes the projection copies of every edge touching the
  // entry (LM-1 §4.3): edge row, revision index rows and evidence links.
  // Body removal in the object store is the deletion coordinator's work
  // (MY03.2); repository read paths refuse deleted endpoints regardless.
  removeEdgesForEntry(tenantId: string, entryId: string): void {
    this.sql.transaction(() => {
      const rows = this.sql.rows(
        "SELECT relation_id FROM learner_edges WHERE tenant_id = ?"
        + " AND (from_entry_id = ? OR to_entry_id = ?)", tenantId, entryId, entryId);
      for (const row of rows) this.deleteRelation(tenantId, row["relation_id"] as string);
    });
  }

  // Replay every committed relation head of the tenant from the
  // repository. Relations touching a deleted entry are excluded even
  // though their heads still exist in the object store: a restore must
  // apply deletions before serving memory (LM-1 §4.3). Rows no head
  // backs are removed.
  async rebuild(repository: LearnerGraphRepository, tenantId: string,
    deletedEntryIds: ReadonlySet<string>): Promise<void> {
    const observed = this.sql.rows(
      "SELECT relation_id FROM learner_edges WHERE tenant_id = ?", tenantId)
      .map(r => r["relation_id"] as string);
    const heads = new Map<string, { relation: LearnerRelation; parentRevisionId: string | null; depth: number }>();
    for (const relation of await repository.listRelations(tenantId)) {
      if (deletedEntryIds.has(relation.fromEntryId) || deletedEntryIds.has(relation.toEntryId)) {
        continue;
      }
      const head = await repository.readRelationHead(tenantId, relation.relationId);
      if (head) heads.set(relation.relationId, head);
    }
    this.sql.run("BEGIN");
    try {
      for (const relationId of observed) {
        if (!heads.has(relationId)) this.deleteRelation(tenantId, relationId);
      }
      for (const head of heads.values()) {
        this.applyHeadRows(head.relation, head.parentRevisionId, head.depth);
      }
      this.sql.run("COMMIT");
    } catch (err) {
      this.sql.run("ROLLBACK");
      throw err;
    }
  }

  readEdge(tenantId: string, relationId: string): LearnerEdgeRow | null {
    const rows = this.sql.rows(
      "SELECT * FROM learner_edges WHERE tenant_id = ? AND relation_id = ?", tenantId, relationId);
    return rows.length ? toEdgeRow(rows[0]!) : null;
  }

  listByKind(tenantId: string, kind: LearnerRelationKind): LearnerEdgeRow[] {
    return this.sql.rows(
      "SELECT * FROM learner_edges WHERE tenant_id = ? AND kind = ? ORDER BY relation_id",
      tenantId, kind).map(toEdgeRow);
  }

  listTouching(tenantId: string, entryId: string): LearnerEdgeRow[] {
    return this.sql.rows(
      "SELECT * FROM learner_edges WHERE tenant_id = ?"
      + " AND (from_entry_id = ? OR to_entry_id = ?) ORDER BY relation_id",
      tenantId, entryId, entryId).map(toEdgeRow);
  }

  listByEvidence(tenantId: string, artifactId: string): LearnerEvidenceLinkRow[] {
    return this.sql.rows(
      "SELECT * FROM learner_evidence_links WHERE tenant_id = ? AND artifact_id = ?"
      + " ORDER BY relation_id, evidence_revision_id", tenantId, artifactId).map(toLinkRow);
  }

  listEdgeRevisions(tenantId: string, relationId: string): LearnerEdgeRevisionRow[] {
    return this.sql.rows(
      "SELECT * FROM learner_edge_revisions WHERE tenant_id = ? AND relation_id = ?"
      + " ORDER BY depth", tenantId, relationId).map(toEdgeRevisionRow);
  }

  private deleteRelation(tenantId: string, relationId: string): void {
    this.sql.run(
      "DELETE FROM learner_edges WHERE tenant_id = ? AND relation_id = ?", tenantId, relationId);
    this.sql.run(
      "DELETE FROM learner_edge_revisions WHERE tenant_id = ? AND relation_id = ?",
      tenantId, relationId);
    this.sql.run(
      "DELETE FROM learner_evidence_links WHERE tenant_id = ? AND relation_id = ?",
      tenantId, relationId);
  }

}
