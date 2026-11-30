import assert from "node:assert/strict";
import test from "node:test";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { LearnerMemoryStore } from "../packages/vault/src/learner-memory/store.js";
import { EpisodicMemoryStore } from "../packages/vault/src/learner-memory/episodes.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { MemoryBroker } from "../workers/gateway/src/memory-broker.js";
import { knowledgePort, knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import gateway from "../workers/gateway/src/index.js";

test("gateway routes a verified student's exact decision into its private knowledge shard and keeps runtime content-free", async t => {
  const db = nodeSqlitePort(), runtime = nodeSqlitePort();
  t.after(db.close); t.after(runtime.close);
  const objects = r2ObjectStore(fakeR2Bucket());
  const owner = { tenantId: "ssu", userId: "first" };
  const episodes = new EpisodicMemoryStore(db.sql, objects);
  await episodes.capture(owner, { ...owner, episode: { tenantId: owner.tenantId, sessionId: "source", turnRevision: "turn" },
    evidence: { tenantId: owner.tenantId, artifactId: "fixture-episode", revisionId: "fixture-rev", anchor: { kind: "body" } },
    source: "conversation", permission: "permitted", text: "Synthetic learning request", recordedAt: new Date().toISOString(),
    pinned: true, scope: { kind: "user" }, entryKind: "preference" });
  const producer = new MemoryBroker(db.sql, new LearnerMemoryStore(new VaultStore(objects), objects), episodes,
    { async generate() { return { text: '{"statement":"My synthetic preference","reason":"Synthetic request"}',
    provider: "openai", model: "synthetic", effort: "low", receipt: { providerRequestId: "synthetic",
      inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } }; } });
  const pending = await producer.handle(owner, { action: "propose", operationId: "suggestion", requestId: "fixture",
    sessionId: "source", turnRevision: "turn" });
  assert.equal(pending.state, "pending");
  const shard = await knowledgeShard(owner.tenantId);
  const open = () => new UserKnowledgeMemory(db.sql, objects, async tenant => await knowledgeShard(tenant) === shard);
  let knowledge = open(), actor = { ...owner };
  const env = { APP_SESSIONS: { async readSession() { return { ...actor, studentMemoryVerified: true,
    enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
    MEMORY_AUDIT: new SqliteAudit(runtime.sql), USER_KNOWLEDGE: { idFromName: (name: string) => name, get(id: { toString(): string }) {
      assert.equal(id.toString(), shard);
      return knowledge;
    } } };
  const origin = "https://knowledge.example";
  const send = async (path: string, body: object) => {
    const res = await gateway.fetch(new Request(origin + path, { method: "POST", headers: { origin,
      cookie: "__Host-lms-session=" + "x".repeat(43) }, body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }) }), env);
    return { status: res.status, data: await res.json() };
  };
  const first = await send("/memory/review", {});
  assert.equal(first.status, 200);
  const [presented] = first.data.items;
  const keep = { action: "keep", operationId: presented.operationId, artifactId: presented.artifactId,
    revisionId: presented.revisionId, contentHash: presented.contentHash };
  actor = { ...owner, userId: "second" };
  assert.deepEqual((await send("/memory/review", {})).data.items, []);
  assert.equal((await send(first.data.decisionPath, keep)).status, 404);
  actor = owner;
  assert.equal((await send(first.data.decisionPath, keep)).status, 200);
  knowledge = open();
  assert.equal((await send("/memory/review", {})).data.items[0].state, "confirmed");
  const search = { action: "search", scope: { kind: "user" }, query: "Synthetic", limit: 2 };
  assert.equal((await send("/memory/episodes", search)).data.episodes.length, 1);
  const sparse = knowledgePort(env.USER_KNOWLEDGE);
  const [block] = await sparse.discoverBlocks(owner, { kind: "user" }, "Synthetic", 4);
  assert.equal(block?.provenance.state, "derived");
  assert.equal(block?.leaves[0]?.kind, "episode");
  assert.equal((await send("/memory/episodes", { action: "retain", sessionId: "missing", turnRevision: "turn" })).status, 503);
  assert.equal((await send(first.data.decisionPath, { action: "delete", operationId: presented.operationId,
    artifactId: presented.artifactId, deletionId: "erase-both", includeEpisodes: true })).data.state, "deleted");
  knowledge = open();
  assert.deepEqual((await send("/memory/review", {})).data.items, []);
  assert.deepEqual((await send("/memory/episodes", search)).data.episodes, []);
  assert.deepEqual(await sparse.discoverBlocks(owner, { kind: "user" }, "Synthetic", 4), []);
  await assert.rejects(knowledge.discoverBlocks({ ...owner, tenantId: "other" }, { kind: "user" }, "Synthetic", 4), /shard/);
  await assert.rejects(knowledge.review({ ...owner, tenantId: "other" }, ""), /shard/);
  assert.equal((await knowledge.handle(owner, { action: "propose", operationId: "unavailable", requestId: "drop",
    sessionId: "other", turnRevision: "other" })).status, 503);
  assert.equal(db.sql.rows("SELECT op FROM memory_proposals WHERE op='unavailable'").length, 0);
  assert.equal(runtime.sql.rows("SELECT name FROM sqlite_master WHERE name IN ('memory_proposals','learner_entries','episodes')").length, 0);
});
