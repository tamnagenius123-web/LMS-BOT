import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { OPENAI_EMBEDDING_MODEL } from "../packages/contracts/src/provider-connection.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../packages/providers/src/env-provider.js";
import { loadEmbeddingTokenizer } from "../packages/runtime/src/embedding-tokenizers.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { CourseEmbeddingPolicyStore, type CourseEmbeddingPolicy } from "../workers/gateway/src/durable/course-embedding-policy.js";
import type { CourseEmbeddingBindings } from "../workers/gateway/src/durable/course-embedding-runtime.js";
import { semanticNotebook } from "../workers/gateway/src/durable/notebook-semantic.js";
import { UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import { AppSessionStore } from "../workers/gateway/src/durable/user-runtime-do.js";
import { seedNotebookOriginal } from "./student-notebook-fixture.js";

test("a real notebook prepares one paid batch per intent, yields to foreground, and checks the generation before disclosure", async () => {
  const dir = mkdtempSync(join(tmpdir(), "semantic-notebook-")), path = join(dir, "runtime.sqlite");
  let db = nodeSqlitePort(path);
  const index = nodeSqlitePort(join(dir, "knowledge.sqlite"));
  try {
    const owner = { tenantId: "ssu", userId: "fixture" }, digest = "c".repeat(64);
    const env = { [DEPLOYMENT_MASTER_KEY_ENV]: Buffer.alloc(32, 7).toString("base64") };
    const tokenizer = await loadEmbeddingTokenizer(OPENAI_EMBEDDING_MODEL);
    const policy: CourseEmbeddingPolicy = { connectionId: "my-api", credentialVersion: 1,
      capUSD: 5, subBudgetsUSD: { embedding: 0.1 }, ledgerId: "existing-billing-account",
      model: OPENAI_EMBEDDING_MODEL, modelRevision: "fixture", priceSnapshot: "test-price",
      startsAtMs: 1, endsAtMs: 1e7, usdPerMillion: 0.02, upperUSDPerMillion: 0.02,
      billing: "direct-openai", endpoint: "openai", tokenizerRevision: tokenizer.revision };
    const creds = new ProviderCredentialVault(db.sql, masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
    const connections = new ConnectionService(db.sql, { credentials: creds, checks: { async check() { return null; } } });
    const ref = { ...owner, connectionId: policy.connectionId };
    creds.store(ref, { kind: "openai-api-key", apiKey: "synthetic-test-only" });
    connections.registerConnection({ ...ref, provider: "openai", credentialKind: "api-key", credentialVersion: 1, routeRevision: 0,
      status: "active", pricingRevision: policy.priceSnapshot, secretRef: "fixture", capabilityObservations: {} });
    assert.equal(connections.switchRoute(owner.tenantId, owner.userId, "embedding", ref.connectionId).status, "switched");
    new CourseEmbeddingPolicyStore(db.sql).register(owner, policy);
    await new AppSessionStore(db.sql).putSession(digest, { ...owner, studentMemoryVerified: true, enabledCapabilities: ["read-source"],
      revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" });

    const objects = new MemoryObjectStore(), vault = new VaultStore(objects), access = new ObservedNotebookOriginals(objects, vault);
    const docs = await Promise.all(["course-a", "course-b"].map(id => seedNotebookOriginal(vault, access, owner, id, true, id, "notice")));
    const { sourceSet } = await new NotebookSourceSetRepository(objects, vault, null, owner, access).publishSourceSet({
      tenantId: owner.tenantId, notebookId: "spring", sources: docs.map(r => ({ ...r, tenantId: owner.tenantId })) });
    const knowledge = new UserKnowledgeMemory(index.sql, objects, async tenant => tenant === owner.tenantId);
    const common = { notebookId: "spring", sourceSetRevisionId: sourceSet.revisionId };
    let clock = 10, docCalls = 0, queryCalls = 0;
    let atDocument: (() => Promise<void>) | undefined;
    const bindings = (): CourseEmbeddingBindings => ({ sql: db.sql, env, readSession: d => new AppSessionStore(db.sql).current(d),
      now: () => clock, http: async (_url, opts) => {
        const inputs: string[] = JSON.parse(String(opts?.body)).input;
        const query = inputs[0] === "schedule";
        if (query) queryCalls++;
        else { docCalls++; await atDocument?.(); }
        return Response.json({ model: OPENAI_EMBEDDING_MODEL, usage: { prompt_tokens: inputs.reduce((total, text) => total + tokenizer.countInput(text), 0) },
          data: inputs.map((_, i) => ({ index: i, embedding: Array.from({ length: 1024 }, (_v, j) => Number(j === 0)) })) },
        { headers: { "x-request-id": "req-fixture" } });
      } });
    const prepare = (requestId: string) => semanticNotebook(owner, digest, { ...common, requestId, kind: "prepare" }, bindings(), knowledge);
    const query = (requestId: string) => semanticNotebook(owner, digest, { ...common, requestId, kind: "query", query: "schedule", limit: 5 }, bindings(), knowledge);
    assert.deepEqual(await query("no-coverage"), { kind: "query", receipt: null });
    assert.deepEqual([docCalls, queryCalls], [0, 0]);
    assert.deepEqual(await prepare("first"), { kind: "prepare", state: "more" });
    db.close(); db = nodeSqlitePort(path);
    assert.deepEqual(await prepare("first"), { kind: "prepare", state: "more" });
    assert.deepEqual([docCalls, queryCalls], [1, 0]);

    // Keep an ordinary foreground query at its current source-set check while a prepare request reaches admission.
    const activeSelection = knowledge.notebookRevisionCurrent.bind(knowledge);
    function pauseSelectionRead() {
      let enter!: () => void, release!: () => void;
      const entered = new Promise<void>(r => { enter = r; }), wait = new Promise<void>(r => { release = r; });
      knowledge.notebookRevisionCurrent = async (...args) => {
        knowledge.notebookRevisionCurrent = activeSelection; enter(); await wait; return activeSelection(...args);
      };
      return { entered, release };
    }
    const pending = pauseSelectionRead(), foreground = query("on-screen");
    await pending.entered;
    try { assert.deepEqual(await prepare("yield"), { kind: "prepare", state: "more" }); }
    finally { pending.release(); }
    assert.deepEqual(await foreground, { kind: "query", receipt: null });
    assert.deepEqual([docCalls, queryCalls], [1, 0]);

    db.sql.run("INSERT INTO notebook_foreground VALUES(?,?,?,?)", owner.tenantId, owner.userId, "interrupted-worker", clock + 50);
    assert.deepEqual(await prepare("after-crash"), { kind: "prepare", state: "more" });
    clock += 51;
    // Priority arrives after the document was sent. The paid response must still be published.
    let later: ReturnType<typeof query> | undefined, stop: (() => void) | undefined;
    atDocument = async () => {
      const wait = pauseSelectionRead(); stop = wait.release;
      later = query("during-provider-response"); await wait.entered;
    };
    try { assert.deepEqual(await prepare("after-crash"), { kind: "prepare", state: "ready" }); }
    finally { stop?.(); }
    assert.equal((await later)?.kind, "query");
    assert.deepEqual([docCalls, queryCalls], [2, 1]);
    assert.deepEqual(await prepare("all-done"), { kind: "prepare", state: "ready" });
    const first = await query("ready-query");
    assert.ok(first.kind === "query" && first.receipt?.hits.length === 2 && first.indexRevision);
    const current = () => semanticNotebook(owner, digest, { ...common, requestId: "read", kind: "current", indexRevision: first.indexRevision! }, bindings(), knowledge);
    assert.deepEqual(await current(), { kind: "current", current: true });
    // Restoring one database alone must not let a stale completeness marker authorize another purchase.
    index.sql.run("DELETE FROM notebook_dense_vector WHERE source=?", docs[1]!.artifactId);
    assert.deepEqual(await current(), { kind: "current", current: false });
    assert.deepEqual(await query("recovered-partial"), { kind: "query", receipt: null });
    assert.deepEqual([docCalls, queryCalls], [2, 2]);
    new CourseEmbeddingPolicyStore(db.sql).register(owner, { ...policy, modelRevision: "replacement" });
    assert.deepEqual(await current(), { kind: "current", current: false });
    assert.deepEqual([docCalls, queryCalls], [2, 2]);
    assert.equal(db.sql.rows("SELECT 1 FROM notebook_foreground").length, 0);
  } finally { db.close(); index.close(); rmSync(dir, { recursive: true, force: true }); }
});
