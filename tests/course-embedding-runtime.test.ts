import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { QWEN_EMBEDDING_MODEL } from "../packages/contracts/src/provider-connection.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../packages/providers/src/env-provider.js";
import { QWEN_TOKENIZER_ASSET_PREFIX } from "../packages/runtime/src/pinned-embedding-tokenizer.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { CourseEmbeddingPolicyStore, type CourseEmbeddingPolicy } from "../workers/gateway/src/durable/course-embedding-policy.js";
import { openCourseEmbeddingRuntime } from "../workers/gateway/src/durable/course-embedding-runtime.js";
import { AppSessionStore } from "../workers/gateway/src/durable/user-runtime-do.js";

test("runtime opens only funded current owners and uses the same durable ledger for synthetic foreground embedding", async () => {
  const directory = mkdtempSync(join(tmpdir(), "course-runtime-")), path = join(directory, "runtime.sqlite");
  let db = nodeSqlitePort(path);
  try {
    const owner = { tenantId: "ssu", userId: "fixture" }, digest = "a".repeat(64);
    const env = { [DEPLOYMENT_MASTER_KEY_ENV]: Buffer.alloc(32, 7).toString("base64") };
    const funded: CourseEmbeddingPolicy = { ledgerId: "fixture-existing-paid-account", capUSD: 5, subBudgetsUSD: { embedding: 0.1 },
      connectionId: "approved", credentialVersion: 1, model: QWEN_EMBEDDING_MODEL, modelRevision: "fixture-model",
      tokenizerRevision: "hf-tokenizers-js-0.2.0/qwen3-embedding-8b/1d8ad4ca9b3dd8059ad90a75d4983776a23d44af",
      priceSnapshot: "fixture-terms", billing: "openrouter-credits", endpoint: "nebius", providerName: "Nebius",
      startsAtMs: 1000, endsAtMs: 5000, usdPerMillion: 0.02, upperUSDPerMillion: 0.03 };
    const session = { ...owner, studentMemoryVerified: true, enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" };
    const assets = new MemoryObjectStore();
    const axis = Array.from({ length: 1024 }, (_, index) => Number(index === 0));
    const sessions = () => new AppSessionStore(db.sql);
    const policies = () => new CourseEmbeddingPolicyStore(db.sql);
    const credentials = () => new ProviderCredentialVault(db.sql, masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
    const connections = new ConnectionService(db.sql, { credentials: credentials(), checks: { async check() { return null; } } });
    const ref = { ...owner, connectionId: funded.connectionId };
    credentials().store(ref, { kind: "openrouter-api-key", apiKey: "synthetic-fixture" });
    connections.registerConnection({ ...ref, provider: "openrouter", credentialKind: "api-key", secretRef: "fixture-envelope",
      credentialVersion: 1, status: "active", routeRevision: 0, pricingRevision: funded.priceSnapshot, capabilityObservations: {} });
    await sessions().putSession(digest, session);
    let sends = 0, clock = 2000;
    const open = () => openCourseEmbeddingRuntime(owner, digest, { sql: db.sql, env, readSession: id => sessions().current(id), assets,
      now: () => clock, http: async (_url, init) => {
        sends++;
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body.provider.only, ["nebius"]);
        assert.equal(body.input.length, 1);
        assert.ok(body.input[0].endsWith("Query: hello"));
        // Pinned tokenizer CLI count for this complete instruction and one-word query.
        const tokens = 37;
        return Response.json({ id: "gen-test", provider: "Nebius", model: QWEN_EMBEDDING_MODEL,
          data: [{ index: 0, embedding: axis }], usage: { prompt_tokens: tokens, cost: tokens * 0.02 / 1e6, is_byok: false } });
      } });
    assert.equal(await open(), null);
    policies().register(owner, funded);
    assert.equal(await open(), null);
    assert.equal(connections.switchRoute(owner.tenantId, owner.userId, "embedding", funded.connectionId).status, "switched");
    assert.equal(await open(), null); // vocabulary not installed
    await assets.put(QWEN_TOKENIZER_ASSET_PREFIX + "tokenizer.json.gz", new Uint8Array([1, 2]));
    assert.equal(await open(), null);
    for (const name of ["tokenizer.json.gz", "tokenizer_config.json.gz"]) {
      await assets.put(QWEN_TOKENIZER_ASSET_PREFIX + name, await readFile(new URL("../packages/runtime/assets/qwen3-embedding-8b/" + name, import.meta.url)));
    }
    const runtime = await open();
    assert.ok(runtime);
    const request = { attemptId: "original-query", index: runtime.profile, items: [{ role: "query", text: "hello" }] } as const;
    const meter = () => new SqlitePaidCounter(db.sql, funded.ledgerId, () => "1970-01-01", { capUSD: 5, subBudgetsUSD: funded.subBudgetsUSD });
    await meter().run(0.1, async () => ({ value: true, accountedUSD: 0.1 }));
    assert.equal((await runtime.embed(request, async () => true)).mode, "dense");
    assert.deepEqual(meter().receipts().map(row => row.route).sort(), ["embedding", null].sort());
    assert.equal(sends, 1);
    db.close(); db = nodeSqlitePort(path);
    const reopened = await open();
    assert.ok(reopened);
    assert.deepEqual(await reopened.embed(request, async () => true), { mode: "lexical", reason: "prior-attempt" });
    assert.equal(sends, 1);
    // The other paid stage consumes the shared balance. The route partition alone would still fit the next query.
    await meter().run(4.899999, async () => ({ value: true, accountedUSD: 4.899999 }));
    assert.deepEqual(await reopened.embed({ ...request, attemptId: "at-cap" }, async () => true), { mode: "lexical", reason: "budget" });
    assert.equal(sends, 1);
    assert.throws(() => policies().register(owner, { ...funded, ledgerId: "fresh-limit" }), /cannot change/);
    assert.throws(() => policies().register({ ...owner, userId: "peer" }, funded), /UNIQUE/);
    const foreign = { ...session, userId: "peer" };
    await sessions().putSession(digest, foreign);
    assert.equal(await open(), null);
    assert.equal((await reopened.embed({ ...request, attemptId: "switched" }, async () => true)).mode, "lexical");
    await sessions().putSession(digest, session);
    const changed = await reopened.embed({ ...request, attemptId: "changed" }, async () => { policies().withdraw(owner); return true; });
    assert.equal(changed.mode, "lexical");
    assert.equal(await open(), null);
    policies().register(owner, { ...funded, tokenizerRevision: "wrong-tokenizer" });
    assert.equal(await open(), null);
    policies().register(owner, funded); clock = funded.endsAtMs;
    assert.equal(await open(), null);
    assert.equal(sends, 1);
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});
