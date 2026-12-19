// Local development storage: the same authorities production runs as Durable Objects, each on its own SQLite file
// under .local/ (gitignored), and the R2 vault bucket as one SQLite file. Nothing here talks to Cloudflare.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { doSqlPort, type DoStorageLike } from "../../workers/gateway/src/durable/do-sql.js";
import { authorityName } from "../../workers/gateway/src/durable/authority-scope.js";
import { UserIdentityAuthority, type UserIdentityNamespace } from "../../workers/gateway/src/durable/user-identity.js";
import { UserSecretAuthority, type UserSecretNamespace } from "../../workers/gateway/src/durable/user-secret.js";
import { UserRuntimeDO } from "../../workers/gateway/src/durable/user-runtime-do.js";
import { domainSessionCurrent } from "../../workers/gateway/src/durable/domain-session.js";
import { domainSpeechAudio } from "../../workers/gateway/src/durable/domain-speech-audio.js";
import { r2ObjectStore } from "../../packages/vault/src/r2-object-store.js";
import type { R2BucketLike } from "../../workers/collector/src/r2-object-store.js";

const fileName = (name: string) => createHash("sha256").update(name).digest("hex").slice(0, 24) + ".sqlite";

export function sqliteState(path: string) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  const storage: DoStorageLike = {
    sql: { exec(query, ...params) {
      const stmt = db.prepare(query);
      const rows = stmt.columns().length ? stmt.all(...params).map(row => ({ ...row })) : (stmt.run(...params), []);
      return { toArray: () => rows };
    } },
    transactionSync(operation) {
      db.exec("BEGIN IMMEDIATE");
      try { const value = operation(); db.exec("COMMIT"); return value; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  return { db, storage, sql: doSqlPort(storage) };
}

/** The local vault master key: made once with 32 random bytes, kept in .local/master.key, never printed. */
export function localMasterKey(root: string): string {
  const path = join(root, "master.key");
  if (!existsSync(path)) writeFileSync(path, randomBytes(32).toString("base64"), { mode: 0o600 });
  return readFileSync(path, "utf8").trim();
}

/** An R2-shaped bucket whose objects and conditional writes live in one SQLite file. */
export function sqliteBucket(path: string): R2BucketLike {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("CREATE TABLE IF NOT EXISTS objects (key TEXT PRIMARY KEY, body BLOB NOT NULL, etag TEXT NOT NULL)");
  const read = (key: string) => {
    const row = db.prepare("SELECT body, etag FROM objects WHERE key=?").get(key);
    return row ? { body: new Uint8Array(row.body as Uint8Array), etag: String(row.etag) } : null;
  };
  const write = (key: string, body: Uint8Array) => {
    const etag = createHash("sha256").update(body).digest("hex");
    db.prepare("INSERT INTO objects VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET body=excluded.body, etag=excluded.etag").run(key, body, etag);
    return { etag };
  };
  const bytes = async (body: unknown): Promise<Uint8Array> => body instanceof Uint8Array ? body
    : typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
  return {
    async get(key: string) {
      const found = read(key);
      return found && { etag: found.etag, size: found.body.byteLength, arrayBuffer: async () => new Uint8Array(found.body).buffer,
        get body() { return new Blob([new Uint8Array(found.body)]).stream(); } };
    },
    async head(key: string) {
      const found = read(key);
      return found && { etag: found.etag, size: found.body.byteLength };
    },
    async put(key: string, body: unknown, options?: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string } }) {
      const value = await bytes(body), guard = options?.onlyIf;
      if (!guard) return write(key, value);
      db.exec("BEGIN IMMEDIATE");
      try {
        const current = read(key)?.etag ?? null;
        const ok = guard.etagDoesNotMatch === "*" ? current === null : guard.etagMatches === undefined || current === guard.etagMatches;
        const result = ok ? write(key, value) : null;
        db.exec("COMMIT");
        return result;
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    async delete(key: string) { db.prepare("DELETE FROM objects WHERE key=?").run(key); },
    async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
      const all = db.prepare("SELECT key FROM objects WHERE key >= ? ORDER BY key").all(options?.prefix ?? "")
        .map(row => String(row.key)).filter(k => k.startsWith(options?.prefix ?? "") && (!options?.cursor || k > options.cursor));
      const page = all.slice(0, options?.limit ?? 1000), truncated = page.length < all.length;
      return { objects: page.map(key => ({ key })), truncated, cursor: truncated ? page.at(-1) : undefined };
    },
  } as unknown as R2BucketLike;
}

/** The gateway's authority bindings (USER_RUNTIME, USER_IDENTITY, USER_SECRET), wired as production wires its DOs. */
export function localAuthorities(root: string, secretEnv: Record<string, string>, bucket: R2BucketLike) {
  mkdirSync(join(root, "do"), { recursive: true });
  const runtime = new UserRuntimeDO(sqliteState(join(root, "do", "runtime.sqlite")), secretEnv);
  const identities = new Map<string, UserIdentityAuthority>(), secrets = new Map<string, UserSecretAuthority>();
  const objects = r2ObjectStore(bucket as never);
  const USER_IDENTITY: UserIdentityNamespace = {
    idFromName: name => ({ toString: () => name }),
    get(id) {
      const name = id.toString();
      let value = identities.get(name);
      if (!value) {
        value = new UserIdentityAuthority(sqliteState(join(root, "do", "identity-" + fileName(name))).sql,
          async tenant => await authorityName("identity", tenant) === name, {
            setSessionFence: (...args) => runtime.setSessionFence(...args),
            revokeSessionFences: (...args) => runtime.revokeSessionFences(...args),
            revokeSessionFence: (...args) => runtime.revokeSessionFence(...args),
          });
        identities.set(name, value);
      }
      return value;
    },
  };
  const USER_SECRET: UserSecretNamespace = {
    idFromName: name => ({ toString: () => name }),
    get(id) {
      const name = id.toString();
      let value = secrets.get(name);
      if (!value) {
        // As user-secret-object.ts builds it: the model transport is the real fetch, the action's app session must
        // still be current, and audio reads come from the same vault.
        value = new UserSecretAuthority(sqliteState(join(root, "do", "secret-" + fileName(name))).sql, secretEnv,
          async tenant => await authorityName("secret", tenant) === name, undefined,
          { audio: domainSpeechAudio(objects), sessionCurrent: domainSessionCurrent(USER_IDENTITY) }, { objects });
        secrets.set(name, value);
      }
      return value;
    },
  };
  return { USER_RUNTIME: { idFromName: (name: string) => name, get: () => runtime }, USER_IDENTITY, USER_SECRET };
}
