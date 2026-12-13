import assert from "node:assert/strict";
import test from "node:test";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import type { ProviderCredentialPayload } from "../packages/contracts/src/provider-credentials.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import {
  ConnectionService, ConnectionServiceRefusal, documentedValidationChecks,
} from "../packages/providers/src/connection-service.js";

// BK05.1 — connection and status API. Synthetic fixtures only: no real
// tenant, user, connection, or key values, and the fake fetch below is
// the only network surface — it records every URL so tests can prove
// validation never buys inference (no generation endpoint is ever hit).

const KEY = Buffer.alloc(32, 7).toString("base64");
const TENANT = "tenant-a";
const USER = "user-a";

const OPENAI_KEY: ProviderCredentialPayload = { kind: "openai-api-key", apiKey: "synthetic-openai-key-1001" };
const OPENAI_KEY_2: ProviderCredentialPayload = { kind: "openai-api-key", apiKey: "synthetic-openai-key-1002" };
const OPENROUTER_KEY: ProviderCredentialPayload = { kind: "openrouter-api-key", apiKey: "synthetic-openrouter-key-1003" };
const CHATGPT: ProviderCredentialPayload = {
  kind: "chatgpt-sign-in", accessToken: "oauth-access-synthetic-1004", refreshToken: "oauth-refresh-synthetic-1005",
};

function connection(overrides: Partial<ProviderConnection> = {}): ProviderConnection {
  return {
    connectionId: "conn-openai-1", tenantId: TENANT, userId: USER,
    provider: "openai", credentialKind: "api-key", secretRef: "conn-openai-1",
    credentialVersion: 1, status: "active", capabilityObservations: {},
    pricingRevision: null, routeRevision: 0, ...overrides,
  };
}

interface FakeReply { status: number; body?: unknown }
function fakeFetch(routes: Record<string, FakeReply>) {
  const calls: string[] = [];
  const http = (async (input: unknown) => {
    const url = String(input);
    calls.push(url);
    const reply = routes[url];
    if (!reply) return new Response(JSON.stringify({ error: "unrouted" }), { status: 404 });
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  }) as unknown as typeof fetch;
  return { http, calls };
}

function setup(http?: typeof fetch) {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const service = new ConnectionService(sql, {
    credentials: vault, checks: documentedValidationChecks(http ?? (async () => new Response("{}", { status: 200 }))),
  });
  return { sql, close, vault, service };
}

const refOf = (c: ProviderConnection) => ({ tenantId: c.tenantId, userId: c.userId, connectionId: c.connectionId });

test("readback for a user with no connections reports every capability as a gap", () => {
  const s = setup();
  try {
    const readback = s.service.statusReadback(TENANT, USER);
    assert.deepEqual(readback.connections, []);
    assert.deepEqual(readback.gaps.map(g => g.capability), ["generation", "decider", "lecture-stt", "transcription", "image", "embedding"]);
    assert.ok(readback.gaps.every(g => g.code === "no_connection"));
  } finally { s.close(); }
});

test("validation verifies through the documented model check and never calls a generation endpoint", async () => {
  const { http, calls } = fakeFetch({ "https://api.openai.com/v1/models": { status: 200, body: { data: [] } } });
  const s = setup(http);
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    const report = await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(report.outcome, "verified");
    assert.equal(report.connection.capabilityObservations.generation, "verified");
    assert.deepEqual(calls, ["https://api.openai.com/v1/models"]);
    const readback = s.service.statusReadback(TENANT, USER);
    const gen = readback.connections[0]!.capabilities.find(c => c.capability === "generation")!;
    assert.equal(gen.effective, "ready");
    assert.equal(gen.verified, true);
  } finally { s.close(); }
});

test("a missing validation permission leaves the capability unverified — it does not prove the key invalid", async () => {
  const { http } = fakeFetch({ "https://api.openai.com/v1/models": { status: 403, body: { error: "insufficient permissions" } } });
  const s = setup(http);
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    const report = await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(report.outcome, "unverified");
    // The no-inference rule: status and observations carry no conclusion.
    assert.equal(report.connection.status, "active");
    assert.equal(report.connection.capabilityObservations.generation, undefined);
  } finally { s.close(); }
});

test("a credential rejected by the documented check is observed invalid and requires reauth", async () => {
  const { http } = fakeFetch({ "https://api.openai.com/v1/models": { status: 401, body: { error: "invalid api key" } } });
  const s = setup(http);
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    const report = await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(report.outcome, "invalid");
    assert.equal(report.connection.status, "reauth_required");
    const readback = s.service.statusReadback(TENANT, USER);
    const gen = readback.connections[0]!.capabilities.find(c => c.capability === "generation")!;
    assert.equal(gen.effective, "blocked");
    assert.equal(readback.routes.find(r => r.capability === "generation")!.resolution?.status, undefined);
  } finally { s.close(); }
});

