import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef } from "../packages/contracts/src/artifacts.js";
import type { VectorizeGeneration, VectorizeIndex } from "../packages/contracts/src/vectorize-lifecycle.js";
import { NotebookVectorizeCatalog } from "../packages/vault/src/retrieval/notebook-vectorize-catalog.js";
import { CourseEmbeddingPolicyStore } from "../workers/gateway/src/durable/course-embedding-policy.js";
import { DelayedVectorize, vectorizeStudent } from "./student-notebook-vectorize-fixture.js";

async function makeQueryable(f: Awaited<ReturnType<typeof vectorizeStudent>>, remote: DelayedVectorize, selected: object = {}) {
  const accepted = await f.prepare(selected);
  assert.equal(accepted.status, 200);
  assert.notEqual(accepted.body.state, "ready", "accepted remote writes are not yet searchable");
  assert.ok(remote.pending.some(m => m.kind === "upsert"));
  remote.apply();
  assert.deepEqual(await f.prepare(selected), { status: 200, body: { state: "ready" } });
}

test("student search keeps free exact evidence while accepted Vectorize writes await query visibility", async t => {
  const remote = new DelayedVectorize(), f = await vectorizeStudent(t, { locate: () => remote });
  const first = await f.prepare();
  assert.equal(first.status, 200);
  assert.notEqual(first.body.state, "ready", "an asynchronous write receipt is not searchable coverage");
  assert.ok(remote.pending.some(m => m.kind === "upsert"));
  assert.equal(remote.visible.size, 0);
  assert.equal(f.paid.calls.length, 1);
  const pending = await f.search();
  assert.equal(pending.status, 200);
  assert.equal(pending.body.mode, "lexical");
  assert.ok(pending.body.matches?.some(hit => hit.excerpt.includes(f.item.data.body)));
  assert.equal(f.paid.calls.length, 1, "incomplete remote coverage must not purchase a query embedding");
  remote.apply();
  remote.queryable = false;
  assert.ok((await remote.getByIds([...remote.visible.keys()])).length);
  assert.notEqual((await f.prepare()).body.state, "ready", "getByIds visibility alone is not query visibility");
  assert.equal(f.paid.calls.length, 1);
  remote.queryable = true;
  assert.deepEqual(await f.prepare(), { status: 200, body: { state: "ready" } });
  assert.equal(f.paid.calls.length, 1, "reconciling visibility reuses the paid document vector");
  const ready = await f.search();
  assert.equal(ready.status, 200);
  assert.equal(ready.body.mode, "dense");
  assert.deepEqual(ready.body.evidence?.map(artifactRef), [artifactRef(f.item)]);
  assert.equal(f.paid.calls.length, 2);
  const free = await f.search({ semantic: false });
  assert.equal(free.body.mode, "lexical");
  assert.equal(f.paid.calls.length, 2);
});

test("remote results cannot substitute another tenant, another student or an unselected course original", async t => {
  const remote = new DelayedVectorize(), options = { locate: () => remote };
  const owner = await vectorizeStudent(t, options);
  await makeQueryable(owner, remote);
  const originalIds = new Set(remote.visible.keys());
  const peer = await vectorizeStudent(t, options, { ...owner.owner, userId: "student-b" });
  const foreign = await vectorizeStudent(t, options, { ...owner.owner, tenantId: "other-campus" });
  await makeQueryable(peer, remote);
  const beforeForeign = remote.calls.length;
  assert.deepEqual(await foreign.search(), { status: 403, body: {} });
  assert.equal(remote.calls.length, beforeForeign);
  const otherCourse = await owner.seed("unselected-course-original", "other-course");
  const otherSet = (await owner.notebooks.publishSourceSet({ tenantId: owner.owner.tenantId,
    notebookId: "other-course", sources: [artifactRef(otherCourse)] })).sourceSet;
  await makeQueryable(owner, remote, { notebookId: otherSet.notebookId, sourceSetRevisionId: otherSet.revisionId });
  remote.poison = [...remote.visible.values()].filter(row => !originalIds.has(row.id));
  remote.poison.push({ ...remote.poison[0]!, id: "foreign-tenant-hit", namespace: "other-campus" });
  const result = await owner.search();
  assert.equal(result.status, 200);
  assert.equal(result.body.mode, "dense");
  assert.deepEqual(result.body.evidence?.map(artifactRef), [artifactRef(owner.item)]);
  assert.doesNotMatch(JSON.stringify(result.body), /student-b|other-campus|unselected-course-original/);
  assert.ok(remote.calls.filter(call => call.kind === "query").every(call => !!call.namespace));
  await owner.paid.setUser("student-b");
  const callsBefore = owner.paid.calls.length;
  const switched = await owner.search();
  assert.ok(switched.status === 404 || switched.status === 409);
  assert.deepEqual(switched.body, {});
  assert.equal(owner.paid.calls.length, callsBefore);
});

