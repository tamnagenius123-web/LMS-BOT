import type { AuditCompletion, AuditEntry, AuditPort, AuditRecord } from "../../contracts/src/gateway.js";
import type { SqlPort } from "./sql.js";

// SQLite-backed AuditPort: record() resolves only after the insert has run, so the
// gateway's audit-before-dispatch ordering is a storage fact, not a promise.
// One row per (tenant_id, request_id): the row is both the audit record and the
// stored outcome a replay is answered from.
export class SqliteAudit implements AuditPort {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS action_audit (
      id INTEGER PRIMARY KEY, request_id TEXT NOT NULL, tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL, action_id TEXT NOT NULL, plugin_id TEXT NOT NULL, request_hash TEXT NOT NULL,
      outcome TEXT NOT NULL, reason TEXT NOT NULL, recorded_at TEXT NOT NULL,
      execution TEXT, result_json TEXT, completed_at TEXT,
      UNIQUE (tenant_id, request_id))`);
  }
  async record(r: AuditRecord): Promise<AuditEntry | null> {
    const inserted = this.sql.rows(`INSERT INTO action_audit(request_id,tenant_id,user_id,action_id,plugin_id,request_hash,outcome,reason,recorded_at)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id, request_id) DO NOTHING RETURNING id`,
      r.requestId, r.tenantId, r.userId, r.actionId, r.pluginId, r.requestHash, r.outcome, r.reason, r.recordedAt);
    if (inserted.length) return null;
    const row = this.sql.rows("SELECT * FROM action_audit WHERE tenant_id = ? AND request_id = ?", r.tenantId, r.requestId)[0];
    if (!row) throw new Error("audit row neither inserted nor found");
    return {
      record: { requestId: String(row.request_id), tenantId: String(row.tenant_id), userId: String(row.user_id),
        actionId: String(row.action_id), pluginId: String(row.plugin_id), requestHash: String(row.request_hash),
        outcome: row.outcome === "allowed" ? "allowed" : "denied", reason: String(row.reason), recordedAt: String(row.recorded_at) },
      completion: row.execution === null ? null : { execution: row.execution === "succeeded" ? "succeeded" : "failed",
        resultJson: String(row.result_json), completedAt: String(row.completed_at) },
    };
  }
  async complete(tenantId: string, requestId: string, c: AuditCompletion): Promise<void> {
    this.sql.run(`UPDATE action_audit SET execution = ?, result_json = ?, completed_at = ?
      WHERE tenant_id = ? AND request_id = ? AND execution IS NULL`, c.execution, c.resultJson, c.completedAt, tenantId, requestId);
  }
}
