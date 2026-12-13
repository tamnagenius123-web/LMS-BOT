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
import { knowledgePort, knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { seedNotebookOriginal } from "./student-notebook-fixture.js";
import { fundedNotebookRuntime } from "./student-notebook-semantic-fixture.js";

async function scenario(t: TestContext, owner = { tenantId: "ssu", userId: "student-a" }) {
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
  const command = async (input: object, overrides: Partial<GatewayEnv> = {}) => {
    const origin = "https://student.example";
    const response = await gateway.fetch(new Request(origin + "/api/student/course-search", { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "f".repeat(43) },
      body: JSON.stringify({ requestId: crypto.randomUUID(), notebookId: "semester", ...input }) }), { ...env, ...overrides });
    return { status: response.status, body: await response.json() };
  };
  const send = (extra: object = {}) => command({ query: "중간고사", limit: 5, ...extra });
  return { send, command, state, audit, sourceSet, notebooks, item, runtime, sessions: env.APP_SESSIONS,
    owner, vault, access, knowledgeSql: sql.sql, knowledge: knowledgePort(env.USER_KNOWLEDGE) };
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

test("explicit prepare buys one batch, resumes on a new request and shares exact coverage across this owner's notebooks", async t => {
  const f = await scenario(t), paid = await fundedNotebookRuntime(f.runtime.sql, f.owner, f.knowledge);
  const other = await seedNotebookOriginal(f.vault, f.access, f.owner, "homework", true, "과제 제출", "assignment", "과제 마감은 금요일입니다.");
  const set = (await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "semester",
    sources: [artifactRef(f.item), { tenantId: f.owner.tenantId, ...other }] })).sourceSet;
  const selected = { notebookId: set.notebookId, sourceSetRevisionId: set.revisionId };
  const query = { ...selected, query: "중간고사", limit: 5, includeExcerpts: true };
  const prepare = { ...selected, requestId: "prepare-first", action: "prepare" };
  const send = (input: object) => f.command(input, paid.ports);
  assert.deepEqual(await send({ ...prepare, query: "unexpected" }), { status: 400, body: {} });
  assert.equal((await send(query)).body.mode, "lexical");
  assert.equal((await send({ ...query, semantic: true })).body.mode, "lexical");
  assert.equal(paid.calls.length, 0);
  assert.deepEqual(await send(prepare), { status: 200, body: { state: "more" } });
  assert.equal(paid.calls.length, 1);
  assert.ok(paid.calls[0]?.some(text => text.includes("중간고사")));
  const partial = await send({ ...query, query: "금요일", semantic: true });
  assert.equal(partial.body.mode, "lexical");
  assert.ok(partial.body.matches.some((hit: { ref: { artifactId: string }; excerpt: string }) =>
    hit.ref.artifactId === other.artifactId && hit.excerpt.includes("금요일")));
  assert.equal(paid.calls.length, 1);
  assert.deepEqual(await send(prepare), { status: 200, body: { state: "more" } });
  assert.equal(paid.calls.length, 1);
  assert.deepEqual(await send({ ...prepare, requestId: "prepare-next" }), { status: 200, body: { state: "ready" } });
  assert.equal(paid.calls.length, 2);
  assert.equal((await send(query)).body.mode, "lexical");
  assert.equal(paid.calls.length, 2);
  const dense = await send({ ...query, semantic: true });
  assert.equal(dense.status, 200);
  assert.equal(dense.body.mode, "dense");
  assert.ok(dense.body.matches.some((hit: { excerpt: string }) => hit.excerpt.includes("중간고사에는 3장")));
  assert.deepEqual(paid.calls[2], [query.query]);
  const shared = (await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "second", sources: [artifactRef(f.item)] })).sourceSet;
  assert.deepEqual(await send({ action: "prepare", notebookId: shared.notebookId, sourceSetRevisionId: shared.revisionId }),
    { status: 200, body: { state: "ready" } });
  assert.equal(paid.calls.length, 3);
  assert.deepEqual(paid.receipts().map(r => r.status), ["settled", "settled", "settled"]);
  // Model a restored knowledge projection that retained the first source but lost the second source's vectors.
  f.knowledgeSql.run("DELETE FROM notebook_dense_vector WHERE tenant=? AND actor=? AND source=? AND revision=?",
    f.owner.tenantId, f.owner.userId, other.artifactId, other.revisionId);
  const restored = await send({ ...query, query: "금요일", semantic: true });
  assert.equal(restored.body.mode, "lexical");
  assert.ok(restored.body.matches.some((hit: { ref: { artifactId: string } }) => hit.ref.artifactId === other.artifactId));
  assert.equal(paid.calls.length, 3);
  await paid.setUser("student-b");
  const peer = await send({ ...query, semantic: true });
  assert.ok(peer.status === 404 || peer.status === 409);
  assert.deepEqual(peer.body, {});
  assert.equal(paid.calls.length, 3);
});