test("validation with no stored credential reports credential_missing and requires reauth, with no network call", async () => {
  const { http, calls } = fakeFetch({});
  const s = setup(http);
  try {
    const conn = connection();
    s.service.registerConnection(conn);
    const report = await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(report.outcome, "credential_missing");
    assert.equal(report.connection.status, "reauth_required");
    assert.deepEqual(calls, []);
  } finally { s.close(); }
});

test("OpenRouter validation makes Decider and STT capability status explicit from the model list", async () => {
  const { http, calls } = fakeFetch({
    "https://openrouter.ai/api/v1/auth/key": { status: 200, body: { data: { usage: 1, limit: null } } },
    "https://openrouter.ai/api/v1/models": {
      status: 200,
      body: { data: [{ id: "perplexity/pplx-decider-v1.3" }, { id: "openai/gpt-6.1-terra" }] },
    },
  });
  const s = setup(http);
  try {
    const conn = connection({
      connectionId: "conn-or-1", provider: "openrouter", secretRef: "conn-or-1",
    });
    s.vault.store(refOf(conn), OPENROUTER_KEY);
    s.service.registerConnection(conn);
    const report = await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(report.outcome, "verified");
    assert.equal(report.connection.capabilityObservations.decider, "verified");
    // The pinned STT model is absent from the served list: observed
    // unavailable, not silently assumed.
    assert.equal(report.connection.capabilityObservations["lecture-stt"], "unavailable");
    assert.ok(calls.every(u => !u.includes("chat/completions") && !u.includes("decisions")));
    const readback = s.service.statusReadback(TENANT, USER);
    assert.equal(readback.gaps.find(g => g.capability === "lecture-stt")?.code, "missing_route");
    assert.equal(readback.gaps.find(g => g.capability === "decider"), undefined);
    // General transcription is not observed by this check, and the
    // active OpenRouter connection resolves it — no gap is reported.
    assert.equal(report.connection.capabilityObservations.transcription, undefined);
    assert.equal(readback.gaps.find(g => g.capability === "transcription"), undefined);
  } finally { s.close(); }
});

test("OpenRouter credit exhaustion pauses the connection's capabilities together", async () => {
  const { http } = fakeFetch({
    "https://openrouter.ai/api/v1/auth/key": { status: 200, body: { data: { usage: 50, limit: 50 } } },
    "https://openrouter.ai/api/v1/models": { status: 200, body: { data: [] } },
  });
  const s = setup(http);
  try {
    const conn = connection({ connectionId: "conn-or-1", provider: "openrouter", secretRef: "conn-or-1" });
    s.vault.store(refOf(conn), OPENROUTER_KEY);
    s.service.registerConnection(conn);
    const report = await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(report.outcome, "quota_exhausted");
    assert.equal(report.connection.status, "paused");
  } finally { s.close(); }
});

test("ChatGPT sign-in has no documented non-generation check: validation is unverified and makes no call", async () => {
  const { http, calls } = fakeFetch({});
  const s = setup(http);
  try {
    const conn = connection({
      connectionId: "conn-cg-1", credentialKind: "chatgpt-sign-in", secretRef: "conn-cg-1",
    });
    s.vault.store(refOf(conn), CHATGPT);
    s.service.registerConnection(conn);
    const report = await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(report.outcome, "unverified");
    assert.deepEqual(calls, []);
    const readback = s.service.statusReadback(TENANT, USER);
    const gen = readback.connections[0]!.capabilities.find(c => c.capability === "generation")!;
    assert.equal(gen.effective, "unverified");
  } finally { s.close(); }
});

test("route switching records the selection and bumps revisions; a refused switch changes nothing", () => {
  const s = setup();
  try {
    const a = connection();
    const b = connection({ connectionId: "conn-openai-2", secretRef: "conn-openai-2" });
    s.service.registerConnection(a);
    s.service.registerConnection(b);
    const switched = s.service.switchRoute(TENANT, USER, "generation", b.connectionId);
    assert.equal(switched.status, "switched");
    if (switched.status === "switched") {
      assert.equal(switched.selection.connectionId, b.connectionId);
      assert.equal(switched.selection.revision, 1);
    }
    assert.equal(s.service.getConnection(TENANT, USER, b.connectionId)!.routeRevision, 1);
    // OpenAI cannot serve the Decider: typed refusal, selection untouched.
    const refused = s.service.switchRoute(TENANT, USER, "decider", b.connectionId);
    assert.equal(refused.status, "refused");
    if (refused.status === "refused") assert.equal(refused.code, "missing_route");
    const readback = s.service.statusReadback(TENANT, USER);
    const gen = readback.routes.find(r => r.capability === "generation")!;
    assert.equal(gen.selectedConnectionId, b.connectionId);
    assert.equal(gen.resolution?.status, "resolved");
    assert.equal(readback.routes.find(r => r.capability === "decider")!.selectedConnectionId, null);
  } finally { s.close(); }
});

