import assert from "node:assert/strict";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { UserIdentityAuthority } from "../workers/gateway/src/durable/user-identity.js";

const owner = "app:" + "a".repeat(32), other = "app:" + "b".repeat(32);
const digest = "c".repeat(64), second = "d".repeat(64), fresh = "e".repeat(64);
const session = { tenantId: owner, userId: owner, enabledCapabilities: ["read-source"],
  expiresAt: "2099-01-01T00:00:00Z", revokedAt: null, studentMemoryVerified: true };

function fixture(t: TestContext) {
  const database = nodeSqlitePort();
  t.after(() => database.close());
  const fences = new Map<string, unknown>();
  const runtime = {
    async setSessionFence(key: string, value: unknown) { fences.set(key, value); },
    async revokeSessionFences(tenantId: string, userId: string) {
      assert.equal(tenantId, owner); assert.equal(userId, owner); fences.clear();
    },
    async revokeSessionFence(key: string) { fences.delete(key); },
  };
  const open = () => new UserIdentityAuthority(database.sql, async tenantId => tenantId === owner, runtime);
  return { open, runtime, fences, sql: database.sql };
}

test("identity owner and session survive closing and reopening SQLite", async t => {
  const directory = mkdtempSync(join(tmpdir(), "lms-identity-")), path = join(directory, "identity.sqlite");
  let database = nodeSqlitePort(path);
  t.after(() => { database.close(); rmSync(path); rmdirSync(directory); });
  const runtime = { async setSessionFence() {}, async revokeSessionFences() {}, async revokeSessionFence() {} };
  let identity = new UserIdentityAuthority(database.sql, async id => id === owner, runtime);
  assert.equal(await identity.bind(owner, owner), 0);
  await identity.putSession(owner, digest, session, 0);
  database.close(); database = nodeSqlitePort(path);
  identity = new UserIdentityAuthority(database.sql, async id => id === owner, runtime);
  assert.equal(await identity.bind(owner, owner), 0);
  assert.deepEqual(await identity.readSession(owner, digest), session);
  await identity.putSession(owner, digest, session, 0);
  await assert.rejects(identity.bind(other, other));
});

test("identity rejects wrong shards, owners, malformed keys and unbound writes", async t => {
  const { open, sql, runtime } = fixture(t), identity = open();
  assert.equal(await identity.readSession(owner, digest), null);
  await assert.rejects(identity.putSession(owner, digest, session));
  await assert.rejects(identity.bind("student:login", "student:login"));
  await assert.rejects(identity.bind(owner, other));
  await assert.rejects(identity.bind(other, other));
  await identity.bind(owner, owner);
  await assert.rejects(identity.readSession(other, digest));
  await assert.rejects(identity.readSession(owner, "not-a-digest"));
  await assert.rejects(identity.putSession(owner, digest, { ...session, userId: other }));
  await assert.rejects(identity.revokeOwnerSessions(owner, other));
  const wrongShard = new UserIdentityAuthority(sql, async () => false, runtime);
  await assert.rejects(wrongShard.readSession(owner, digest));
  const reusedShard = new UserIdentityAuthority(sql, async () => true, runtime);
  await assert.rejects(reusedShard.bind(other, other));
});

test("identity validates immutable session data without retaining extra fields", async t => {
  const { open } = fixture(t), identity = open();
  await identity.bind(owner, owner);
  for (const invalid of [null, { ...session, expiresAt: "2000-01-01T00:00:00Z" },
    { ...session, revokedAt: "2026-01-01T00:00:00Z" }, { ...session, extra: "synthetic" }]) {
    await assert.rejects(identity.putSession(owner, digest, invalid));
  }
  await assert.rejects(identity.putSession(owner, digest.toUpperCase(), session));
  await identity.putSession(owner, digest, session);
  await assert.rejects(identity.putSession(owner, digest, { ...session, studentMemoryVerified: undefined }));
  assert.deepEqual(await identity.readSession(owner, digest), session);
});

test("identity publishes only after a runtime fence succeeds", async t => {
  const { open, runtime } = fixture(t), identity = open();
  await identity.bind(owner, owner);
  let release!: () => void, entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  runtime.setSessionFence = async () => { entered(); await new Promise<void>(resolve => { release = resolve; }); };
  const writing = identity.putSession(owner, digest, session);
  await ready;
  assert.equal(await identity.readSession(owner, digest), null);
  release(); await writing;
  runtime.setSessionFence = async () => { throw Error("synthetic runtime unavailable"); };
  await assert.rejects(identity.putSession(owner, second, session));
  assert.equal(await open().readSession(owner, second), null);
  assert.deepEqual(await identity.readSession(owner, digest), session);
});

test("persisted identity sessions become unreadable at their expiry", async t => {
  const { open } = fixture(t), identity = open();
  await identity.bind(owner, owner);
  await identity.putSession(owner, digest, session);
  t.mock.method(Date, "now", () => Date.parse(session.expiresAt));
  assert.equal(await open().readSession(owner, digest), null);
});

