import assert from "node:assert/strict";
import test from "node:test";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";
import { storageFixture } from "./gateway-authority-fixture.js";

const tenant = "ssu", user = "synthetic-legacy", source = "a".repeat(64), next = "b".repeat(64);
const session = { tenantId: tenant, userId: user, studentMemoryVerified: true as const,
  enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const material = { loginId: user, password: "synthetic-password" };
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 7).toString("base64") };
function fixture(t: { after(callback: () => void): void }) {
  const state = storageFixture(); t.after(() => state.db.close());
  const open = () => new UserRuntimeDO(state, env);
  return { open, runtime: open() };
}

test("disconnect prevents publishing a session from the initial generation", async t => {
  const { runtime } = fixture(t);
  await runtime.studentSealCredential(tenant, user, material);
  await runtime.studentDisconnect(tenant, user);
  await assert.rejects(runtime.putSession(next, session, 0), /epoch/);
  assert.equal(await runtime.readSession(next), null);
});

test("begin verifies the live source session and persists one owner generation across restart", async t => {
  const { runtime, open } = fixture(t);
  await runtime.putSession(source, session);
  await runtime.putSession(next, session);
  await runtime.putSession("c".repeat(64), { ...session, userId: "another-user" });
  const epoch = await runtime.beginStudentConnection(tenant, user, source);
  assert.equal(epoch, 1);
  assert.equal(await runtime.readSession(source), null);
  assert.equal(await runtime.readSession(next), null);
  assert.ok(await runtime.readSession("c".repeat(64)));
  assert.equal((await open().studentConnectionStatus(tenant, user)).generation, 1);
  await assert.rejects(runtime.beginStudentConnection(tenant, user, source), /session/);
});

test("a reconnect whose source was read before disconnect cannot begin afterward", async t => {
  const { runtime, open } = fixture(t);
  await runtime.putSession(source, session);
  await runtime.studentSealCredential(tenant, user, material);
  assert.ok(await runtime.readSession(source));
  await runtime.studentDisconnect(tenant, user);
  const restarted = open();
  await assert.rejects(restarted.beginStudentConnection(tenant, user, source), /session/);
  const state = await restarted.studentConnectionStatus(tenant, user);
  assert.equal(state.sealed, false);
  assert.equal(state.record, null);
  assert.equal(state.generation, 1);
});

test("disconnect fences delayed credential, outcome and session writes", async t => {
  const { runtime, open } = fixture(t);
  await runtime.putSession(source, session);
  const epoch = await runtime.beginStudentConnection(tenant, user, source);
  await runtime.studentSealCredential(tenant, user, material, epoch);
  await runtime.studentRecordVerification(tenant, user, "verified", null, epoch);
  await runtime.studentDisconnect(tenant, user);
  const restarted = open();
  for (const mutate of [
    () => restarted.studentSealCredential(tenant, user, material, epoch),
    () => restarted.studentRecordVerification(tenant, user, "verified", null, epoch),
    () => restarted.studentRecordCollection(tenant, user, "committed", null, epoch),
    () => restarted.studentRevokeCredential(tenant, user, epoch),
    () => restarted.studentDisconnect(tenant, user, epoch),
    () => restarted.putSession(next, session, epoch),
  ]) await assert.rejects(mutate(), /epoch/);
  assert.equal(await restarted.readSession(next), null);
  const state = await restarted.studentConnectionStatus(tenant, user);
  assert.equal(state.generation, 2);
  assert.equal(state.sealed, false);
  assert.equal(state.record, null);
});

test("stale rejection cannot revoke a newer legacy connection or its sessions", async t => {
  const { runtime } = fixture(t);
  await runtime.putSession(source, session);
  const previous = await runtime.beginStudentConnection(tenant, user, source);
  await runtime.studentSealCredential(tenant, user, material, previous);
  await runtime.putSession(next, session, previous);
  const current = await runtime.beginStudentConnection(tenant, user, next);
  await runtime.studentSealCredential(tenant, user, material, current);
  await runtime.studentRecordVerification(tenant, user, "verified", null, current);
  await runtime.putSession("c".repeat(64), session, current);
  await assert.rejects(runtime.studentRecordVerification(tenant, user, "rejected", "synthetic", previous), /epoch/);
  await assert.rejects(runtime.studentRevokeCredential(tenant, user, previous), /epoch/);
  const state = await runtime.studentConnectionStatus(tenant, user);
  assert.equal(state.record?.verificationStatus, "verified");
  assert.equal(state.sealed, true);
  assert.equal(state.generation, current);
  assert.ok(await runtime.readSession("c".repeat(64)));
});

test("legacy begin and session publication reject unverified, foreign and malformed authority", async t => {
  const { runtime } = fixture(t);
  for (const invalid of [
    { ...session, studentMemoryVerified: undefined },
    { ...session, tenantId: "another-tenant" },
    { ...session, userId: "another-user" },
    { ...session, expiresAt: "2000-01-01T00:00:00Z" },
    { ...session, revokedAt: "2026-11-30T00:00:00Z" },
  ]) {
    await runtime.putSession(source, invalid);
    await assert.rejects(runtime.beginStudentConnection(tenant, user, source), /session/);
  }
  await runtime.putSession(source, session);
  const epoch = await runtime.beginStudentConnection(tenant, user, source);
  await assert.rejects(runtime.putSession(next, {}, epoch), /session/);
  await assert.rejects(runtime.putSession(next, { ...session, userId: "another-user" }, epoch), /epoch/);
  await assert.rejects(runtime.studentSealCredential(tenant, user, material, NaN), /epoch/);
  assert.equal(await runtime.readSession(next), null);
  assert.equal((await runtime.studentConnectionStatus(tenant, user)).generation, epoch);
});
