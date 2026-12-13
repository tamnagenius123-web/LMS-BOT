import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { type TestContext } from "node:test";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

const tenantId = "app:" + "a".repeat(32), digest = "b".repeat(64);
const session = { tenantId, userId: tenantId, enabledCapabilities: ["read-source"], studentMemoryVerified: true as const,
  expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const material = { loginId: "synthetic-student", password: "synthetic-only-password" };

async function connected(t: TestContext) {
  const f = authorityFixture(); t.after(f.close);
  const connection = authorityStudentConnectionEnv(f.env)!;
  await connection.prepareIdentity!(tenantId, tenantId);
  await connection.sealCredential(tenantId, tenantId, material);
  await connection.recordVerification(tenantId, tenantId, "verified", null);
  await connection.putSession(digest, session);
  const generation = (await connection.connectionStatus(tenantId, tenantId)).generation!;
  const input: StudentCollectionAuthority = { tenantId, userId: tenantId, sessionDigest: digest, generation };
  return { f, connection, input };
}

test("collection authority returns only current validity from persisted identity and connection", async t => {
  const { f, input } = await connected(t);
  const authority = studentCollectionAuthority(f.env);
  assert.equal(await authority.current(input), true);
  f.restart();
  assert.equal(await authority.current(input), true);
  assert.deepEqual(Object.keys(authority), ["current"]);
});

test("collection authority rejects a different owner, digest or generation", async t => {
  const { f, input } = await connected(t), authority = studentCollectionAuthority(f.env);
  for (const invalid of [
    { ...input, userId: "another-student" },
    { ...input, tenantId: "app:" + "c".repeat(32), userId: "app:" + "c".repeat(32) },
    { ...input, sessionDigest: "c".repeat(64) },
    { ...input, generation: input.generation + 1 },
  ]) assert.equal(await authority.current(invalid), false);
});

test("malformed authority input is refused before opening any backing ports", async () => {
  const authority = studentCollectionAuthority({});
  const valid = { tenantId, userId: tenantId, sessionDigest: digest, generation: 1 };
  for (const input of [null, [], "scope", {}, { ...valid, extra: true }, { ...valid, tenantId: "" },
    { ...valid, userId: "bad user" }, { ...valid, sessionDigest: "B".repeat(64) },
    { ...valid, generation: -1 }, { ...valid, generation: 1.5 }, { ...valid, generation: Infinity },
    { ...valid, generation: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.equal(await authority.current(input as StudentCollectionAuthority), false);
  }
});

test("reconnect keeps the owner but invalidates the old collection generation and digest", async t => {
  const { f, connection, input } = await connected(t), authority = studentCollectionAuthority(f.env);
  await connection.prepareIdentity!(tenantId, tenantId, digest);
  await connection.sealCredential(tenantId, tenantId, material);
  await connection.recordVerification(tenantId, tenantId, "verified", null);
  const nextDigest = "d".repeat(64);
  await connection.putSession(nextDigest, session);
  const generation = (await connection.connectionStatus(tenantId, tenantId)).generation!;
  assert.ok(generation > input.generation);
  assert.equal(await authority.current(input), false);
  assert.equal(await authority.current({ ...input, sessionDigest: nextDigest }), false);
  assert.equal(await authority.current({ ...input, generation }), false);
  assert.equal(await authority.current({ ...input, sessionDigest: nextDigest, generation }), true);
});

test("pending Identity revocation closes collection before Secret generation advances", async t => {
  const { f, connection, input } = await connected(t);
  let entered!: () => void, release!: () => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const released = new Promise<void>(resolve => { release = resolve; });
  const revoke = f.runtime.revokeSessionFences.bind(f.runtime);
  t.mock.method(f.runtime, "revokeSessionFences", async (...args: Parameters<typeof revoke>) => {
    entered(); await released; return revoke(...args);
  });
  const pending = connection.disconnect(tenantId, tenantId);
  try {
    await waiting;
    const state = await connection.connectionStatus(tenantId, tenantId);
    assert.equal(state.sealed, true);
    assert.equal(state.generation, input.generation);
    assert.equal(await studentCollectionAuthority(f.env).current(input), false);
  } finally { release(); await pending; }
  f.restart();
  assert.equal(await studentCollectionAuthority(f.env).current(input), false);
});

test("authority rereads the original session after a connection read overlaps disconnect", async t => {
  const { f, connection, input } = await connected(t);
  const authority = studentCollectionAuthority({ ...f.env, STUDENT_CONNECTION: {
    async connectionStatus(tenant, user) {
      const state = await connection.connectionStatus(tenant, user);
      await connection.disconnect(tenant, user);
      return state;
    },
  } });
  assert.equal(await authority.current(input), false);
});

test("unverified, expired, unsealed and progress-only sessions never authorize collection", async t => {
  const { f, connection, input } = await connected(t);
  for (const changed of [
    { ...session, enabledCapabilities: [] }, { ...session, studentMemoryVerified: undefined },
    { ...session, expiresAt: "2000-01-01T00:00:00Z" },
  ]) assert.equal(await studentCollectionAuthority({ ...f.env, APP_SESSIONS: {
    readSession: async () => changed,
  } }).current(input), false);
  await connection.recordVerification(tenantId, tenantId, "unavailable", "synthetic pending verifier");
  assert.equal(await studentCollectionAuthority(f.env).current(input), false);
  await connection.recordVerification(tenantId, tenantId, "verified", null);
  await connection.revokeCredential(tenantId, tenantId);
  assert.equal(await studentCollectionAuthority(f.env).current(input), false);
});

test("explicit denial overrides bound authorities and missing storage stays an error", async t => {
  const { f, input } = await connected(t);
  assert.equal(await studentCollectionAuthority({ ...f.env, APP_SESSIONS: {
    readSession: async () => null,
  } }).current(input), false);
  assert.equal(await studentCollectionAuthority({ ...f.env, STUDENT_CONNECTION: {
    connectionStatus: async () => ({ sealed: false, loginId: null, record: null, generation: input.generation }),
  } }).current(input), false);
  await assert.rejects(studentCollectionAuthority({}).current(input), /unavailable/);
  await assert.rejects(studentCollectionAuthority({ ...f.env, USER_IDENTITY: undefined }).current(input), /unavailable/);
  await assert.rejects(studentCollectionAuthority({ ...f.env, USER_SECRET: undefined }).current(input), /unavailable/);
  await assert.rejects(studentCollectionAuthority({ ...f.env, APP_SESSIONS: {
    readSession: async () => { throw new Error("synthetic session store failure"); },
  } }).current(input), /synthetic session store failure/);
  await assert.rejects(studentCollectionAuthority({ ...f.env, STUDENT_CONNECTION: {
    connectionStatus: async () => { throw new Error("synthetic connection store failure"); },
  } }).current(input), /synthetic connection store failure/);
});

test("verified legacy authority preserves its tenant/user tuple and rejects a peer in the same tenant", async t => {
  const f = authorityFixture(); t.after(f.close);
  const owner = { tenantId: "ssu", userId: "synthetic-legacy-student" };
  const legacySession = { ...session, ...owner };
  await f.runtime.putSession(digest, legacySession);
  const connection = authorityStudentConnectionEnv(f.env)!;
  await connection.prepareIdentity!(owner.tenantId, owner.userId, digest);
  await connection.sealCredential(owner.tenantId, owner.userId, material);
  await connection.recordVerification(owner.tenantId, owner.userId, "verified", null);
  const nextDigest = "e".repeat(64);
  await connection.putSession(nextDigest, legacySession);
  const generation = (await connection.connectionStatus(owner.tenantId, owner.userId)).generation!;
  const authority = studentCollectionAuthority(f.env);
  const input = { ...owner, sessionDigest: nextDigest, generation };
  assert.equal(await authority.current(input), true);
  assert.equal(await authority.current({ ...input, userId: "synthetic-legacy-peer" }), false);
  await connection.disconnect(owner.tenantId, owner.userId);
  assert.equal(await authority.current(input), false);
});

test("named WorkerEntrypoint delegates only validity and refuses HTTP access", async t => {
  const { f, connection, input } = await connected(t);
  const shim = registerHooks({ resolve(id, ctx, next) {
    return id === "cloudflare:workers" ? { shortCircuit: true,
      url: "data:text/javascript,export class WorkerEntrypoint { constructor(ctx, env) { this.env = env; } }",
    } : next(id, ctx);
  } });
  const { StudentCollectionAuthorityEntrypoint } = await import("../workers/gateway/src/student-collection-authority-entrypoint.js")
    .finally(() => shim.deregister());
  const entrypoint = new StudentCollectionAuthorityEntrypoint({}, f.env);
  assert.equal(await entrypoint.current(input), true);
  assert.equal((await entrypoint.fetch()).status, 404);
  assert.deepEqual(Object.getOwnPropertyNames(StudentCollectionAuthorityEntrypoint.prototype).sort(), ["constructor", "current", "fetch"]);
  await connection.disconnect(tenantId, tenantId);
  assert.equal(await entrypoint.current(input), false);
});
