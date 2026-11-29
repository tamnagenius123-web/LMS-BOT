import { DatabaseSync } from "node:sqlite";
import type { SqlPort } from "./sql.js";

// SqlPort over Node's built-in SQLite (no new dependency). Defaults to an isolated
// in-memory database; pass a file path for a persistent local store. Cloudflare
// adapters implement the same SqlPort against their own SQL bindings.
export function nodeSqlitePort(location = ":memory:"): { sql: SqlPort; close(): void } {
  const db = new DatabaseSync(location);
  const sql: SqlPort = {
    run: (statement, ...values) => { db.prepare(statement).run(...values); },
    rows: (statement, ...values) => db.prepare(statement).all(...values) as Record<string, unknown>[],
    transaction: operation => {
      db.exec("BEGIN IMMEDIATE");
      try { const result = operation(); db.exec("COMMIT"); return result; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  return { sql, close: () => db.close() };
}