test("withdrawing a selected original during backfill keeps late vectors out of student results", async t => {
  const remote = new DelayedVectorize(), f = await vectorizeStudent(t, { locate: () => remote });
  assert.notEqual((await f.prepare()).body.state, "ready");
  assert.equal(f.paid.calls.length, 1);
  assert.ok(remote.pending.length);
  await f.vault.deleteHead(f.owner.tenantId, f.item.artifactId);
  remote.apply();
  assert.deepEqual(await f.prepare(), { status: 409, body: {} });
  assert.deepEqual(await f.search(), { status: 409, body: {} });
  const surviving = await f.seed("surviving-original");
  const selected = (await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "semester",
    sources: [artifactRef(surviving)] })).sourceSet;
  const result = await f.search({ sourceSetRevisionId: selected.revisionId });
  assert.equal(result.status, 200);
  assert.equal(result.body.mode, "lexical");
  assert.deepEqual(result.body.evidence?.map(artifactRef), [artifactRef(surviving)]);
  assert.equal(f.paid.calls.length, 1);
});

test("restored paid SQLite vectors cannot override a withdrawn original or delay student suppression until remote purge", async t => {
  const remote = new DelayedVectorize();
  let generation: VectorizeGeneration | undefined;
  const options = { locate: (value: VectorizeGeneration) => { generation = value; return remote; } };
  const f = await vectorizeStudent(t, options);
  await makeQueryable(f, remote);
  assert.ok(generation);
  const pin = { notebookId: f.sourceSet.notebookId, sourceSetRevisionId: f.sourceSet.revisionId,
    indexRevision: generation.id, profile: generation.profile };
  const rows = f.sql.rows("SELECT * FROM notebook_dense_vector");
  assert.ok(rows.length);
  await f.vault.deleteHead(f.owner.tenantId, f.item.artifactId);
  assert.equal(await f.knowledge.denseSources(f.owner, pin), null);
  assert.equal(f.sql.rows("SELECT * FROM notebook_dense_vector").length, 0);
  // Restore only the stale SQLite projection. The independent R2 publication stays withdrawn.
  const columns = ["tenant", "actor", "generation", "source", "revision", "chunk", "parent", "source_hash", "batch", "digest", "receipt", "vector", "seal"];
  for (const row of rows) f.sql.run("INSERT INTO notebook_dense_vector VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ...columns.map(column => String(row[column])));
  const catalog = new NotebookVectorizeCatalog(f.sql, f.objects, options);
  assert.equal(await catalog.reconcile(f.owner, pin), false, "remote erasure is still pending");
  assert.ok(remote.pending.some(mutation => mutation.kind === "delete"));
  assert.ok(remote.visible.size, "accepted deletion has not physically removed the remote vector");
  const charged = f.paid.calls.length;
  assert.deepEqual(await f.search(), { status: 409, body: {} });
  assert.equal(f.paid.calls.length, charged);
  assert.equal(await catalog.reconcile(f.owner, pin), false);
  const deletes = remote.calls.filter(call => call.kind === "delete");
  assert.ok(deletes.every(call => JSON.stringify(call.ids) === JSON.stringify(deletes[0]!.ids)),
    "retrying an asynchronous purge must remain scoped to the same vector");
  remote.apply();
  assert.equal(await catalog.reconcile(f.owner, pin), true);
  assert.equal(remote.visible.size, 0);
  const completedDeletes = remote.calls.filter(call => call.kind === "delete").length;
  assert.equal(await catalog.reconcile(f.owner, pin), true);
  assert.equal(remote.calls.filter(call => call.kind === "delete").length, completedDeletes);
  assert.deepEqual(await f.search(), { status: 409, body: {} });
});

test("reselecting an approved original resumes dense search without another document purchase", async t => {
  const remote = new DelayedVectorize(), f = await vectorizeStudent(t, { locate: () => remote });
  await makeQueryable(f, remote);
  const other = await f.seed("temporary-selection");
  async function select(item: typeof other) {
    return (await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "semester", sources: [artifactRef(item)] })).sourceSet;
  }
  async function finishSelection(sourceSetRevisionId: string) {
    for (let i = 0; i < 6; i++) {
      const result = await f.prepare({ sourceSetRevisionId });
      if (result.body.state === "ready") return;
      remote.apply();
    }
    assert.fail("selected original did not regain queryable coverage");
  }
  const changed = await select(other);
  await finishSelection(changed.revisionId);
  assert.equal(f.paid.calls.length, 2);
  const deselected = await f.search({ sourceSetRevisionId: changed.revisionId, semantic: false });
  assert.deepEqual(deselected.body.evidence?.map(artifactRef), [artifactRef(other)]);
  const reselected = await select(f.item);
  await finishSelection(reselected.revisionId);
  assert.equal(f.paid.calls.length, 2, "reselection must reuse the original's paid vectors");
  const result = await f.search({ sourceSetRevisionId: reselected.revisionId });
  assert.equal(result.body.mode, "dense");
  assert.deepEqual(result.body.evidence?.map(artifactRef), [artifactRef(f.item)]);
  assert.equal(f.paid.calls.length, 3, "only the new query is purchased");
});

