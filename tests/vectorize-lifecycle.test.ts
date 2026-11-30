import assert from "node:assert/strict";
import test from "node:test";
import type { EmbeddingProfile } from "../packages/contracts/src/retrieval.js";
import type { VectorizeIndex, VectorizeManifest, VectorizeQueryOptions, VectorizeVector } from "../packages/contracts/src/vectorize-lifecycle.js";
import type { LearnerEntryData } from "../packages/contracts/src/learner-memory.js";
import { hashValue, revisionIdOf } from "../packages/core/src/collection.js";
import { LearnerMemoryStore } from "../packages/vault/src/learner-memory/store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { VectorizeLifecycle } from "../packages/vault/src/retrieval/vectorize-lifecycle.js";

const profile: EmbeddingProfile = { id: "fixture", revision: "1", compatibilityGroup: "fixture", modelRevision: "1",
  adapterRevision: "1", tokenizerRevision: "1", pooling: "mean", queryTemplate: "q", documentTemplate: "d",
  normalization: "l2", encoding: "float32", truncationPolicy: "reject", priceSnapshot: "fixture", payerRef: "fixture", dimensions: 2 };
const gen = { id: "one", profile };
const owner = { tenantId: "tenant-a", userId: "student" };
const manifest = (tenantId = owner.tenantId): VectorizeManifest => ({ revision: "r1", lexicalHead: "l1", deletionEpoch: 0,
  records: [{ key: "chunk", values: [1, 0], candidate: { corpus: "course", contentHash: "hash",
    ref: { tenantId, artifactId: "original", revisionId: "r1", anchor: { kind: "span", start: 0, end: 5 } } } }] });

class DelayedIndex implements VectorizeIndex {
  visible = new Map<string, VectorizeVector>();
  pending: (() => void)[] = [];
  writes = 0;
  batchSizes: number[] = [];
  afterUpsert?: () => void;
  poison: string[] = [];
  poisonFirst = false;
  lastSearchTopK = 0;
  afterQuery?: (options: VectorizeQueryOptions) => Promise<void>;
  async upsert(vectors: VectorizeVector[]) {
    this.writes++;
    this.batchSizes.push(vectors.length);
    this.pending.push(() => vectors.forEach(v => this.visible.set(v.id, structuredClone(v))));
    this.afterUpsert?.();
    return { mutationId: "upsert-" + this.writes };
  }
  async deleteByIds(ids: string[]) { this.pending.push(() => ids.forEach(id => this.visible.delete(id))); return { mutationId: "delete" }; }
  async getByIds(ids: string[]) { return ids.flatMap(id => this.visible.has(id) ? [structuredClone(this.visible.get(id)!)] : []); }
  async query(_vector: number[], options: VectorizeQueryOptions) {
    const ids = [...this.visible.values()].filter(v => v.namespace === options.namespace &&
      (!options.filter || v.metadata.record === options.filter.record.$eq)).map(v => v.id);
    if (!options.filter) this.lastSearchTopK = options.topK;
    const poison = !options.filter ? this.poison : [];
    const matches = (this.poisonFirst ? [...poison, ...ids] : [...ids, ...poison]).slice(0, options.topK).map(id => ({ id, score: 1 }));
    await this.afterQuery?.(options);
    return { matches };
  }
  apply() { for (const change of this.pending.splice(0)) change(); }
}

function fixture() {
  const db = nodeSqlitePort(), objects = new MemoryObjectStore(), index = new DelayedIndex();
  let eligible = true, revision = "r1", clock = 0;
  const authority = { eligible: async () => eligible, current: async (m: { revision: string }) => m.revision === revision };
  const make = (who = owner, sql = db.sql) => new VectorizeLifecycle(sql, objects, who, "notebook", () => index, authority, () => clock);
  return { ...db, objects, index, make, authority, revoke: () => { eligible = false; }, revision: (v: string) => { revision = v; }, clock: (v: number) => { clock = v; } };
}