test("revoke tombstones every session and rejects stale epochs after restart", async t => {
  const { open, fences } = fixture(t), identity = open();
  const epoch = await identity.bind(owner, owner);
  await identity.putSession(owner, digest, session, epoch);
  await identity.putSession(owner, second, session, epoch);
  await identity.revokeOwnerSessions(owner, owner);
  const restarted = open();
  assert.equal(await restarted.readSession(owner, digest), null);
  assert.equal(await restarted.readSession(owner, second), null);
  assert.equal(fences.size, 0);
  await assert.rejects(restarted.putSession(owner, digest, session));
  await assert.rejects(restarted.putSession(owner, fresh, session, epoch));
  const nextEpoch = await restarted.bind(owner, owner);
  assert.equal(nextEpoch, 1);
  await restarted.putSession(owner, fresh, session, nextEpoch);
  assert.deepEqual(await restarted.readSession(owner, fresh), session);
});

test("failed revocation fails closed across restart and retries the runtime fence", async t => {
  const { open, runtime, fences } = fixture(t), identity = open();
  await identity.bind(owner, owner);
  await identity.putSession(owner, digest, session, 0);
  runtime.revokeSessionFences = async () => { throw Error("synthetic runtime unavailable"); };
  await assert.rejects(identity.revokeOwnerSessions(owner, owner));
  const restarted = open();
  assert.equal(await restarted.readSession(owner, digest), null);
  assert.equal(await restarted.bind(owner, owner), 1);
  await assert.rejects(restarted.putSession(owner, fresh, session, 1));
  runtime.revokeSessionFences = async () => { fences.clear(); };
  await restarted.revokeOwnerSessions(owner, owner);
  assert.equal(fences.size, 0);
  assert.equal(await restarted.bind(owner, owner), 2);
  await assert.rejects(restarted.putSession(owner, digest, session, 2));
  await restarted.putSession(owner, fresh, session, 2);
});

test("in-flight connect cannot grant a new digest after concurrent disconnect", async t => {
  const { open, runtime, fences } = fixture(t), identity = open();
  await identity.bind(owner, owner);
  await identity.putSession(owner, digest, session, 0);
  let release!: () => void, entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  runtime.revokeSessionFences = async () => {
    entered(); await new Promise<void>(resolve => { release = resolve; }); fences.clear();
  };
  const revoking = identity.revokeOwnerSessions(owner, owner);
  await ready;
  assert.equal(await identity.readSession(owner, digest), null);
  assert.equal(await open().readSession(owner, digest), null);
  const staleWrite = identity.putSession(owner, fresh, session, 0);
  release(); await revoking;
  await assert.rejects(staleWrite);
  assert.equal(await identity.readSession(owner, fresh), null);
  assert.equal(fences.size, 0);
});

test("a stale connection rejection cannot revoke a newer identity epoch", async t => {
  const { open, fences } = fixture(t), identity = open();
  await identity.bind(owner, owner);
  await identity.revokeOwnerSessions(owner, owner, 0);
  await identity.putSession(owner, fresh, session, 1);
  await assert.rejects(identity.revokeOwnerSessions(owner, owner, 0));
  assert.deepEqual(await identity.readSession(owner, fresh), session);
  assert.equal(fences.size, 1);
  assert.equal(await identity.bind(owner, owner), 1);
});

test("concurrent connection starts receive distinct epochs and fence the older caller", async t => {
  const { open, fences } = fixture(t), identity = open();
  const [firstEpoch, latestEpoch] = await Promise.all([
    identity.beginConnection(owner, owner), identity.beginConnection(owner, owner),
  ]);
  assert.deepEqual([firstEpoch, latestEpoch], [1, 2]);
  await identity.putSession(owner, fresh, session, latestEpoch);
  await assert.rejects(identity.putSession(owner, digest, session, firstEpoch));
  await assert.rejects(identity.revokeOwnerSessions(owner, owner, firstEpoch));
  assert.deepEqual(await identity.readSession(owner, fresh), session);
  assert.equal(fences.size, 1);
  assert.equal(await identity.revokeOwnerSessions(owner, owner, latestEpoch), 3);
});

test("a session read before disconnect cannot start a connection after disconnect", async t => {
  const { open, fences } = fixture(t), identity = open();
  await identity.beginConnection(owner, owner);
  await identity.putSession(owner, digest, session, 1);
  assert.deepEqual(await identity.readSession(owner, digest), session);
  await identity.revokeOwnerSessions(owner, owner, 1);
  await assert.rejects(identity.beginConnection(owner, owner, digest));
  assert.equal(await identity.bind(owner, owner), 2);
  assert.equal(fences.size, 0);
});

test("only one concurrent reconnect can rotate the same active source session", async t => {
  const { open } = fixture(t), identity = open();
  await identity.beginConnection(owner, owner);
  await identity.putSession(owner, digest, session, 1);
  const [first, second] = await Promise.allSettled([
    identity.beginConnection(owner, owner, digest), identity.beginConnection(owner, owner, digest),
  ]);
  assert.deepEqual(first, { status: "fulfilled", value: 2 });
  assert.equal(second.status, "rejected");
  assert.equal(await identity.bind(owner, owner), 2);
});

test("expired source sessions cannot start a new connection epoch", async t => {
  const { open } = fixture(t), identity = open();
  await identity.beginConnection(owner, owner);
  await identity.putSession(owner, digest, session, 1);
  t.mock.method(Date, "now", () => Date.parse(session.expiresAt));
  await assert.rejects(identity.beginConnection(owner, owner, digest));
  assert.equal(await identity.bind(owner, owner), 1);
});