test("switching accounts during a paid document send settles it once and keeps the source out of dense results", async t => {
  const f = await scenario(t), paid = await fundedNotebookRuntime(f.runtime.sql, f.owner, f.knowledge);
  const selected = { notebookId: f.sourceSet.notebookId, sourceSetRevisionId: f.sourceSet.revisionId };
  const prepare = { ...selected, action: "prepare", requestId: "original-request" };
  paid.hooks.beforeResponse = () => paid.setUser("student-b");
  assert.deepEqual(await f.command(prepare, paid.ports), { status: 403, body: {} });
  assert.equal(paid.calls.length, 1);
  assert.deepEqual(paid.receipts().map(r => r.status), ["settled"]);
  await paid.setUser(f.owner.userId);
  const retry = await f.command({ ...prepare, requestId: "reopened" }, paid.ports);
  assert.deepEqual(retry, { status: 200, body: { state: "unavailable" } });
  const query = await f.command({ ...selected, query: "중간고사", semantic: true, limit: 5 }, paid.ports);
  assert.equal(query.body.mode, "lexical");
  assert.equal(paid.calls.length, 1);
});

test("withdrawing the funded embedding policy after audit prevents returning an already hydrated dense result", async t => {
  const f = await scenario(t), paid = await fundedNotebookRuntime(f.runtime.sql, f.owner, f.knowledge);
  const selected = { sourceSetRevisionId: f.sourceSet.revisionId };
  assert.deepEqual(await f.command({ ...selected, action: "prepare" }, paid.ports), { status: 200, body: { state: "ready" } });
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); paid.withdraw(); };
  assert.deepEqual(await f.command({ ...selected, query: "중간고사", limit: 3, semantic: true, includeExcerpts: true }, paid.ports),
    { status: 409, body: {} });
  assert.equal(paid.calls.length, 2);
});

test("an app student's mirrored session cannot spend a stale runtime-local credential, and semantic search stays lexical", async t => {
  const id = "app:" + "a".repeat(32), owner = { tenantId: id, userId: id };
  const f = await scenario(t, owner), paid = await fundedNotebookRuntime(f.runtime.sql, owner, f.knowledge);
  const runtime = () => paid.ports.USER_RUNTIME.get();
  const pin = { notebookId: f.sourceSet.notebookId, sourceSetRevisionId: f.sourceSet.revisionId };
  const prepare = () => runtime().semanticNotebook(owner, paid.digest, { ...pin, kind: "prepare", requestId: "prepare-app" });
  const query = () => runtime().semanticNotebook(owner, paid.digest, { ...pin, kind: "query", requestId: "query-app", query: "중간고사", limit: 3 });

  const legacySession = await paid.ports.APP_SESSIONS.readSession(paid.digest);
  assert.ok(legacySession);
  assert.deepEqual(await prepare(), { kind: "prepare", state: "unavailable" });
  assert.equal(paid.calls.length, 0);
  await runtime().setSessionFence(paid.digest, legacySession);
  assert.deepEqual(await prepare(), { kind: "prepare", state: "unavailable" });
  assert.deepEqual(await query(), { kind: "query", receipt: null });
  const response = await f.command({ ...pin, semantic: true, query: "중간고사", limit: 3, includeExcerpts: true }, paid.ports);
  assert.equal(response.status, 200);
  assert.equal(response.body.mode, "lexical");
  assert.ok(response.body.matches.some((hit: { excerpt: string }) => hit.excerpt.includes("중간고사")));
  await runtime().revokeSessionFences(owner.tenantId, owner.userId);
  assert.deepEqual(await prepare(), { kind: "prepare", state: "unavailable" });
  assert.equal(paid.calls.length, 0);
  assert.deepEqual(paid.receipts(), []);
});

test("revoking the selected credential during the final knowledge readback withholds dense excerpts", async t => {
  const f = await scenario(t), paid = await fundedNotebookRuntime(f.runtime.sql, f.owner, f.knowledge);
  const selected = { sourceSetRevisionId: f.sourceSet.revisionId };
  assert.deepEqual(await f.command({ ...selected, action: "prepare" }, paid.ports), { status: 200, body: { state: "ready" } });
  let audited = false, revoked = false;
  const complete = f.audit.complete.bind(f.audit), coverage = f.knowledge.denseCoverageStamp.bind(f.knowledge);
  f.audit.complete = async (...args) => { await complete(...args); audited = true; };
  f.knowledge.denseCoverageStamp = async (...args) => {
    const covered = await coverage(...args);
    if (audited && !revoked) revoked = paid.revokeCredential();
    return covered;
  };
  assert.deepEqual(await f.command({ ...selected, query: "중간고사", limit: 3, semantic: true, includeExcerpts: true }, paid.ports),
    { status: 409, body: {} });
  assert.ok(revoked);
  assert.equal(paid.calls.length, 2);
});