test("accepted mutation is pending until exact query-visible coverage; restart never repeats its upsert", async t => {
  const f = fixture(); t.after(f.close); const lifecycle = f.make(), m = manifest();
  assert.equal(await lifecycle.stage(gen, m), true);
  assert.equal(await lifecycle.coverage(gen, m), "pending");
  assert.equal(await lifecycle.search(gen, m, [1, 0], 5), null);
  assert.equal(await f.make().stage(gen, m), true);
  assert.equal(f.index.writes, 1);
  f.index.apply();
  assert.equal(await lifecycle.coverage(gen, m), "complete");
  assert.deepEqual(await lifecycle.search(gen, m, [1, 0], 5), [m.records[0]!.candidate]);
});

test("same text in two tenants has distinct namespace and vector identity; poisoned IDs never hydrate", async t => {
  const f = fixture(); t.after(f.close); const first = f.make(), second = f.make({ ...owner, tenantId: "tenant-b" });
  const a = manifest(), b = manifest("tenant-b");
  assert.equal(await first.stage(gen, a), true); assert.equal(await second.stage(gen, b), true); f.index.apply();
  assert.equal(f.index.visible.size, 2);
  assert.equal(new Set([...f.index.visible.values()].map(v => v.namespace)).size, 2);
  f.index.poison = [...f.index.visible.keys()];
  assert.deepEqual(await first.search(gen, a, [1, 0], 5), [a.records[0]!.candidate]);
  assert.equal(await first.stage(gen, b), false);
});

test("delete during backfill suppresses results and waits for late upsert and delete visibility", async t => {
  const f = fixture(); t.after(f.close); const lifecycle = f.make(), m = manifest();
  assert.equal(await lifecycle.stage(gen, m), true); f.revoke();
  assert.equal(await lifecycle.reconcile(), false);
  assert.equal(await lifecycle.search(gen, m, [1, 0], 5), null);
  f.index.apply();
  assert.equal(await lifecycle.reconcile(), false); f.index.apply();
  assert.equal(await f.make().reconcile(), true);
  assert.equal(f.index.visible.size, 0);
});

test("shadow activation needs complete current coverage and CAS; R2 pointer survives stale SQLite restore", async t => {
  const f = fixture(); t.after(f.close); const lifecycle = f.make(), m = manifest(), shadow = { ...gen, id: "two" };
  await lifecycle.stage(gen, m); f.index.apply(); await lifecycle.stage(shadow, m);
  assert.equal(await lifecycle.activate(shadow, m, "fixture-quality-hash", "one"), false);
  f.index.apply();
  assert.equal(await lifecycle.activate(shadow, m, "fixture-quality-hash", "one"), true);
  assert.equal(await lifecycle.activate(gen, m, "fixture-quality-hash", "one"), false);
  const restored = nodeSqlitePort(); t.after(restored.close);
  assert.equal(await f.make(owner, restored.sql).activeGeneration(), "two");
  assert.equal(await lifecycle.search(gen, m, [1, 0], 5), null);
  f.clock(16 * 60 * 1000);
  assert.equal(await lifecycle.reconcile(), false); f.index.apply();
  assert.equal(await lifecycle.reconcile(), true);
  assert.equal(f.index.visible.size, 1);
});