test("route switching to a paused connection refuses with connection_not_active", () => {
  const s = setup();
  try {
    const paused = connection({ status: "paused" });
    s.service.registerConnection(paused);
    const refused = s.service.switchRoute(TENANT, USER, "generation", paused.connectionId);
    assert.equal(refused.status, "refused");
    if (refused.status === "refused") assert.equal(refused.code, "connection_not_active");
    assert.equal(s.service.statusReadback(TENANT, USER).routes[0]!.selectedConnectionId, null);
  } finally { s.close(); }
});

test("reconnect rotates the credential, reactivates the connection and resets observations", async () => {
  const { http } = fakeFetch({ "https://api.openai.com/v1/models": { status: 401, body: {} } });
  const s = setup(http);
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    await s.service.validateConnection(TENANT, USER, conn.connectionId);
    assert.equal(s.service.getConnection(TENANT, USER, conn.connectionId)!.status, "reauth_required");
    const updated = s.service.reconnect(TENANT, USER, conn.connectionId, OPENAI_KEY_2);
    assert.equal(updated.status, "active");
    assert.equal(updated.credentialVersion, 2);
    assert.deepEqual(updated.capabilityObservations, {});
    assert.equal(s.vault.currentVersion(refOf(conn)), 2);
    assert.deepEqual(s.vault.retrieve(refOf(conn), 2), OPENAI_KEY_2);
  } finally { s.close(); }
});

test("reconnect with a payload of another kind refuses and stores nothing", () => {
  const s = setup();
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    assert.throws(
      () => s.service.reconnect(TENANT, USER, conn.connectionId, OPENROUTER_KEY),
      (e: unknown) => e instanceof ConnectionServiceRefusal && e.code === "credential_kind_mismatch",
    );
    assert.equal(s.vault.currentVersion(refOf(conn)), 1);
    assert.equal(s.service.getConnection(TENANT, USER, conn.connectionId)!.status, "active");
  } finally { s.close(); }
});

test("disconnect revokes the envelope, disables the connection and clears its route selections", () => {
  const s = setup();
  try {
    const conn = connection();
    s.vault.store(refOf(conn), OPENAI_KEY);
    s.service.registerConnection(conn);
    s.service.switchRoute(TENANT, USER, "generation", conn.connectionId);
    const updated = s.service.disconnect(TENANT, USER, conn.connectionId);
    assert.equal(updated.status, "disabled");
    assert.equal(s.vault.retrieve(refOf(conn)), null);
    const readback = s.service.statusReadback(TENANT, USER);
    assert.equal(readback.routes.find(r => r.capability === "generation")!.selectedConnectionId, null);
    assert.equal(readback.gaps.find(g => g.capability === "generation")?.code, "connection_not_active");
  } finally { s.close(); }
});

test("connections are tenant-scoped: another tenant's connection is unknown to every operation", async () => {
  const s = setup();
  try {
    const conn = connection();
    s.service.registerConnection(conn);
    assert.equal(s.service.getConnection("tenant-b", USER, conn.connectionId), null);
    assert.deepEqual(s.service.listConnections("tenant-b", USER), []);
    const refused = s.service.switchRoute("tenant-b", USER, "generation", conn.connectionId);
    assert.equal(refused.status, "refused");
    if (refused.status === "refused") assert.equal(refused.code, "unknown_connection");
    await assert.rejects(
      () => s.service.validateConnection("tenant-b", USER, conn.connectionId),
      (e: unknown) => e instanceof ConnectionServiceRefusal && e.code === "unknown_connection",
    );
  } finally { s.close(); }
});

test("U79: markRefused marks only the refused credential version, and a newly saved key is left active", async () => {
  const { close, vault, service } = setup();
  try {
    const conn = connection({ provider: "openrouter", connectionId: "conn-openrouter-1", secretRef: "conn-openrouter-1" });
    vault.store(refOf(conn), OPENROUTER_KEY); service.registerConnection(conn);
    const status = () => service.getConnection(TENANT, USER, conn.connectionId)?.status;
    service.markRefused(TENANT, USER, conn.connectionId, 1);
    assert.equal(status(), "reauth_required");
    const replaced = service.reconnect(TENANT, USER, conn.connectionId, { ...OPENROUTER_KEY, apiKey: "synthetic-openrouter-key-1006" });
    assert.equal(replaced.status, "active");
    service.markRefused(TENANT, USER, conn.connectionId, 1);
    assert.equal(status(), "active", "a refusal of the old version never marks the key saved after it");
    service.markRefused(TENANT, USER, "conn-unknown", 1);
    assert.equal(service.getConnection(TENANT, USER, "conn-unknown"), null);
  } finally { close(); }
});
