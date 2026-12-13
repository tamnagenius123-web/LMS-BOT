import type { SqlPort, SqlValue } from "../../../../packages/vault/src/sql.js";

// GW07: the owner-scoped rows the runtime object writes for one student, by table. Everything else the runtime
// holds is tenantless (sessions read by digest, login-handoff leases, provider registry, audit, browser tasks and
// admission, legacy connections) and stays on the shared instance. notebook_* tables are written only for legacy
// tenants (openCourseEmbeddingRuntime returns null for app tenants before any write), so they never move.
interface OwnerTable {
  readonly table: string;
  readonly owner: "json" | "pair"; // JSON [tenantId, userId] in one column, or tenant + actor columns
  readonly column: string;
  readonly key: readonly string[];
}

export const OWNER_TABLES: readonly OwnerTable[] = [
  { table: "quiz_items", owner: "json", column: "owner", key: ["owner", "quiz_id", "item_id"] },
  { table: "quiz_responses", owner: "json", column: "owner", key: ["owner", "quiz_id", "attempt_key"] },
  { table: "task_runs", owner: "json", column: "tenant", key: ["tenant", "attempt_id"] },
  { table: "task_run_requests", owner: "json", column: "tenant", key: ["tenant", "request_id"] },
  { table: "task_run_settlements", owner: "json", column: "tenant", key: ["tenant", "request_id", "state", "usd"] },
  { table: "student_proposal_tasks", owner: "pair", column: "tenant", key: ["tenant", "actor", "task_id"] },
  { table: "feedback_opt_in", owner: "pair", column: "tenant", key: ["tenant", "actor"] },
  { table: "feedback_withdrawal", owner: "pair", column: "tenant", key: ["tenant", "actor"] },
  { table: "feedback_exposure", owner: "pair", column: "tenant", key: ["id"] },
  { table: "user_feedback", owner: "pair", column: "tenant", key: ["tenant", "actor", "id"] },
  { table: "feedback_tombstone", owner: "pair", column: "tenant", key: ["tenant", "actor", "event_id"] },
];

export interface Owner { readonly tenantId: string; readonly userId: string }
export interface OwnerRowBatch { readonly table: string; readonly rows: readonly Record<string, SqlValue>[] }

const column = /^[a-z_]+$/;
const spec = (name: string) => {
  const found = OWNER_TABLES.find(t => t.table === name);
  if (!found) throw new Error("not an owner-scoped runtime table");
  return found;
};
const ownerWhere = (t: OwnerTable, o: Owner): [string, SqlValue[]] => t.owner === "json"
  ? [`${t.column} = ?`, [JSON.stringify([o.tenantId, o.userId])]]
  : ["tenant = ? AND actor = ?", [o.tenantId, o.userId]];

export function prepareAdoption(sql: SqlPort): void {
  sql.run(`CREATE TABLE IF NOT EXISTS runtime_owner_adoption (tenant TEXT NOT NULL, actor TEXT NOT NULL,
    adopted_at INTEGER NOT NULL, PRIMARY KEY (tenant, actor)) STRICT`);
}

export function ownerAdopted(sql: SqlPort, o: Owner): boolean {
  return sql.rows("SELECT 1 FROM runtime_owner_adoption WHERE tenant = ? AND actor = ?", o.tenantId, o.userId).length > 0;
}

/** At most `limit` of the owner's rows, across tables. A table a store has not created yet has none. */
export function exportOwnerRows(sql: SqlPort, o: Owner, limit: number): OwnerRowBatch[] {
  const out: OwnerRowBatch[] = [];
  let left = Math.max(0, Math.floor(limit));
  for (const t of OWNER_TABLES) {
    if (!left) break;
    if (!sql.rows("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t.table).length) continue;
    const [where, args] = ownerWhere(t, o);
    const rows = sql.rows(`SELECT * FROM ${t.table} WHERE ${where} ORDER BY ${t.key.join(", ")} LIMIT ?`, ...args, left)
      .map(row => row as Record<string, SqlValue>);
    if (rows.length) { out.push({ table: t.table, rows }); left -= rows.length; }
  }
  return out;
}

function ownedBy(t: OwnerTable, o: Owner, row: Record<string, SqlValue>): boolean {
  return t.owner === "json" ? row[t.column] === JSON.stringify([o.tenantId, o.userId])
    : row.tenant === o.tenantId && row.actor === o.userId;
}

/** Inserts the batch; a key the shard already holds keeps the shard's row. Returns the rows now present by key. */
export function adoptOwnerRows(sql: SqlPort, o: Owner, batches: readonly OwnerRowBatch[], complete: boolean): number {
  return sql.transaction(() => {
    let present = 0;
    for (const { table, rows } of batches) {
      const t = spec(table);
      for (const row of rows) {
        const names = Object.keys(row);
        if (!ownedBy(t, o, row) || !names.every(n => column.test(n)) || !t.key.every(k => k in row))
          throw new Error("runtime row does not belong to this owner");
        sql.run(`INSERT OR IGNORE INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
          ...names.map(n => row[n]!));
        present += sql.rows(`SELECT 1 FROM ${table} WHERE ${t.key.map(k => k + " = ?").join(" AND ")}`,
          ...t.key.map(k => row[k]!)).length;
      }
    }
    if (complete) sql.run("INSERT OR IGNORE INTO runtime_owner_adoption VALUES (?, ?, ?)", o.tenantId, o.userId, Date.now());
    return present;
  });
}

/** Deletes exactly the exported rows, by key and owner, after the shard confirmed them. */
export function releaseOwnerRows(sql: SqlPort, o: Owner, batches: readonly OwnerRowBatch[]): number {
  return sql.transaction(() => {
    let released = 0;
    for (const { table, rows } of batches) {
      const t = spec(table);
      const [where, args] = ownerWhere(t, o);
      const match = `${where} AND ${t.key.map(k => k + " = ?").join(" AND ")}`;
      for (const row of rows) {
        const values = [...args, ...t.key.map(k => row[k]!)];
        released += sql.rows(`SELECT 1 FROM ${table} WHERE ${match}`, ...values).length;
        sql.run(`DELETE FROM ${table} WHERE ${match}`, ...values);
      }
    }
    return released;
  });
}
