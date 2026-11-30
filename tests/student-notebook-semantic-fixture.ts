import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { OPENAI_EMBEDDING_MODEL } from "../packages/contracts/src/provider-connection.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../packages/providers/src/env-provider.js";
import { loadPinnedEmbeddingTokenizer } from "../packages/runtime/src/pinned-embedding-tokenizer.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../packages/vault/src/sql.js";
import { CourseEmbeddingPolicyStore, type CourseOwner } from "../workers/gateway/src/durable/course-embedding-policy.js";
import type { knowledgePort } from "../workers/gateway/src/durable/user-knowledge.js";
import { AppSessionStore, UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";

/** Only the provider transport is synthetic. The gateway RPC resolves the real owner policy, meter and knowledge shard. */
export async function fundedNotebookRuntime(sql: SqlPort, owner: CourseOwner, knowledge: ReturnType<typeof knowledgePort>) {
  const env = { [DEPLOYMENT_MASTER_KEY_ENV]: Buffer.alloc(32, 4).toString("base64") };
  const digest = createHash("sha256").update("f".repeat(43)).digest("hex");
  const credentials = new ProviderCredentialVault(sql, masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
  const connections = new ConnectionService(sql, { credentials, checks: { async check() { return null; } } });
  const route = { ...owner, connectionId: "fixture-paid-route" };
  credentials.store(route, { kind: "openai-api-key", apiKey: "synthetic-transport-only" });
  connections.registerConnection({ ...route, provider: "openai", credentialKind: "api-key", secretRef: "fixture-secret-ref",
    credentialVersion: 1, status: "active", routeRevision: 0, pricingRevision: "fixture-price", capabilityObservations: {} });
  assert.equal(connections.switchRoute(owner.tenantId, owner.userId, "embedding", route.connectionId).status, "switched");
  const tokenizer = await loadPinnedEmbeddingTokenizer(OPENAI_EMBEDDING_MODEL, async () => null);
  const now = Date.now(), ledger = "synthetic-notebook-ledger";
  const policy = new CourseEmbeddingPolicyStore(sql);
  policy.register(owner, { ledgerId: ledger, capUSD: 5, subBudgetsUSD: { embedding: 0.1 },
    connectionId: route.connectionId, credentialVersion: 1, model: OPENAI_EMBEDDING_MODEL, modelRevision: "fixture-openai",
    tokenizerRevision: tokenizer.revision, priceSnapshot: "fixture-price", billing: "direct-openai", endpoint: "openai",
    startsAtMs: now - 60_000, endsAtMs: now + 3_600_000, usdPerMillion: 0.02, upperUSDPerMillion: 0.03 });
  const sessions = new AppSessionStore(sql);
  const setUser = (userId: string) => sessions.putSession(digest, { ...owner, userId, studentMemoryVerified: true,
    enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" });
  await setUser(owner.userId);
  const calls: string[][] = [];
  const hooks = { beforeResponse: async () => {} };
  const http: typeof fetch = async (url, options) => {
    assert.equal(String(url), "https://api.openai.com/v1/embeddings");
    const { input, model } = JSON.parse(String(options?.body)) as { input: string[]; model: string };
    assert.equal(model, OPENAI_EMBEDDING_MODEL);
    calls.push(input);
    await hooks.beforeResponse();
    const vector = Array.from({ length: 1024 }, (_, i) => Number(i === 0));
    return Response.json({ model, data: input.map((_, index) => ({ index, embedding: vector })),
      usage: { prompt_tokens: input.reduce((n, text) => n + tokenizer.countInput(text), 0) } },
    { headers: { "x-request-id": "fixture-" + calls.length } });
  };
  const ports = { APP_SESSIONS: sessions, USER_RUNTIME: { idFromName: (name: string) => name, get() {
    // A new DO facade per RPC shares the same persistent SQLite, as after an eviction.
    return new UserRuntimeDO({ storage: { sql: { exec(query, ...params) {
      const rows = sql.rows(query, ...params);
      return { toArray: () => rows };
    } }, transactionSync: operation => sql.transaction(operation) } }, env, { http, knowledge });
  } } };
  return { ports, calls, hooks, setUser, digest, withdraw: () => policy.withdraw(owner), revokeCredential: () => credentials.revoke(route),
    receipts: () => sql.rows("SELECT name FROM sqlite_master WHERE type='table' AND name='paid_receipts'").length
      ? sql.rows("SELECT status FROM paid_receipts WHERE tenant=?", ledger) : [] };
}