function barrier() {
  let arrive!: () => void, release!: () => void;
  const entered = new Promise<void>(r => { arrive = r; });
  const released = new Promise<void>(r => { release = r; });
  return { entered, release, wait() { arrive(); return released; } };
}

test("a live foreground lease yields the next document request while the in-flight batch still publishes", { timeout: 10_000 }, async t => {
  const f = await scenario(t), paid = await fundedNotebookRuntime(f.runtime.sql, f.owner, f.knowledge);
  const send = (input: object) => f.command(input, paid.ports);
  assert.deepEqual((await send({ action: "prepare", sourceSetRevisionId: f.sourceSet.revisionId })).body, { state: "ready" });
  const sources = [artifactRef(f.item)];
  for (const id of ["next", "last"]) {
    const pin = await seedNotebookOriginal(f.vault, f.access, f.owner, id, true, "중간고사 공지", "notice");
    sources.push({ tenantId: f.owner.tenantId, ...pin });
  }
  const { sourceSet } = await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "draft-materials", sources });
  const prepare = { action: "prepare", notebookId: sourceSet.notebookId, sourceSetRevisionId: sourceSet.revisionId };

  const document = barrier(), foreground = barrier();
  paid.hooks.beforeResponse = async () => { if (paid.calls.length === 2) await document.wait(); };
  const coverage = f.knowledge.denseCoverageStamp.bind(f.knowledge);
  f.knowledge.denseCoverageStamp = async (...args) => { await foreground.wait(); return coverage(...args); };
  try {
    const indexing = send(prepare);
    await document.entered;
    const query = send({ semantic: true, query: "중간고사", limit: 2, sourceSetRevisionId: f.sourceSet.revisionId });
    await foreground.entered;
    document.release();
    assert.deepEqual(await indexing, { status: 200, body: { state: "more" } });
    assert.deepEqual(await send(prepare), { status: 200, body: { state: "more" } });
    assert.equal(paid.calls.length, 2);
    foreground.release();
    assert.equal((await query).body.mode, "dense");
    assert.deepEqual(paid.calls[2], ["중간고사"]);
    assert.deepEqual(await send(prepare), { status: 200, body: { state: "ready" } });
    assert.equal(paid.calls.length, 4);
    assert.deepEqual(paid.receipts().map(r => r.status), ["settled", "settled", "settled", "settled"]);
  } finally { document.release(); foreground.release(); }
});

test("RAG-05: semantic search fuses the dense lane with the free lexical lane and keeps each matching original's witness", async t => {
  const f = await scenario(t), paid = await fundedNotebookRuntime(f.runtime.sql, f.owner, f.knowledge);
  const seeded = [];
  // Distractors tie the synthetic dense lane (every fixture vector is identical); only one original says 금요일.
  for (const id of ["a-reading", "b-reading", "c-reading", "d-reading", "e-reading"]) {
    seeded.push(await seedNotebookOriginal(f.vault, f.access, f.owner, id, true, "읽기 " + id, "notice", "이번 주 읽기 자료 " + id));
  }
  const friday = await seedNotebookOriginal(f.vault, f.access, f.owner, "z-homework", true, "과제 제출", "assignment", "과제 마감은 금요일입니다.");
  const set = (await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "semester",
    sources: [artifactRef(f.item), ...[...seeded, friday].map(ref => ({ tenantId: f.owner.tenantId, ...ref }))] })).sourceSet;
  const query = { notebookId: set.notebookId, sourceSetRevisionId: set.revisionId, query: "금요일", limit: 1, includeExcerpts: true };
  const send = (input: object) => f.command(input, paid.ports);
  // Without a ready dense projection the semantic request is exactly the free lexical route.
  const lexical = await send(query);
  assert.deepEqual(await send({ ...query, semantic: true }), lexical);
  assert.equal(lexical.body.mode, "lexical");
  for (let i = 0; i < 12; i++) {
    const prepared = await send({ notebookId: set.notebookId, sourceSetRevisionId: set.revisionId, action: "prepare", requestId: "prepare-" + i });
    if (prepared.body.state === "ready") break;
    assert.equal(prepared.body.state, "more");
  }
  const calls = paid.calls.length;
  const fused = await send({ ...query, semantic: true });
  assert.equal(fused.status, 200);
  assert.equal(fused.body.mode, "dense");
  assert.equal(paid.calls.length, calls + 1, "one paid query embedding; the lexical lane is free");
  assert.equal(fused.body.matches.length, 1);
  assert.equal(fused.body.matches[0].ref.artifactId, friday.artifactId);
  assert.ok(fused.body.matches[0].excerpt.includes("금요일"));
  const journal = JSON.stringify(f.runtime.sql.rows("SELECT * FROM action_audit"));
  assert.ok(journal.includes('\\"groups\\":[{\\"kind\\":\\"selected-source\\",\\"members\\":1,\\"buffer\\":true,\\"shortlist\\":true}]'), journal);
  for (const secret of ["금요일", "과제 마감", friday.artifactId]) assert.ok(!journal.includes(secret), secret);
});
