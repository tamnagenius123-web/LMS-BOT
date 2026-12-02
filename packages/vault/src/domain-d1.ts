import type { ArtifactRef } from "../../contracts/src/artifacts.js";
import type { AuditCompletion, AuditEntry, AuditPort, AuditRecord } from "../../contracts/src/gateway.js";
import type { ProgressMark } from "./progress.js";

/** The asynchronous prepared-statement surface of a Cloudflare D1 database. */
export interface DomainD1 {
  prepare(sql: string): {
    bind(...values: string[]): {
      run(): Promise<{ success: boolean; meta: { changes: number } }>;
      all<T>(): Promise<{ success: boolean; results: T[] }>;
    };
  };
}

async function write(db: DomainD1, sql: string, ...values: string[]) {
  const result = await db.prepare(sql).bind(...values).run();
  if (!result.success) throw new Error("domain database write failed");
  return result.meta.changes;
}

async function rows<T>(db: DomainD1, sql: string, ...values: string[]) {
  const result = await db.prepare(sql).bind(...values).all<T>();
  if (!result.success) throw new Error("domain database read failed");
  return result.results;
}

export function domainD1Audit(db: DomainD1): AuditPort {
  return {
    async record(record: AuditRecord): Promise<AuditEntry | null> {
      const key = [record.tenantId, record.requestId];
      const inserted = await write(db, `INSERT INTO domain_action_audit(tenant,request_id,record)
        VALUES(?,?,?) ON CONFLICT(tenant,request_id) DO NOTHING`, ...key, JSON.stringify(record));
      if (inserted === 1) return null;
      const [entry] = await rows<{ record: string; completion: string | null }>(db,
        "SELECT record,completion FROM domain_action_audit WHERE tenant=? AND request_id=?", ...key);
      if (!entry) throw new Error("domain audit record unavailable");
      return { record: JSON.parse(entry.record) as AuditRecord,
        completion: entry.completion === null ? null : JSON.parse(entry.completion) as AuditCompletion };
    },
    async complete(tenantId, requestId, completion) {
      await write(db, `UPDATE domain_action_audit SET completion=?
        WHERE tenant=? AND request_id=? AND completion IS NULL`, JSON.stringify(completion), tenantId, requestId);
    },
  };
}

export function domainD1Progress(db: DomainD1) {
  return {
    async mark(tenant: string, user: string, publication: ArtifactRef, unit: string, at: string) {
      await write(db, `INSERT INTO page_progress(tenant,user_id,publication_artifact,publication_revision,unit_id,marked_at)
        VALUES(?,?,?,?,?,?) ON CONFLICT(tenant,user_id,publication_artifact,publication_revision,unit_id) DO NOTHING`,
      tenant, user, publication.artifactId, publication.revisionId, unit, at);
    },
    marks(tenant: string, user: string, publication: ArtifactRef) {
      return rows<ProgressMark>(db, `SELECT unit_id AS unitId,marked_at AS markedAt FROM page_progress
        WHERE tenant=? AND user_id=? AND publication_artifact=? AND publication_revision=? ORDER BY unit_id`,
      tenant, user, publication.artifactId, publication.revisionId);
    },
  };
}
