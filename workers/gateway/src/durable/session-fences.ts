import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { currentAppSession } from "../browser-auth.js";

// Identity grants are mirrored here so revocation is checked in the queue-write transaction.
export class SessionFences {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS session_fences (
      digest TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL,
      session_json TEXT NOT NULL, revoked INTEGER NOT NULL CHECK (revoked IN (0, 1))
    ) STRICT`);
  }

  grant(digest: string, input: unknown): void {
    const session = currentAppSession(input);
    if (!/^[0-9a-f]{64}$/.test(digest) || !session
      || !/^app:[0-9a-f]{32}$/.test(session.tenantId) || session.userId !== session.tenantId)
      throw new TypeError("invalid app session grant");
    const json = JSON.stringify(session);
    this.sql.transaction(() => {
      const [existing] = this.sql.rows("SELECT session_json, revoked FROM session_fences WHERE digest = ?", digest);
      if (existing) {
        if (existing.revoked === 1) throw new Error("session grant is revoked");
        if (existing.session_json !== json) throw new Error("session grant is immutable");
        return;
      }
      this.sql.run("INSERT INTO session_fences VALUES (?, ?, ?, ?, 0)",
        digest, session.tenantId, session.userId, json);
    });
  }

  revoke(tenantId: string, userId: string): void {
    // Keep the digest tombstone: delayed duplicate grants must never resurrect it.
    this.sql.run("UPDATE session_fences SET revoked = 1 WHERE tenant_id = ? AND user_id = ?", tenantId, userId);
  }

  /** One browser signed out (DP04.32): only this digest stops, as a tombstone; the owner's other sessions keep working. */
  revokeDigest(digest: string): void {
    if (!/^[0-9a-f]{64}$/.test(digest)) throw new TypeError("invalid session digest");
    this.sql.run("UPDATE session_fences SET revoked = 1 WHERE digest = ?", digest);
  }

  current(digest: string): unknown {
    const [row] = this.sql.rows("SELECT tenant_id, user_id, session_json FROM session_fences WHERE digest = ? AND revoked = 0", digest);
    if (!row) return null;
    try {
      const session = currentAppSession(JSON.parse(String(row.session_json)));
      return session && session.tenantId === row.tenant_id && session.userId === row.user_id ? session : null;
    } catch { return null; }
  }
}
