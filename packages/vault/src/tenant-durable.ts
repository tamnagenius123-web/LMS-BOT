import type { SqlPort } from "./sql.js";

// Tenant binding for the four durable authorities (BE01.1).
// A record is readable only by its tenant. Revocation hides it.
// The Durable Object class shells are BE01.2.

export const DURABLE_KINDS = ["identity", "secret", "knowledge", "runtime"] as const;
export type DurableKind = (typeof DURABLE_KINDS)[number];

export class TenantDurableStore {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS tenant_durable (
      tenant_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      record_id TEXT NOT NULL,
      body TEXT NOT NULL,
      revoked INTEGER NOT NULL,
      PRIMARY KEY (kind, record_id)
    ) STRICT`);
  }

  put(tenantId: string, kind: DurableKind, recordId: string, body: string): void {
    this.assertRecord(tenantId, kind, recordId, body);
    const row = this.row(kind, recordId);
    if (row && String(row.tenant_id) !== tenantId) throw new Error("cross-tenant write");
    if (row && Number(row.revoked) === 1) throw new Error("revoked record");
    this.sql.run(
      `INSERT INTO tenant_durable (tenant_id, kind, record_id, body, revoked) VALUES (?, ?, ?, ?, 0)
       ON CONFLICT(kind, record_id) DO UPDATE SET body = excluded.body`,
      tenantId, kind, recordId, body,
    );
  }

  read(tenantId: string, kind: DurableKind, recordId: string): string | null {
    this.assertRecord(tenantId, kind, recordId, "body");
    const [row] = this.sql.rows(
      "SELECT tenant_id, body, revoked FROM tenant_durable WHERE kind = ? AND record_id = ?",
      kind, recordId,
    );
    if (!row) return null;
    if (String(row.tenant_id) !== tenantId) throw new Error("cross-tenant read");
    return Number(row.revoked) === 1 ? null : String(row.body);
  }

  revoke(tenantId: string, kind: DurableKind, recordId: string): void {
    this.assertRecord(tenantId, kind, recordId, "body");
    const row = this.row(kind, recordId);
    if (!row) throw new Error("missing record");
    if (String(row.tenant_id) !== tenantId) throw new Error("cross-tenant write");
    this.sql.run("UPDATE tenant_durable SET revoked = 1 WHERE kind = ? AND record_id = ?", kind, recordId);
  }

  private row(kind: DurableKind, recordId: string): Record<string, unknown> | undefined {
    return this.sql.rows("SELECT tenant_id, revoked FROM tenant_durable WHERE kind = ? AND record_id = ?", kind, recordId)[0];
  }

  private assertRecord(tenantId: string, kind: DurableKind, recordId: string, body: string): void {
    if (!tenantId.trim() || !recordId.trim() || !body.trim()) throw new Error("durable record needs a tenant, id, and body");
    if (!DURABLE_KINDS.includes(kind)) throw new Error("unknown durable kind");
  }
}