test("canonical learner deletion stays pending until active and shadow purge; replay protects restored SQLite", async t => {
  const f = fixture(); t.after(f.close);
  const memory = new LearnerMemoryStore(new VaultStore(f.objects), f.objects);
  const now = "2026-11-30T00:00:00.000Z";
  const data: LearnerEntryData = { entryKind: "saved_note", scope: { kind: "user" }, statement: "synthetic private note",
    epistemicState: "self_report", lifecycle: "proposed", confirmation: null, validFrom: null, validUntil: null,
    evidenceWindow: null, alternatives: [], supersedes: [], contradictedBy: [], sourceStatus: "not_applicable" };
  const contentHash = await hashValue(data), revisionId = await revisionIdOf(null, contentHash);
  const published = await memory.publishEntry({ tenantId: owner.tenantId, artifactId: "entry", schemaVersion: "1", kind: "learner-entry",
    contentHash, provenance: { state: "user-confirmed", userId: owner.userId, confirmedAt: now }, state: "complete",
    producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "fixture" }, inputRefs: [], evidenceRefs: [],
    data: { ...data, lifecycle: "confirmed", confirmation: { userId: owner.userId, revisionId, contentHash, confirmedAt: now } } }, () => now);
  const m: VectorizeManifest = { ...manifest(), records: [{ key: "entry", values: [1, 0],
    candidate: { corpus: "wiki", ref: published.ref, contentHash } }] };
  const authority = { current: async () => true, eligible: async () => !!await memory.readCurrentEntry(owner.tenantId, "entry") };
  const build = (sql = f.sql) => new VectorizeLifecycle(sql, f.objects, owner, "memory", () => f.index, authority);
  const engine = build();
  await engine.stage(gen, m); await engine.stage({ ...gen, id: "shadow" }, m); f.index.apply();
  assert.equal(await engine.coverage(gen, m), "complete");
  const sweep = async () => { if (!await engine.reconcile()) throw Error("remote purge pending"); };
  await assert.rejects(memory.eraseEntry({ tenantId: owner.tenantId, entryId: "entry", operationId: "delete-entry",
    recordedAt: now, includeEpisodes: false, status: "pending" }, sweep), /remote purge pending/);
  assert.equal((await memory.deletionFor(owner.tenantId, "entry"))?.status, "pending");
  assert.equal(await engine.search(gen, m, [1, 0], 5), null);
  f.index.apply();
  const restored = nodeSqlitePort(); t.after(restored.close);
  const recovered = build(restored.sql);
  await memory.reconcileDeletions(owner.tenantId, async () => { assert.equal(await recovered.reconcile(), true); });
  assert.equal((await memory.deletionFor(owner.tenantId, "entry"))?.status, "complete");
  assert.equal(f.index.visible.size, 0);
  assert.equal(await recovered.search(gen, m, [1, 0], 5), null);
  for (const key of await f.objects.list("derived/vectorize/")) {
    const body = new TextDecoder().decode((await f.objects.get(key))!.body);
    assert.doesNotMatch(body, /synthetic private note|"values"/);
  }
});

test("deselection retains eligible paid vectors and reselection reuses them while local membership stays exact", async t => {
  const f = fixture(); t.after(f.close); const engine = f.make(), initial = manifest();
  await engine.stage(gen, initial); f.index.apply();
  const other: VectorizeManifest = { ...initial, revision: "r2", records: [{ ...initial.records[0]!, key: "other",
    candidate: { ...initial.records[0]!.candidate, contentHash: "other-hash" } }] };
  f.revision("r2"); await engine.stage(gen, other); f.index.apply();
  assert.equal(await engine.reconcile(), true);
  f.index.poison = [...f.index.visible.keys()];
  assert.deepEqual(await engine.search(gen, other, [1, 0], 5), [other.records[0]!.candidate]);
  const selectedAgain = { ...initial, revision: "r3" }; f.revision("r3");
  assert.equal(await engine.stage(gen, selectedAgain), true);
  assert.equal(f.index.writes, 2);
  assert.deepEqual(await engine.search(gen, selectedAgain, [1, 0], 5), [initial.records[0]!.candidate]);
});

test("new eligible changes must reach active and shadow before the shadow can replace active", async t => {
  const f = fixture(); t.after(f.close); const engine = f.make(), initial = manifest();
  const shadow = { id: "shadow", profile: { ...profile, revision: "2" } };
  await engine.stage(gen, initial); await engine.stage(shadow, initial); f.index.apply();
  const changed = { ...initial, revision: "r2", lexicalHead: "l2", records: [...initial.records,
    { ...initial.records[0]!, key: "second", values: [0, 1] }] };
  f.revision("r2"); await engine.stage(gen, changed); f.index.apply();
  assert.equal(await engine.activate(shadow, initial, "old-fixture", "one"), false);
  assert.equal(await engine.activate(shadow, changed, "new-fixture", "one"), false);
  await engine.stage(shadow, changed);
  assert.equal(await engine.activate(shadow, changed, "new-fixture", "one"), false);
  f.index.apply();
  assert.equal(await engine.coverage(gen, changed), "complete");
  assert.equal(await engine.activate(shadow, changed, "new-fixture", "one"), true);
});

