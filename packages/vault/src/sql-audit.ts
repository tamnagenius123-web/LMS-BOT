import type { AuditPort, AuditRecord } from "../../contracts/src/gateway.js";
import type { SqlPort } from "./sql.js";

// SQLite-backed AuditPort: record() resolves only after the insert has run, so the
// gateway's audit-before-dispatch ordering is a storage fact, not a promise.
export class SqliteAudit implements AuditPort {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS action_audit (
      id INTEGER PRIMARY KEY, request_id TEXT NOT NULL, tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL, action_id TEXT NOT NULL, plugin_id TEXT NOT NULL,
      outcome TEXT NOT NULL, reason TEXT NOT NULL, recorded_at TEXT NOT NULL)`);
  }
  async record(r: AuditRecord): Promise<void> {
    this.sql.run("INSERT INTO action_audit(request_id,tenant_id,user_id,action_id,plugin_id,outcome,reason,recorded_at) VALUES(?,?,?,?,?,?,?,?)",
      r.requestId, r.tenantId, r.userId, r.actionId, r.pluginId, r.outcome, r.reason, r.recordedAt);
  }
}
