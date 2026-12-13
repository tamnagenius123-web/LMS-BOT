import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { currentAppSession } from "../browser-auth.js";
import { isAppTenant } from "./authority-scope.js";
import type { UserRuntimeStubLike } from "./user-runtime-do.js";

type RuntimeFences = Pick<UserRuntimeStubLike, "setSessionFence" | "revokeSessionFences" | "revokeSessionFence">;
type IdentityStub = Pick<UserIdentityAuthority, "bind" | "beginConnection" | "readSession" | "putSession" | "revokeOwnerSessions" | "revokeSession">;
export interface UserIdentityNamespace {
  idFromName(name: string): { toString(): string };
  get(id: { toString(): string }): IdentityStub;
}

const digestPattern = /^[a-f0-9]{64}$/;

export class UserIdentityAuthority {
  private writes: Promise<void> = Promise.resolve();
  constructor(
    private readonly sql: SqlPort,
    private readonly acceptsTenant: (tenantId: string) => Promise<boolean>,
    private readonly runtime: RuntimeFences,
  ) {
    sql.run(`CREATE TABLE IF NOT EXISTS identity_owner (
      singleton INTEGER PRIMARY KEY CHECK(singleton = 1), tenant_id TEXT NOT NULL, user_id TEXT NOT NULL,
      epoch INTEGER NOT NULL DEFAULT 0, revoke_pending INTEGER NOT NULL DEFAULT 0) STRICT`);
    sql.run(`CREATE TABLE IF NOT EXISTS identity_sessions (
      digest TEXT PRIMARY KEY, session_json TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0) STRICT`);
  }

  bind(tenantId: string, userId: string): Promise<number> {
    return this.serialize(() => this.bindOwner(tenantId, userId));
  }

  beginConnection(tenantId: string, userId: string, sourceDigest?: string): Promise<number> {
    return this.serialize(async () => {
      if (sourceDigest !== undefined && !await this.readSession(tenantId, sourceDigest))
        throw new Error("identity source session changed");
      await this.bindOwner(tenantId, userId);
      return this.revokeSessions(tenantId, userId);
    });
  }

  async readSession(tenantId: string, digest: string): Promise<unknown> {
    this.validateDigest(digest);
    const owner = await this.owner(tenantId);
    if (!owner || owner.revoke_pending !== 0) return null;
    const [row] = this.sql.rows("SELECT session_json FROM identity_sessions WHERE digest = ? AND revoked = 0", digest);
    if (!row) return null;
    const session = currentAppSession(JSON.parse(String(row.session_json)) as unknown);
    return session?.tenantId === tenantId && session.userId === owner.user_id ? session : null;
  }

  putSession(tenantId: string, digest: string, raw: unknown, expectedEpoch?: number): Promise<void> {
    return this.serialize(async () => {
      this.validateDigest(digest);
      const owner = await this.owner(tenantId);
      if (!owner || owner.revoke_pending !== 0) throw new Error("identity unavailable");
      if (expectedEpoch !== undefined && expectedEpoch !== owner.epoch) throw new Error("identity epoch changed");
      const session = currentAppSession(raw);
      if (!session || session.tenantId !== tenantId || session.userId !== owner.user_id
          || Object.keys(raw as object).some(key => !Object.hasOwn(session, key))) {
        throw new TypeError("invalid identity session");
      }
      const json = JSON.stringify(session);
      const [existing] = this.sql.rows("SELECT session_json, revoked FROM identity_sessions WHERE digest = ?", digest);
      if (existing) {
        if (existing.revoked !== 0 || existing.session_json !== json) throw new Error("identity session conflict");
        return;
      }
      await this.runtime.setSessionFence(digest, session);
      this.sql.run("INSERT INTO identity_sessions (digest, session_json) VALUES (?, ?)", digest, json);
    });
  }

  revokeOwnerSessions(tenantId: string, userId: string, expectedEpoch?: number): Promise<number> {
    return this.serialize(() => this.revokeSessions(tenantId, userId, expectedEpoch));
  }

  /** Signs one browser out (DP04.32): its fence first (fail closed: the row stays live until a retry succeeds), then its
   *  row, kept as a tombstone so the digest can never be regranted. No epoch bump: the owner's other devices stay in. */
  revokeSession(tenantId: string, digest: string): Promise<void> {
    return this.serialize(async () => {
      this.validateDigest(digest);
      if (!await this.owner(tenantId)) throw new Error("identity unavailable");
      await this.runtime.revokeSessionFence(digest);
      this.sql.run("UPDATE identity_sessions SET revoked = 1 WHERE digest = ?", digest);
    });
  }

  private async bindOwner(tenantId: string, userId: string): Promise<number> {
    if (userId !== tenantId) throw new TypeError("identity owner mismatch");
    const owner = await this.owner(tenantId);
    if (owner) return Number(owner.epoch);
    this.sql.run("INSERT INTO identity_owner (singleton, tenant_id, user_id) VALUES (1, ?, ?)", tenantId, userId);
    return 0;
  }

  private async revokeSessions(tenantId: string, userId: string, expectedEpoch?: number): Promise<number> {
    const owner = await this.owner(tenantId);
    if (!owner || owner.user_id !== userId) throw new TypeError("identity owner mismatch");
    if (expectedEpoch !== undefined && expectedEpoch !== owner.epoch) throw new Error("identity epoch changed");
    const nextEpoch = Number(owner.epoch) + 1;
    // A crash or RPC failure must leave the authority closed until revocation retries.
    this.sql.run("UPDATE identity_owner SET revoke_pending = 1 WHERE singleton = 1");
    let revoked = false;
    try {
      await this.runtime.revokeSessionFences(tenantId, userId);
      revoked = true;
    } finally {
      this.sql.transaction(() => {
        this.sql.run("UPDATE identity_sessions SET revoked = 1");
        this.sql.run("UPDATE identity_owner SET epoch = ?, revoke_pending = ? WHERE singleton = 1", nextEpoch, revoked ? 0 : 1);
      });
    }
    return nextEpoch;
  }

  private async owner(tenantId: string): Promise<Record<string, unknown> | undefined> {
    if (typeof tenantId !== "string" || !isAppTenant(tenantId) || !await this.acceptsTenant(tenantId)) throw new TypeError("identity shard mismatch");
    const [owner] = this.sql.rows("SELECT tenant_id, user_id, epoch, revoke_pending FROM identity_owner WHERE singleton = 1");
    if (owner && (owner.tenant_id !== tenantId || owner.user_id !== tenantId)) throw new TypeError("identity owner mismatch");
    return owner;
  }

  private validateDigest(digest: string): void {
    if (typeof digest !== "string" || !digestPattern.test(digest)) throw new TypeError("invalid identity session digest");
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writes.then(operation);
    this.writes = result.then(() => undefined, () => undefined);
    return result;
  }
}
