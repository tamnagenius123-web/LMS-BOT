import assert from "node:assert/strict";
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
function actionRequest(actionId: string, input: unknown): Request {
  sequence += 1;
  return new Request("https://gateway.example/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      requestId: `request-be04-${sequence}`, tenantId: TENANT, userId: USER, actionId, input,
    }),
  });
}

test("providers.status answers 503 when the provider env is not configured", async () => {
  const { sql, close } = nodeSqlitePort();
  const env: GatewayEnv = { AUDIT: new SqliteAudit(sql) };
  const response = await gateway.fetch(actionRequest("providers.status", { tenantId: TENANT, userId: USER }), env);
  assert.equal(response.status, 503);
  assert.equal(((await response.json()) as { code: string }).code, "action_unavailable");
  close();
});

test("providers.status registers through the state object and discloses no key material", async () => {
  const env: GatewayEnv = { USER_RUNTIME: runtimeNamespace(DEPLOYMENT_ENV) };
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
  const env: GatewayEnv = { USER_RUNTIME: runtimeNamespace(DEPLOYMENT_ENV) };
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
  const env: GatewayEnv = { USER_RUNTIME: runtimeNamespace(DEPLOYMENT_ENV) };
  const response = await gateway.fetch(
    actionRequest("providers.validate", { tenantId: TENANT, userId: "someone-else", connectionId: "deployment-ssu-baze" }), env);
  assert.equal(response.status, 403);
  assert.equal(((await response.json()) as { ok: boolean }).ok, false);
});
