import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import type { R2BucketLike } from "../workers/collector/src/r2-object-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import type { GatewayEnv } from "../workers/gateway/src/student-overview.js";

export const term = "2099-1";
export const updatedAt = "2026-11-29T11:00:00.000Z";
export const tenantId = "synthetic-tenant";
export const owner = "synthetic-owner";
export const peer = "synthetic-peer";
const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

function openObjects(path: string): { objects: ObjectStorePort; close(): void } {
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE IF NOT EXISTS objects (key TEXT PRIMARY KEY, body BLOB NOT NULL, etag TEXT NOT NULL)");
  const write = (key: string, body: Uint8Array) => {
    const etag = digest(body);
    db.prepare("INSERT INTO objects VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET body=excluded.body, etag=excluded.etag")
      .run(key, body, etag);
    return { etag };
  };
  return { close: () => db.close(), objects: {
    async put(key, body) { return write(key, body); },
    async get(key) {
      const row = db.prepare("SELECT body, etag FROM objects WHERE key=?").get(key);
      return row ? { body: new Uint8Array(row.body as Uint8Array), etag: String(row.etag) } : null;
    },
    async putIfMatch(key, body, expectedEtag) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const row = db.prepare("SELECT etag FROM objects WHERE key=?").get(key);
        const result = (row?.etag ?? null) === expectedEtag ? write(key, body) : null;
        db.exec("COMMIT");
        return result;
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    async list(prefix) {
      return db.prepare("SELECT key FROM objects ORDER BY key").all()
        .map(row => String(row.key)).filter(key => key.startsWith(prefix));
    },
    async delete(key) {
      return db.prepare("DELETE FROM objects WHERE key=?").run(key).changes > 0;
    },
  } };
}

/** A local R2 binding whose object bytes and conditional writes survive reopening the file. */
export function persistentFixtureBucket() {
  const directory = mkdtempSync(join(tmpdir(), "student-course-notes-"));
  const path = join(directory, "objects.sqlite");
  let storage = openObjects(path);
  const bucket: R2BucketLike = {
    async get(key) {
      const found = await storage.objects.get(key);
      // Shaped like an R2 object: buffered reads use arrayBuffer(); bounded readers (the lecture store) stream body.
      return found && { etag: found.etag, size: found.body.byteLength,
        arrayBuffer: async () => new Uint8Array(found.body).buffer,
        get body() { return new Blob([new Uint8Array(found.body)]).stream(); } };
    },
    async head(key) {
      const found = await storage.objects.get(key);
      return found && { etag: found.etag, size: found.body.byteLength };
    },
    async put(key, body, options) {
      const guard = options?.onlyIf;
      if (guard?.etagDoesNotMatch === "*") return storage.objects.putIfMatch(key, body, null);
      if (guard?.etagMatches !== undefined) return storage.objects.putIfMatch(key, body, guard.etagMatches);
      return storage.objects.put(key, body);
    },
    async delete(key) { await storage.objects.delete(key); },
    async list(options) {
      const all = (await storage.objects.list(options?.prefix ?? "")).filter(k => !options?.cursor || k > options.cursor);
      const page = all.slice(0, options?.limit ?? 1000), truncated = page.length < all.length;
      return { objects: page.map(key => ({ key })), truncated, cursor: truncated ? page.at(-1) : undefined };
    },
  };
  return {
    bucket,
    reopen() { storage.close(); storage = openObjects(path); },
    close() { storage.close(); rmSync(directory, { recursive: true, force: true }); },
  };
}

export async function createStudentFixture() {
  const directory = mkdtempSync(join(tmpdir(), "student-overview-objects-"));
  const dbPath = join(directory, "vault.sqlite");
  const names = { owner: `합성 수강 ${randomUUID()}`, peer: `별도 계정 ${randomUUID()}` };
  const ownerToken = randomBytes(32).toString("base64url");
  const peerToken = randomBytes(32).toString("base64url");
  const cookie = (token: string) => "__Host-lms-session=" + token;
  const makeStore = (o: ObjectStorePort) => new TimetableStore(new VaultStore(o),
    { now: () => updatedAt, release: "student-overview-e2e-fixture" });
  const writer = openObjects(dbPath);
  try {
    const timetable = makeStore(writer.objects);
    for (const [userId, title, code] of [
      [owner, names.owner, "FIXTURE-001"], [peer, names.peer, "FIXTURE-002"],
    ] as const) {
      const x = await timetable.sync({ tenantId, userId, syncId: `sync-${code}`, term,
        capture: { sourceLocator: "fixture:synthetic-usaint-timetable", records: [{
          courseCode: code, title, section: "01",
          meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM" }],
        }] }, mappings: [] });
      assert.equal(x.status, "synced");
    }
  } catch (error) {
    writer.close();
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  writer.close();
  // Reopen the SQLite vault, not the writer's in-memory response.
  const reader = openObjects(dbPath);
  const timetable = makeStore(reader.objects);
  const reads: [string, string][] = [];
  const env: GatewayEnv = {
    APP_SESSIONS: { async readSession(key) {
      const userId = key === digest(ownerToken) ? owner : key === digest(peerToken) ? peer : null;
      return userId ? { tenantId, userId, enabledCapabilities: ["read-source"],
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(), revokedAt: null } : null;
    } },
    STUDENT_OVERVIEW: { async readOverview(tenantId, userId) {
      reads.push([tenantId, userId]);
      return timetableOverviewPort(timetable, term).readOverview(tenantId, userId);
    } },
  };
  const close = () => { reader.close(); rmSync(directory, { recursive: true, force: true }); };
  return { cookie, ownerToken, peerToken, names, env, reads, close };
}
