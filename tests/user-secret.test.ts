import assert from "node:assert/strict";
import test from "node:test";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";

const owner = "app:" + "a".repeat(32);
const other = "app:" + "b".repeat(32);
const material = { loginId: "synthetic-student", password: "synthetic-secret-do-password" };
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 27).toString("base64"), OPENAI_API_KEY: "synthetic-provider-key" };

test("secret authority restores encrypted connection and verification state after restart", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const secret = new UserSecretAuthority(sql, env, async tenant => tenant === owner);
  await secret.studentSealCredential(owner, owner, material);
  await secret.studentRecordVerification(owner, owner, "needs_user_action", "synthetic verification wait");
  await secret.studentRecordCollection(owner, owner, "blocked", "synthetic collection wait");
  const restored = new UserSecretAuthority(sql, env, async tenant => tenant === owner);
  const state = await restored.studentConnectionStatus(owner, owner);
  assert.equal(state.sealed, true);
  assert.equal(state.loginId, material.loginId);
  assert.equal(state.record?.verificationStatus, "needs_user_action");
  assert.equal(state.record?.verificationReason, "synthetic verification wait");
  assert.equal(state.record?.collectionStatus, "blocked");
  assert.equal(state.record?.collectionReason, "synthetic collection wait");
  assert.equal(JSON.stringify(state).includes(material.password), false);
  assert.equal(JSON.stringify(sql.rows("SELECT * FROM credential_secrets")).includes(material.password), false);
  assert.equal(JSON.stringify(sql.rows("SELECT * FROM student_connections")).includes(material.password), false);
});

test("revoked credentials stay absent after restart and disconnect is idempotent", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const secret = new UserSecretAuthority(sql, env, async () => true);
  await secret.studentSealCredential(owner, owner, material);
  await secret.studentRecordVerification(owner, owner, "rejected", "synthetic rejection");
  assert.equal(await secret.studentRevokeCredential(owner, owner), true);
  const restored = new UserSecretAuthority(sql, env, async () => true);
  const state = await restored.studentConnectionStatus(owner, owner);
  assert.equal(state.sealed, false);
  assert.equal(state.loginId, null);
  assert.equal(state.record?.verificationStatus, "rejected");
  assert.equal(await restored.studentDisconnect(owner, owner), true);
  assert.deepEqual(await restored.studentConnectionStatus(owner, owner), { sealed: false, loginId: null, record: null, generation: 0 });
  assert.equal(await restored.studentDisconnect(owner, owner), false);
});

test("every scoped secret operation rejects a forged shard, owner or user before touching state", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const original = new UserSecretAuthority(sql, env, async () => true);
  await original.studentSealCredential(owner, owner, material);
  const before = await original.studentConnectionStatus(owner, owner);
  const operations = (secret: UserSecretAuthority, tenant: string, user: string) => [
    () => secret.studentSealCredential(tenant, user, { ...material, loginId: "forged" }),
    () => secret.studentConnectionStatus(tenant, user),
    () => secret.studentRecordVerification(tenant, user, "verified", null),
    () => secret.studentRecordCollection(tenant, user, "committed", null),
    () => secret.studentRevokeCredential(tenant, user),
    () => secret.studentDisconnect(tenant, user),
    () => secret.providerRegister(tenant, user),
    () => secret.providerStatus(tenant, user),
    () => secret.providerValidate(tenant, user, "deployment-openai"),
  ];
  const wrongShard = new UserSecretAuthority(sql, env, async () => false);
  const restored = new UserSecretAuthority(sql, env, async () => true);
  for (const operation of [
    ...operations(wrongShard, owner, owner),
    ...operations(restored, other, other),
    ...operations(restored, owner, other),
    ...operations(restored, "ssu", "synthetic-student"),
  ]) await assert.rejects(operation, /secret authority scope/);
  assert.deepEqual(await original.studentConnectionStatus(owner, owner), before);
});

test("a failed shard check cannot claim an empty object for a foreign owner", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const secret = new UserSecretAuthority(sql, env, async tenant => tenant === owner);
  await assert.rejects(() => secret.studentSealCredential(other, other, material), /secret authority scope/);
  await secret.studentSealCredential(owner, owner, material);
  assert.equal((await secret.studentConnectionStatus(owner, owner)).sealed, true);
});

