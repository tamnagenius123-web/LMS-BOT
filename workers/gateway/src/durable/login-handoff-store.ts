import { HANDOFF_REASONS, HANDOFF_STATES, type LoginHandoff } from "../../../../packages/contracts/src/login-handoff.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

// Durable lease store for the school-login handoff (issue #833). One
// row per owner key: "session:<tenantId>:<userId>" for a student with an
// application session, "pending:<sha256 of the handoff cookie>" before
// one exists. Rows hold the lease only; no proof or credential material
// ever reaches this table.
const KEY = /^(session:[^\s]{1,300}|pending:[0-9a-f]{64})$/;

// BA09 attachment: the headed browser granted to the student, or null.
function attachmentWellFormed(a: LoginHandoff["attachment"]): boolean {
  return a === null || (typeof a === "object" && a.kind === "headed-browser" && typeof a.browserInstanceId === "string"
    && a.browserInstanceId.length > 0 && Number.isSafeInteger(a.controlEpoch) && a.controlEpoch >= 0);
}

function wellFormed(h: LoginHandoff): boolean {
  return typeof h.handoffId === "string" && h.handoffId.length > 0 && (HANDOFF_STATES as readonly string[]).includes(h.state)
    && (HANDOFF_REASONS as readonly string[]).includes(h.reason) && typeof h.detail === "string" && h.detail.length <= 500
    && !Number.isNaN(Date.parse(h.openedAt)) && !Number.isNaN(Date.parse(h.deadline)) && attachmentWellFormed(h.attachment ?? null);
}

export class LoginHandoffStore {
  constructor(private readonly sql: SqlPort) {
    sql.run("CREATE TABLE IF NOT EXISTS login_handoffs (owner_key TEXT PRIMARY KEY, handoff_json TEXT NOT NULL) STRICT");
  }

  read(key: string): LoginHandoff | null {
    if (!KEY.test(key)) throw new TypeError("invalid handoff owner key");
    const [row] = this.sql.rows("SELECT handoff_json FROM login_handoffs WHERE owner_key = ?", key);
    return row === undefined ? null : JSON.parse(row.handoff_json as string) as LoginHandoff;
  }

  write(key: string, handoff: LoginHandoff): void {
    if (!KEY.test(key)) throw new TypeError("invalid handoff owner key");
    if (!wellFormed(handoff)) throw new TypeError("malformed handoff lease");
    this.sql.run(`INSERT INTO login_handoffs (owner_key, handoff_json) VALUES (?, ?)
      ON CONFLICT(owner_key) DO UPDATE SET handoff_json = excluded.handoff_json`, key, JSON.stringify(handoff));
  }
}
