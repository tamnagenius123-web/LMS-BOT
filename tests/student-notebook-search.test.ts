import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import { hashValue } from "../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import gateway from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

async function scenario(t: TestContext) {
  const owner = { tenantId: "ssu", userId: "student-a" };
  const data: RawItem = { tenantId: owner.tenantId, courseKey: "korean", kind: "notice",
    itemId: "item", sourceId: "lms", title: "시험 안내", body: "# 범위\n중간고사에는 3장이 포함됩니다.",
    attachments: [], modifiedAt: "2026-11-20", sourceLocator: "fixture-private-location", bodyFetched: true };
  const item: Artifact<RawItem> = { tenantId: owner.tenantId, artifactId: "course-item", revisionId: "r1",
    schemaVersion: "1", kind: "RawItem", courseKey: data.courseKey, observedAt: "2026-11-20", state: "complete",
    producer: { pluginId: "lms-watch", version: "1", runId: "r1", release: "1" },
    provenance: { state: "original", sourceLocator: data.sourceLocator }, contentHash: await hashValue(data),
    inputRefs: [], evidenceRefs: [], data };
  const sql = nodeSqlitePort(), runtime = nodeSqlitePort();
  t.after(sql.close); t.after(runtime.close);
  const objects = r2ObjectStore(fakeR2Bucket()), vault = new VaultStore(objects);
  await vault.putArtifact(item);
  await vault.commitHead(artifactRef(item), null);
  const access = new ObservedNotebookOriginals(objects, vault);
  await access.observe(owner, item, async () => true);
  const notebooks = new NotebookSourceSetRepository(objects, vault, null, owner, access);
  const { sourceSet } = await notebooks.publishSourceSet({ tenantId: owner.tenantId, notebookId: "semester", sources: [artifactRef(item)] });
  const shard = await knowledgeShard(owner.tenantId);
  const audit = new SqliteAudit(runtime.sql);
  const state = { userId: owner.userId, verified: true, logoutAtFinalFence: false };
  const env = { AUDIT: audit, APP_SESSIONS: { async readSession() {
    return { tenantId: owner.tenantId, userId: state.userId, ...(state.verified && { studentMemoryVerified: true as const }),
      enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } }, USER_KNOWLEDGE: { idFromName: (s: string) => s, get(id: { toString(): string }) {
    assert.equal(id.toString(), shard);
    // Recreate the object facade for every RPC, as on eviction.
    const knowledge = new UserKnowledgeMemory(sql.sql, objects, async tenant => await knowledgeShard(tenant) === shard);
    const fence = knowledge.notebookRevisionCurrent.bind(knowledge);
    knowledge.notebookRevisionCurrent = async (...args) => {
      const current = await fence(...args);
      if (state.logoutAtFinalFence) state.verified = false;
      return current;
    };
    return knowledge;
  } } };
  const send = async (extra: object = {}) => {
    const origin = "https://student.example";
    const response = await gateway.fetch(new Request(origin + "/api/student/course-search", { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "f".repeat(43) },
      body: JSON.stringify({ requestId: crypto.randomUUID(), notebookId: "semester", query: "중간고사", limit: 5, ...extra }) }), env);
    return { status: response.status, body: await response.json() };
  };
  return { send, state, audit, sourceSet, notebooks, item, runtime, sessions: env.APP_SESSIONS };
}

test("student search resolves the deployed knowledge binding and returns an opt-in excerpt of an observed original", async t => {
  const f = await scenario(t);
  const compact = await f.send({ semantic: true });
  assert.equal(compact.status, 200);
  const ref = { ...artifactRef(f.item), anchor: { kind: "span", start: 0, end: f.item.data.body.length } };
  assert.deepEqual(compact.body, { mode: "lexical", evidence: [ref] });
  const full = await f.send({ sourceSetRevisionId: f.sourceSet.revisionId, includeExcerpts: true });
  assert.deepEqual(full.body, { mode: "lexical", evidence: [ref], matches: [{ ref, title: f.item.data.title, excerpt: f.item.data.body }] });
  const journal = JSON.stringify(f.runtime.sql.rows("SELECT * FROM action_audit"));
  for (const secret of [f.item.data.title, f.item.data.body, f.item.data.sourceLocator, "중간고사"]) assert.ok(!journal.includes(secret));
  assert.equal((await f.send({ sourceSetRevisionId: "older-set" })).status, 409);
  f.state.userId = "student-b";
  assert.equal((await f.send()).status, 404);
});

test("removing a selection or losing the verified session during audit withholds notebook search excerpts", async t => {
  for (const change of ["selection", "session"]) {
    const f = await scenario(t);
    const complete = f.audit.complete.bind(f.audit);
    f.audit.complete = async (...args) => {
      await complete(...args);
      if (change === "selection") await f.notebooks.publishSourceSet({ tenantId: "ssu", notebookId: "semester", sources: [] });
      else f.state.verified = false;
    };
    const result = await f.send({ sourceSetRevisionId: f.sourceSet.revisionId, includeExcerpts: true });
    assert.deepEqual(result, { status: change === "selection" ? 409 : 403, body: {} });
  }
});

test("an original removed during the last session read cannot leave the knowledge shard in the HTTP response", async t => {
  const f = await scenario(t);
  let finished = false, reads = 0;
  const complete = f.audit.complete.bind(f.audit), read = f.sessions.readSession.bind(f.sessions);
  f.audit.complete = async (...args) => { await complete(...args); finished = true; };
  f.sessions.readSession = async () => {
    if (finished && ++reads === 2) await f.notebooks.publishSourceSet({ tenantId: "ssu", notebookId: "semester", sources: [] });
    return read();
  };
  assert.deepEqual(await f.send({ includeExcerpts: true }), { status: 409, body: {} });
  assert.equal(reads, 2);
});

test("revoking the student during the final remote publication check withholds the excerpt", async t => {
  const f = await scenario(t);
  f.state.logoutAtFinalFence = true;
  assert.deepEqual(await f.send({ includeExcerpts: true }), { status: 403, body: {} });
});