test("an incomplete shadow keeps the active index and switching after audit withholds the old generation's student result", async t => {
  const remote = new DelayedVectorize(), generations = new Map<string, VectorizeGeneration>();
  const mutationGeneration = new Map<string, string>();
  const options = { locate: (generation: VectorizeGeneration): VectorizeIndex => {
    generations.set(generation.id, generation);
    return { upsert: async vectors => {
      const receipt = await remote.upsert(vectors); mutationGeneration.set(receipt.mutationId, generation.id); return receipt;
    }, deleteByIds: ids => remote.deleteByIds(ids), getByIds: ids => remote.getByIds(ids),
    query: (vector, query) => remote.query(vector, query) };
  } };
  const f = await vectorizeStudent(t, options);
  await makeQueryable(f, remote);
  const active = [...generations.values()][0]!;
  const registry = new CourseEmbeddingPolicyStore(f.runtime), currentPolicy = registry.current(f.owner);
  assert.ok(currentPolicy);
  const originalPolicy = registry.read(currentPolicy), shadowPolicy = { ...originalPolicy, modelRevision: "fixture-shadow-model-revision" };
  registry.register(f.owner, shadowPolicy);
  assert.notEqual((await f.prepare()).body.state, "ready");
  const shadow = [...generations.values()].find(generation => generation.id !== active.id);
  assert.ok(shadow);
  const pin = { notebookId: f.sourceSet.notebookId, sourceSetRevisionId: f.sourceSet.revisionId,
    indexRevision: shadow.id, profile: shadow.profile };
  const catalog = new NotebookVectorizeCatalog(f.sql, f.objects, options);
  assert.equal(await catalog.activate(f.owner, pin, "fixture-quality-receipt", active.id), false);
  registry.register(f.owner, originalPolicy);
  assert.equal((await f.search()).body.mode, "dense");
  remote.apply();
  // Cache a second original under both exact profiles in another notebook, then select it here.
  const added = await f.seed("added-during-migration");
  const cache = (await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "cache",
    sources: [artifactRef(added)] })).sourceSet;
  const cached = { notebookId: cache.notebookId, sourceSetRevisionId: cache.revisionId };
  await makeQueryable(f, remote, cached);
  registry.register(f.owner, shadowPolicy);
  assert.notEqual((await f.prepare(cached)).body.state, "ready");
  remote.apply();
  const paidBeforeNewSelection = f.paid.calls.length;
  const changed = (await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: "semester",
    sources: [artifactRef(f.item), artifactRef(added)] })).sourceSet;
  const selected = { sourceSetRevisionId: changed.revisionId };
  pin.sourceSetRevisionId = changed.revisionId;
  registry.register(f.owner, originalPolicy);
  assert.notEqual((await f.prepare(selected)).body.state, "ready");
  assert.equal(f.paid.calls.length, paidBeforeNewSelection, "both projections reuse the already paid source vectors");
  assert.deepEqual(new Set(remote.pending.filter(m => m.kind === "upsert").map(m => mutationGeneration.get(m.id))),
    new Set([active.id, shadow.id]));
  for (const mutation of [...remote.pending]) if (mutationGeneration.get(mutation.id) === active.id) remote.apply(mutation.id);
  assert.equal(await catalog.activate(f.owner, pin, "fixture-quality-receipt", active.id), false,
    "new shadow source has not become queryable");
  assert.deepEqual(await f.prepare(selected), { status: 200, body: { state: "ready" } });
  assert.equal((await f.search(selected)).body.mode, "dense");
  remote.apply();
  const sourceRows = f.sql.rows("SELECT * FROM notebook_dense_vector WHERE generation=? AND source=?", shadow.id, added.artifactId);
  assert.ok(sourceRows.length);
  f.sql.run("DELETE FROM notebook_dense_vector WHERE generation=? AND source=?", shadow.id, added.artifactId);
  assert.equal(await catalog.activate(f.owner, pin, "fixture-quality-receipt", active.id), false,
    "a partial restored shadow cannot be activated");
  const columns = ["tenant", "actor", "generation", "source", "revision", "chunk", "parent", "source_hash", "batch", "digest", "receipt", "vector", "seal"];
  for (const row of sourceRows) f.sql.run("INSERT INTO notebook_dense_vector VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ...columns.map(column => String(row[column])));
  assert.equal(await catalog.activate(f.owner, pin, "fixture-quality-receipt", "wrong-active-generation"), false);
  let switched = false;
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => {
    await complete(...args);
    if (!switched) {
      switched = await catalog.activate(f.owner, pin, "fixture-quality-receipt", active.id);
      registry.register(f.owner, shadowPolicy);
    }
  };
  assert.deepEqual(await f.search(selected), { status: 409, body: {} });
  assert.equal(switched, true);
  assert.deepEqual(await f.prepare(selected), { status: 200, body: { state: "ready" } });
  assert.equal((await f.search(selected)).body.mode, "dense");
});

test("without a Vectorize binding the existing student lexical path stays available without an embedding", async t => {
  const f = await vectorizeStudent(t);
  const result = await f.search();
  assert.equal(result.status, 200);
  assert.equal(result.body.mode, "lexical");
  assert.ok(result.body.matches?.some(hit => hit.excerpt.includes(f.item.data.body)));
  assert.equal(f.paid.calls.length, 0);
});
