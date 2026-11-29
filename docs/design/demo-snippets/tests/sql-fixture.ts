import { DatabaseSync } from "node:sqlite";
import type { SqlPort } from "../packages/vault/src/sql.js";
// Real SQLite, isolated local fixture. Cloudflare adapts SQL cursors and transactionSync to SqlPort.
export function sqliteFixture(): { sql: SqlPort; close(): void } {
  const db = new DatabaseSync(":memory:");
  const sql: SqlPort = {
    run: (statement, ...values) => { db.prepare(statement).run(...values); },
    rows: (statement, ...values) => db.prepare(statement).all(...values),
    transaction: operation => {
      db.exec("BEGIN IMMEDIATE");
      try { const result = operation(); db.exec("COMMIT"); return result; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  return { sql, close: () => db.close() };
}
