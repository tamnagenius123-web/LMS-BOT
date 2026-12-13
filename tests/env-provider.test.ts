import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_SECRET_INVENTORY, DeploymentProviderEnv,
  deploymentSecretPresence, secretFingerprint,
} from "../packages/providers/src/env-provider.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { doSqlPort, type DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";

// Synthetic deployment material only: a fixed 32-byte wrapping key and
// four obviously-fake provider keys. Nothing here is a real credential.
const MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
const KEYS = {
  OPENAI_API_KEY: "synthetic-openai-key-be04",
  ANTHROPIC_API_KEY: "synthetic-anthropic-key-be04",
  OPENROUTER_API_KEY: "synthetic-openrouter-key-be04",
  SSU_API_KEY: "synthetic-ssu-key-be04",
};
const TENANT = "tenant-be04";
const USER = "owner-be04";

function fullEnv(): Record<string, string> {
  return { [DEPLOYMENT_MASTER_KEY_ENV]: MASTER_KEY, ...KEYS };
}

function providerEnv(env: Record<string, string | undefined>, http?: typeof fetch) {
  const { sql, close } = nodeSqlitePort();
  return { port: new DeploymentProviderEnv(sql, env, http), sql, close };
}

const sha256 = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");

test("presence reports names only, for the full inventory plus the master key", () => {
  assert.deepEqual(deploymentSecretPresence(fullEnv()), {
    LMS_BOT_MASTER_KEY: true, OPENAI_API_KEY: true, ANTHROPIC_API_KEY: true,
    OPENROUTER_API_KEY: true, SSU_API_KEY: true,
  });
  assert.deepEqual(deploymentSecretPresence({ OPENAI_API_KEY: KEYS.OPENAI_API_KEY }), {
    LMS_BOT_MASTER_KEY: false, OPENAI_API_KEY: true, ANTHROPIC_API_KEY: false,
    OPENROUTER_API_KEY: false, SSU_API_KEY: false,
  });
  assert.equal(secretFingerprint("synthetic"), sha256("synthetic"));
});

test("registration seals every configured secret and reports fingerprints, never values", (t) => {
  const { port, close } = providerEnv(fullEnv());
  t.after(close);
  const report = port.registerDeploymentConnections(TENANT, USER);
  assert.equal(report.masterKey, "present");
  assert.deepEqual(report.entries.map((e) => e.state),
    ["registered", "registered", "registered", "registered"]);
  assert.deepEqual(report.entries.map((e) => e.credentialVersion), [1, 1, 1, 1]);
  for (const spec of DEPLOYMENT_SECRET_INVENTORY) {
    const entry = report.entries.find((e) => e.envName === spec.envName)!;
    assert.equal(entry.fingerprint, sha256(KEYS[spec.envName as keyof typeof KEYS]));
  }
  const serialized = JSON.stringify(report);
  for (const value of [...Object.values(KEYS), MASTER_KEY]) assert.ok(!serialized.includes(value));
});

test("re-registration with the same env is idempotent: unchanged, no version bump", (t) => {
  const { port, close } = providerEnv(fullEnv());
  t.after(close);
  port.registerDeploymentConnections(TENANT, USER);
  const second = port.registerDeploymentConnections(TENANT, USER);
  assert.deepEqual(second.entries.map((e) => e.state),
    ["unchanged", "unchanged", "unchanged", "unchanged"]);
  assert.deepEqual(second.entries.map((e) => e.credentialVersion), [1, 1, 1, 1]);
});

test("a changed env value rotates exactly that one connection", (t) => {
  const env = fullEnv();
  const { port, close } = providerEnv(env);
  t.after(close);
  port.registerDeploymentConnections(TENANT, USER);
  env.OPENROUTER_API_KEY = "synthetic-openrouter-key-be04-rotated";
  const report = port.registerDeploymentConnections(TENANT, USER);
  const byName = new Map(report.entries.map((e) => [e.envName, e]));
  assert.equal(byName.get("OPENROUTER_API_KEY")!.state, "rotated");
  assert.equal(byName.get("OPENROUTER_API_KEY")!.credentialVersion, 2);
  assert.equal(byName.get("OPENROUTER_API_KEY")!.fingerprint, sha256("synthetic-openrouter-key-be04-rotated"));
  for (const name of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "SSU_API_KEY"]) {
    assert.equal(byName.get(name)!.state, "unchanged");
    assert.equal(byName.get(name)!.credentialVersion, 1);
  }
});