test("bounded overfetch finds selected evidence or yields to lexical; duplicate chunks cannot multiply citations", async t => {
  const f = fixture(); t.after(f.close); const engine = f.make(), initial = manifest();
  const m = { ...initial, records: [...initial.records, { ...initial.records[0]!, key: "second-chunk", values: [0, 1] }] };
  await engine.stage(gen, m); f.index.apply();
  assert.deepEqual(await engine.search(gen, m, [1, 0], 5), [initial.records[0]!.candidate]);
  f.index.poisonFirst = true; f.index.poison = Array.from({ length: 8 }, (_, i) => "unselected-" + i);
  assert.deepEqual(await engine.search(gen, m, [1, 0], 1), [initial.records[0]!.candidate]);
  assert.ok(f.index.lastSearchTopK > 1 && f.index.lastSearchTopK <= 100);
  f.index.poison = Array.from({ length: 150 }, (_, i) => "unselected-" + i);
  assert.equal(await engine.search(gen, m, [1, 0], 1), null);
});

test("activation during the final disclosure authorization cannot return the old generation", async t => {
  const f = fixture(); t.after(f.close); const engine = f.make(), m = manifest(), shadow = { ...gen, id: "shadow" };
  await engine.stage(gen, m); await engine.stage(shadow, m); f.index.apply();
  let searching = false, checks = 0;
  f.index.afterQuery = async options => { if (!options.filter) searching = true; };
  f.authority.current = async () => {
    if (searching && ++checks === 3) {
      searching = false;
      assert.equal(await engine.activate(shadow, m, "fixture-quality", "one"), true);
    }
    return true;
  };
  assert.equal(await engine.search(gen, m, [1, 0], 5), null);
  assert.equal(await engine.activeGeneration(), "shadow");
});

test("withdrawal after durable intent but before dispatch cancels the unsent writer without blocking deletion", async t => {
  const f = fixture(); t.after(f.close); const engine = f.make();
  const put = f.objects.putIfMatch.bind(f.objects);
  f.objects.putIfMatch = async (key, body, expected) => {
    const result = await put(key, body, expected);
    if (key.includes("/writers/")) f.revoke();
    return result;
  };
  assert.equal(await engine.stage(gen, manifest()), false);
  assert.equal(f.index.writes, 0);
  assert.equal(await engine.reconcile(), true);
});

test("a 1001-vector manifest uses two bounded Worker mutations", async t => {
  const f = fixture(); t.after(f.close); const m = manifest();
  m.records = Array.from({ length: 1001 }, (_, i) => ({ ...m.records[0]!, key: "chunk-" + i }));
  assert.equal(await f.make().stage(gen, m), true);
  assert.deepEqual(f.index.batchSizes, [1000, 1]);
});

for (const failure of [false, true]) test(`authority withdrawal${failure ? " with unknown first result" : ""} cancels the unsent second mutation`, async t => {
  const f = fixture(); t.after(f.close); const m = manifest(), engine = f.make();
  m.records = Array.from({ length: 1001 }, (_, i) => ({ ...m.records[0]!, key: "chunk-" + i }));
  f.index.afterUpsert = () => { f.revoke(); if (failure) throw Error("synthetic ambiguous transport"); };
  assert.equal(await engine.stage(gen, m), false);
  assert.deepEqual(f.index.batchSizes, [1000]);
  f.index.apply(); await engine.reconcile(); f.index.apply();
  assert.equal(await engine.reconcile(), true);
  assert.equal(f.index.visible.size, 0);
});

test("a cancelled unsent intent can resume when the selected source is current again", async t => {
  const f = fixture(); t.after(f.close); const engine = f.make(), m = manifest();
  const put = f.objects.putIfMatch.bind(f.objects);
  f.objects.putIfMatch = async (key, body, expected) => {
    const result = await put(key, body, expected);
    if (key.includes("/writers/")) f.revision("changed-selection");
    return result;
  };
  assert.equal(await engine.stage(gen, m), false);
  assert.equal(f.index.writes, 0);
  f.objects.putIfMatch = put; f.revision("r1");
  assert.equal(await f.make().stage(gen, m), true);
  assert.equal(f.index.writes, 1); f.index.apply();
  assert.equal(await engine.coverage(gen, m), "complete");
});
