import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { authorityFixture, storageFixture } from "./gateway-authority-fixture.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";

const shim = registerHooks({ resolve(id, ctx, next) {
  return id === "cloudflare:workers"
    ? { url: "data:text/javascript,export class DurableObject {}", shortCircuit: true } : next(id, ctx);
} });
const { UserIdentityDORuntime } = await import("../workers/gateway/src/durable/user-identity-object.js");
const { UserSecretDORuntime } = await import("../workers/gateway/src/durable/user-secret-object.js");
shim.deregister();

test("Worker RPC wrappers enforce their hashed tenant shard and survive reconstruction", async t => {
  const f = authorityFixture(), identityState = storageFixture(), secretState = storageFixture();
  t.after(() => { f.close(); identityState.db.close(); secretState.db.close(); });
  const tenant = "app:" + "a".repeat(32), other = "app:" + "b".repeat(32);
  const identityCtx = { storage: identityState.storage, id: f.env.USER_IDENTITY.idFromName(await authorityName("identity", tenant)) };
  let identity = new UserIdentityDORuntime(identityCtx, f.env);
  const epoch = await identity.bind(tenant, tenant);
  await identity.putSession(tenant, "c".repeat(64), { tenantId: tenant, userId: tenant, enabledCapabilities: ["read-source"],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }, epoch);
  identity = new UserIdentityDORuntime(identityCtx, f.env);
  assert.ok(await identity.readSession(tenant, "c".repeat(64)));
  await assert.rejects(identity.readSession(other, "c".repeat(64)), /shard/);
  const secretCtx = { storage: secretState.storage, id: f.env.USER_SECRET.idFromName(await authorityName("secret", tenant)) };
  const env = { ...f.env, LMS_BOT_MASTER_KEY: Buffer.alloc(32, 7).toString("base64") };
  let secret = new UserSecretDORuntime(secretCtx, env);
  await secret.studentSealCredential(tenant, tenant, { loginId: "fixture", password: "synthetic-only" });
  secret = new UserSecretDORuntime(secretCtx, env);
  assert.equal((await secret.studentConnectionStatus(tenant, tenant)).sealed, true);
  await assert.rejects(secret.studentDisconnect(other, other), /scope/);
  assert.equal((await identity.fetch()).status, 404); assert.equal((await secret.fetch()).status, 404);
  await identity.revokeOwnerSessions(tenant, tenant);
  assert.equal(await identity.readSession(tenant, "c".repeat(64)), null);
});