test("an absent secret registers nothing for its connection and the readback shows the gap", (t) => {
  const env = fullEnv();
  delete env.SSU_API_KEY;
  const { port, close } = providerEnv(env);
  t.after(close);
  const status = port.status(TENANT, USER);
  const ssu = status.registration.entries.find((e) => e.envName === "SSU_API_KEY")!;
  assert.equal(ssu.state, "secret_absent");
  assert.equal(ssu.fingerprint, null);
  assert.equal(status.presence.SSU_API_KEY, false);
  assert.deepEqual(status.readback.connections.map((c) => c.connection.connectionId),
    ["deployment-anthropic", "deployment-openai", "deployment-openrouter"]);
});

test("without the master key nothing is sealed, and the status readback still answers", (t) => {
  const env: Record<string, string | undefined> = { ...KEYS };
  const { port, close } = providerEnv(env);
  t.after(close);
  const report = port.registerDeploymentConnections(TENANT, USER);
  assert.equal(report.masterKey, "absent");
  assert.ok(report.entries.every((e) => e.state === "master_key_absent"));
  const status = port.status(TENANT, USER);
  assert.equal(status.readback.connections.length, 0);
});

test("validation runs the documented catalog check through the registered credential", async (t) => {
  const calls: string[] = [];
  const http = (async (url: string) => {
    calls.push(url);
    return { status: 200, json: async () => ({ data: [] }) };
  }) as unknown as typeof fetch;
  const { port, close } = providerEnv(fullEnv(), http);
  t.after(close);
  const { report } = await port.validate(TENANT, USER, "deployment-ssu-baze");
  assert.equal(report.outcome, "verified");
  assert.deepEqual(calls, ["https://factchat-cloud.mindlogic.ai/v1/gateway/models/"]);
  const status = port.status(TENANT, USER);
  const baze = status.readback.connections.find((c) => c.connection.connectionId === "deployment-ssu-baze")!;
  assert.equal(baze.capabilities.find((c) => c.capability === "generation")!.observation, "verified");
});

test("validation reports invalid when the documented check rejects the credential", async (t) => {
  const http = (async () => ({ status: 401, json: async () => ({}) })) as unknown as typeof fetch;
  const { port, close } = providerEnv(fullEnv(), http);
  t.after(close);
  const { report } = await port.validate(TENANT, USER, "deployment-openai");
  assert.equal(report.outcome, "invalid");
  assert.equal(report.connection.status, "reauth_required");
});

// Test double for the Durable Object storage surface, backed by
// node:sqlite (same pattern as tests/gateway-live-ports.test.ts).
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

test("the Durable Object hosts the port: presence, registration and ciphertext at rest", async () => {
  const storage = fakeStorage();
  const runtime = new UserRuntimeDO({ storage }, fullEnv());
  assert.equal((await runtime.providerPresence()).SSU_API_KEY, true);
  const status = await runtime.providerStatus(TENANT, USER);
  assert.deepEqual(status.readback.connections.map((c) => c.connection.connectionId),
    ["deployment-anthropic", "deployment-openai", "deployment-openrouter", "deployment-ssu-baze"]);
  // At rest under the object there is ciphertext only: the stored
  // envelope readback holds no plaintext, and the vault round-trips the
  // exact synthetic key back inside the boundary.
  const vault = new ProviderCredentialVault(doSqlPort(storage), masterKeyFromBase64(MASTER_KEY, "v1"));
  const ref = { tenantId: TENANT, userId: USER, connectionId: "deployment-ssu-baze" };
  const envelope = vault.storedEnvelope(ref)!;
  assert.ok(!JSON.stringify(envelope).includes(KEYS.SSU_API_KEY));
  assert.deepEqual(vault.retrieve(ref), { kind: "ssu-baze-api-key", apiKey: KEYS.SSU_API_KEY });
});

test("a Durable Object without env secrets registers nothing and says so", async () => {
  const runtime = new UserRuntimeDO({ storage: fakeStorage() });
  assert.equal((await runtime.providerPresence()).OPENAI_API_KEY, false);
  const report = await runtime.providerRegister(TENANT, USER);
  assert.equal(report.masterKey, "absent");
  assert.ok(report.entries.every((e) => e.state === "secret_absent"));
});