test("student authorities never register or validate deployment provider keys", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; throw Error("unexpected provider traffic"); });
  const secret = new UserSecretAuthority(sql, { ...env, ANTHROPIC_API_KEY: "synthetic-deployment-anthropic",
    OPENROUTER_API_KEY: "synthetic-deployment-openrouter", SSU_API_KEY: "synthetic-deployment-baze" }, async () => true);
  const presence = await secret.providerPresence();
  assert.deepEqual(presence, { LMS_BOT_MASTER_KEY: true, OPENAI_API_KEY: false, ANTHROPIC_API_KEY: false,
    OPENROUTER_API_KEY: false, SSU_API_KEY: false });
  const registration = await secret.providerRegister(owner, owner);
  assert.equal(registration.entries.every(entry => entry.state === "secret_absent"), true);
  const restored = new UserSecretAuthority(sql, env, async () => true);
  const status = await restored.providerStatus(owner, owner);
  assert.deepEqual(status.readback.connections, []);
  assert.equal(JSON.stringify([presence, registration, status]).includes(env.OPENAI_API_KEY), false);
  assert.deepEqual(sql.rows("SELECT * FROM provider_credential_secrets"), []);
  for (const connectionId of ["deployment-openai", "deployment-anthropic", "deployment-openrouter", "deployment-ssu-baze"])
    await assert.rejects(() => restored.providerValidate(owner, owner, connectionId), /connection/);
  assert.equal(requests, 0);
});

test("explicitly provisioned private provider connections survive without inheriting deployment keys", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const personalKey = "synthetic-private-provider-key";
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    requests++;
    assert.equal(new Headers(init.headers).get("authorization") === "Bearer " + personalKey, true);
    return Response.json({ data: [] });
  });
  const vault = new ProviderCredentialVault(sql, masterKeyFromEnv(env, "LMS_BOT_MASTER_KEY", "v1"));
  const ref = { tenantId: owner, userId: owner, connectionId: "private-openai" };
  const credentialVersion = vault.store(ref, { kind: "openai-api-key", apiKey: personalKey });
  const service = new ConnectionService(sql, { credentials: vault, checks: { check: async () => null } });
  service.registerConnection({ ...ref, provider: "openai", credentialKind: "api-key", secretRef: "private-vault-ref",
    credentialVersion, status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 0 });
  const before = sql.rows("SELECT envelope FROM provider_credential_secrets");
  const secret = new UserSecretAuthority(sql, env, async () => true);
  const status = await secret.providerStatus(owner, owner);
  assert.deepEqual(status.readback.connections.map(entry => entry.connection.connectionId), ["private-openai"]);
  assert.deepEqual(sql.rows("SELECT envelope FROM provider_credential_secrets"), before);
  const result = await secret.providerValidate(owner, owner, "private-openai");
  assert.equal(result.report.outcome, "verified");
  assert.equal(requests, 1);
  assert.equal(JSON.stringify([status, result, before]).includes(personalKey), false);
});

test("disconnect fences a delayed credential seal across restart", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const secret = new UserSecretAuthority(sql, env, async () => true);
  await secret.studentBeginConnection(owner, owner, 1);
  await secret.studentDisconnect(owner, owner, 2);
  const restarted = new UserSecretAuthority(sql, env, async () => true);
  await assert.rejects(restarted.studentSealCredential(owner, owner, material, 1));
  await assert.rejects(restarted.studentBeginConnection(owner, owner, 2));
  assert.deepEqual(await restarted.studentConnectionStatus(owner, owner), { sealed: false, loginId: null, record: null, generation: 2 });
  await restarted.studentBeginConnection(owner, owner, 3);
  await restarted.studentSealCredential(owner, owner, material, 3);
  assert.equal((await restarted.studentConnectionStatus(owner, owner)).sealed, true);
  assert.equal((await restarted.studentConnectionStatus(owner, owner)).generation, 3);
});

test("late verification and rejection cannot change a newer connection", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const secret = new UserSecretAuthority(sql, env, async () => true);
  await secret.studentBeginConnection(owner, owner, 1);
  await secret.studentSealCredential(owner, owner, material, 1);
  await secret.studentBeginConnection(owner, owner, 2);
  await secret.studentSealCredential(owner, owner, { ...material, loginId: "synthetic-replacement" }, 2);
  const restarted = new UserSecretAuthority(sql, env, async () => true);
  for (const stale of [
    () => restarted.studentBeginConnection(owner, owner, 1),
    () => restarted.studentRecordVerification(owner, owner, "verified", null, 1),
    () => restarted.studentRecordCollection(owner, owner, "committed", null, 1),
    () => restarted.studentRevokeCredential(owner, owner, 1),
    () => restarted.studentDisconnect(owner, owner, 1),
  ]) await assert.rejects(stale);
  await restarted.studentBeginConnection(owner, owner, 2);
  const state = await restarted.studentConnectionStatus(owner, owner);
  assert.equal(state.sealed, true);
  assert.equal(state.loginId, "synthetic-replacement");
  assert.equal(state.record?.verificationStatus, "unavailable");
  assert.equal(state.record?.collectionStatus, "not_started");
  await restarted.studentRecordVerification(owner, owner, "verified", null, 2);
  assert.equal((await restarted.studentConnectionStatus(owner, owner)).record?.verificationStatus, "verified");
  await restarted.studentRevokeCredential(owner, owner, 3);
  await assert.rejects(restarted.studentBeginConnection(owner, owner, 3));
  await assert.rejects(restarted.studentRecordVerification(owner, owner, "verified", null, 2));
});
