import type { ArtifactRef } from "../../contracts/src/artifacts.js";
import type { SqlPort } from "./sql.js";

// Page progress (F5-R9, unit U51): the server-side store for study-page
// read marks. The storage location is the design's resolution of the
// conflict recorded in ORIGINALS_FIELDS §5 — the study-page-builder
// skill keeps progress in browser storage, the school.md canonical
// standard keeps it in a server DB; DESIGN §4.1 (`page_progress`)
// resolves the demo to server SQLite, so the marks live here behind
// SqlPort, never in a client.
//
// One row per (tenant, user, publication artifact, publication
// revision, unit): the publication REVISION is part of the key, so a
// superseding publication starts with no marks and the superseded
// revision's marks stay stored and readable under their own revision —
// progress binds to the exact published revision and never silently
// carries over. Marking is idempotent: re-marking a unit keeps the
// first mark's timestamp (INSERT OR IGNORE on the primary key).
export interface ProgressMark { unitId: string; markedAt: string }

export class PageProgressStore {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS page_progress (
      tenant TEXT NOT NULL, user_id TEXT NOT NULL,
      publication_artifact TEXT NOT NULL, publication_revision TEXT NOT NULL,
      unit_id TEXT NOT NULL, marked_at TEXT NOT NULL,
      PRIMARY KEY (tenant, user_id, publication_artifact, publication_revision, unit_id))`);
  }

  mark(tenantId: string, userId: string, publication: ArtifactRef, unitId: string, markedAt: string): void {
    this.sql.run(
      "INSERT OR IGNORE INTO page_progress(tenant,user_id,publication_artifact,publication_revision,unit_id,marked_at) VALUES(?,?,?,?,?,?)",
      tenantId, userId, publication.artifactId, publication.revisionId, unitId, markedAt);
  }

  marks(tenantId: string, userId: string, publication: ArtifactRef): readonly ProgressMark[] {
    return this.sql.rows(
      "SELECT unit_id, marked_at FROM page_progress WHERE tenant=? AND user_id=? AND publication_artifact=? AND publication_revision=? ORDER BY unit_id",
      tenantId, userId, publication.artifactId, publication.revisionId)
      .map(row => ({ unitId: String(row.unit_id), markedAt: String(row.marked_at) }));
  }
}
