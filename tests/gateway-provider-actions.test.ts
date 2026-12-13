import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import type { DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import {
  UserRuntimeDO, type UserRuntimeNamespaceLike,
} from "../workers/gateway/src/durable/user-runtime-do.js";

// Synthetic deployment material only (same fixtures as
// tests/env-provider.test.ts). Nothing here is a real credential.
const MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
const DEPLOYMENT_ENV = {
  LMS_BOT_MASTER_KEY: MASTER_KEY,
  OPENAI_API_KEY: "synthetic-openai-key-be04",
  ANTHROPIC_API_KEY: "synthetic-anthropic-key-be04",
  OPENROUTER_API_KEY: "synthetic-openrouter-key-be04",
  SSU_API_KEY: "synthetic-ssu-key-be04",
};
const TENANT = "tenant-be04";
const USER = "owner-be04";
const ORIGIN = "https://gateway.example";
const TOKEN = "p".repeat(43);
const DIGEST = createHash("sha256").update(TOKEN).digest("hex");
function appSessions(enabledCapabilities: string[] = ["read-source"]): Pick<GatewayEnv, "APP_SESSIONS"> {
  return { APP_SESSIONS: { async readSession(digest) {
    return digest === DIGEST ? { tenantId: TENANT, userId: USER, enabledCapabilities,
      expiresAt: "2099-01-01T00:00:00Z", revokedAt: null } : null;
  } } };
}

function fakeStorage(): DoStorageLike {
  const db = new DatabaseSync(":memory:");
  return {
    sql: {
      exec(query: string, ...params: (string | number | null)[]) {
        const stmt = db.prepare(query);
        if (stmt.columns().length > 0) {
          const rows = (stmt.all(...params) as Record<string, unknown>[]).map((row) => ({ ...row }));
          return { toArray: () => rows };
        }
        stmt.run(...params);
        return { toArray: () => [] as Record<string, unknown>[] };
      },
    },
    transactionSync<T>(operation: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = operation();
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

function runtimeNamespace(env: Record<string, string>): UserRuntimeNamespaceLike {
  const runtime = new UserRuntimeDO({ storage: fakeStorage() }, env);
  return { idFromName: (name) => name, get: () => runtime };
}

let sequence = 0;
function actionRequest(actionId: string, input: unknown,
  options: { headers?: Record<string, string>; tenantId?: string; userId?: string } = {}): Request {
  sequence += 1;
  return new Request(ORIGIN + "/actions", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN,
      cookie: "__Host-lms-session=" + TOKEN, ...options.headers },
    body: JSON.stringify({
      requestId: `request-be04-${sequence}`, tenantId: options.tenantId ?? TENANT,
      userId: options.userId ?? USER, actionId, input,
    }),
  });
}

test("providers.status answers 503 when the provider env is not configured", async () => {
  const { sql, close } = nodeSqlitePort();
  const env: GatewayEnv = { ...appSessions(), AUDIT: new SqliteAudit(sql) };
  const response = await gateway.fetch(actionRequest("providers.status", { tenantId: TENANT, userId: USER }), env);
  assert.equal(response.status, 503);
  assert.equal(((await response.json()) as { code: string }).code, "action_unavailable");
  close();
});

test("providers.status registers through the state object and discloses no key material", async () => {
  const env: GatewayEnv = { ...appSessions(), USER_RUNTIME: runtimeNamespace(DEPLOYMENT_ENV) };
  const response = await gateway.fetch(actionRequest("providers.status", { tenantId: TENANT, userId: USER }), env);
  assert.equal(response.status, 200);
  const body = await response.json() as {
    ok: boolean;
    value: { presence: Record<string, boolean>; readback: { connections: { connection: { connectionId: string } }[] } };
  };
  assert.equal(body.ok, true);
  assert.equal(body.value.presence.SSU_API_KEY, true);
  assert.deepEqual(body.value.readback.connections.map((c) => c.connection.connectionId),
    ["deployment-anthropic", "deployment-openai", "deployment-openrouter", "deployment-ssu-baze"]);
  const serialized = JSON.stringify(body);
  for (const value of Object.values(DEPLOYMENT_ENV)) assert.ok(!serialized.includes(value));
  assert.ok(!serialized.includes("fingerprint"));
});

test("providers.validate runs the documented BAZE catalog check end to end", async (t) => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    return { status: 200, json: async () => ({ data: [] }) };
  }) as unknown as typeof fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const env: GatewayEnv = { ...appSessions(), USER_RUNTIME: runtimeNamespace(DEPLOYMENT_ENV) };
  const response = await gateway.fetch(
    actionRequest("providers.validate", { tenantId: TENANT, userId: USER, connectionId: "deployment-ssu-baze" }), env);
  assert.equal(response.status, 200);
  const body = await response.json() as { ok: boolean; value: { outcome: string; connectionId: string } };
  assert.equal(body.ok, true);
  assert.equal(body.value.outcome, "verified");
  assert.equal(body.value.connectionId, "deployment-ssu-baze");
  assert.deepEqual(calls, ["https://factchat-cloud.mindlogic.ai/v1/gateway/models/"]);
});

test("providers.validate refuses an input that names another user", async () => {
  const env: GatewayEnv = { ...appSessions(), USER_RUNTIME: runtimeNamespace(DEPLOYMENT_ENV) };
  const response = await gateway.fetch(
    actionRequest("providers.validate", { tenantId: TENANT, userId: "someone-else", connectionId: "deployment-ssu-baze" }), env);
  assert.equal(response.status, 403);
  assert.equal(((await response.json()) as { ok: boolean }).ok, false);
});

type Refusal = { name: string; status: number; headers?: Record<string, string>;
  tenantId?: string; userId?: string; capabilities?: string[] };
const refusals: Refusal[] = [
  { name: "no cookie", status: 401, headers: { cookie: "" } },
  { name: "a foreign origin", status: 403, headers: { origin: "https://other.example" } },
  { name: "a forged JSON tenant", status: 403, tenantId: "other-tenant" },
  { name: "a forged JSON user", status: 403, userId: "other-user" },
  { name: "an empty capability grant", status: 403, capabilities: [] },
];
for (const refusal of refusals) {
  test(`provider actions refuse ${refusal.name} before calling either provider port`, async t => {
    const namespace = runtimeNamespace(DEPLOYMENT_ENV);
    const runtime = namespace.get(namespace.idFromName("gateway"));
    const calls: string[] = [];
    t.mock.method(runtime, "providerStatus", async () => { calls.push("status"); throw Error("unexpected provider call"); });
    t.mock.method(runtime, "providerValidate", async () => { calls.push("validate"); throw Error("unexpected provider call"); });
    t.mock.method(globalThis, "fetch", async () => { calls.push("network"); throw Error("unexpected network call"); });
    const env = { ...appSessions(refusal.capabilities), USER_RUNTIME: namespace };
    for (const actionId of ["providers.status", "providers.validate"]) {
      const input = { tenantId: refusal.tenantId ?? TENANT, userId: refusal.userId ?? USER,
        ...(actionId === "providers.validate" ? { connectionId: "deployment-ssu-baze" } : {}) };
      const request = actionRequest(actionId, input, refusal);
      if (refusal.headers?.cookie === "") request.headers.delete("cookie");
      const response = await gateway.fetch(request, env);
      assert.equal(response.status, refusal.status);
      assert.equal((await response.json()).ok, false);
    }
    assert.deepEqual(calls, []);
  });
}
