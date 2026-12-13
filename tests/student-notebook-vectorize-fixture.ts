import type { VectorizeIndex, VectorizeVector, VectorizeQueryOptions } from "../packages/contracts/src/vectorize-lifecycle.js";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { artifactRef, type Artifact, type EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import { hashValue } from "../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import type { NotebookVectorizeOptions } from "../packages/vault/src/retrieval/notebook-vectorize-catalog.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { knowledgePort, knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { fundedNotebookRuntime } from "./student-notebook-semantic-fixture.js";

// Fixed-vector transport only. Acceptance deliberately does not change the queryable projection.
export class DelayedVectorize implements VectorizeIndex {
  readonly visible = new Map<string, VectorizeVector>();
  readonly pending: ({ id: string; kind: "upsert"; vectors: VectorizeVector[] }
    | { id: string; kind: "delete"; ids: string[] })[] = [];
  readonly calls: { kind: string; namespace?: string; ids?: string[] }[] = [];
  poison: VectorizeVector[] = [];
  queryable = true;
  afterQuery: (() => Promise<void>) | null = null;
  private sequence = 0;

  async upsert(vectors: VectorizeVector[]) {
    const mutationId = `fixture-mutation-${++this.sequence}`;
    this.pending.push({ id: mutationId, kind: "upsert", vectors: structuredClone(vectors) });
    this.calls.push({ kind: "upsert", ids: vectors.map(v => v.id) });
    return { mutationId };
  }
  async deleteByIds(ids: string[]) {
    const mutationId = `fixture-mutation-${++this.sequence}`;
    this.pending.push({ id: mutationId, kind: "delete", ids: [...ids] });
    this.calls.push({ kind: "delete", ids: [...ids] });
    return { mutationId };
  }
  async getByIds(ids: string[]) {
    this.calls.push({ kind: "get", ids: [...ids] });
    return ids.flatMap(id => this.visible.has(id) ? [structuredClone(this.visible.get(id)!)] : []);
  }
  async query(vector: number[], options: VectorizeQueryOptions) {
    this.calls.push({ kind: "query", namespace: options.namespace });
    const record = options.filter?.record.$eq;
    const eligible = (this.queryable ? [...this.visible.values()] : []).filter(row => row.namespace === options.namespace
      && (!record || row.metadata.record === record));
    const candidates = record ? eligible : [...eligible, ...this.poison];
    const matches = candidates.map(row => ({ id: row.id, namespace: row.namespace, metadata: structuredClone(row.metadata),
      score: Array.from(row.values).reduce((score, value, i) => score + value * (vector[i] ?? 0), 0) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, options.topK);
    if (!record) await this.afterQuery?.();
    return { matches, count: matches.length };
  }
  apply(id?: string): void {
    for (let i = 0; i < this.pending.length;) {
      const mutation = this.pending[i]!;
      if (id && mutation.id !== id) { i++; continue; }
      this.pending.splice(i, 1);
      if (mutation.kind === "delete") for (const key of mutation.ids) this.visible.delete(key);
      else for (const row of mutation.vectors) this.visible.set(row.id, structuredClone(row));
    }
  }
}

type SearchBody = { mode?: string; state?: string; evidence?: EvidenceRef[];
  matches?: { ref: EvidenceRef; title: string; excerpt: string }[] };

export async function vectorizeStudent(t: TestContext, options?: NotebookVectorizeOptions,
  owner = { tenantId: "ssu", userId: "student-a" }) {
  const db = nodeSqlitePort(), runtime = nodeSqlitePort();
  t.after(db.close); t.after(runtime.close);
  const objects = r2ObjectStore(fakeR2Bucket()), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  async function seed(id: string, courseKey = "korean", authorized = true) {
    const data: RawItem = { tenantId: owner.tenantId, courseKey, kind: "notice", itemId: id, sourceId: "lms",
      title: "시험 안내 " + id, body: "중간고사에는 3장이 포함됩니다. " + id, bodyFetched: true,
      attachments: [], modifiedAt: "2026-11-20", sourceLocator: "fixture:" + id };
    const item: Artifact<RawItem> = { tenantId: owner.tenantId, artifactId: id, revisionId: "r1", schemaVersion: "1",
      kind: "RawItem", courseKey, observedAt: "2026-11-20", state: "complete", data, contentHash: await hashValue(data),
      producer: { pluginId: "lms-watch", version: "1", runId: "fixture", release: "fixture" },
      provenance: { state: "original", sourceLocator: data.sourceLocator }, inputRefs: [], evidenceRefs: [] };
    await vault.putArtifact(item); await vault.commitHead(artifactRef(item), null);
    if (authorized) await originals.observe(owner, item, async () => true);
    return item;
  }
  const item = await seed("selected-" + owner.userId);
  const notebooks = new NotebookSourceSetRepository(objects, vault, null, owner, originals);
  const sourceSet = (await notebooks.publishSourceSet({ tenantId: owner.tenantId, notebookId: "semester", sources: [artifactRef(item)] })).sourceSet;
  const shard = await knowledgeShard(owner.tenantId), audit = new SqliteAudit(runtime.sql);
  const namespace = { idFromName: (name: string) => name, get(id: { toString(): string }) {
    assert.equal(id.toString(), shard);
    return new UserKnowledgeMemory(db.sql, objects, async tenant => await knowledgeShard(tenant) === shard, options);
  } };
  const knowledge = knowledgePort(namespace), paid = await fundedNotebookRuntime(runtime.sql, owner, knowledge);
  const env: GatewayEnv = { AUDIT: audit, USER_KNOWLEDGE: namespace, ...paid.ports };
  const command = async (input: object, overrides: Partial<GatewayEnv> = {}) => {
    const origin = "https://student.example";
    const response = await gateway.fetch(new Request(origin + "/api/student/course-search", { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "f".repeat(43) }, body: JSON.stringify({
        requestId: crypto.randomUUID(), notebookId: "semester", sourceSetRevisionId: sourceSet.revisionId, ...input,
      }) }), { ...env, ...overrides });
    return { status: response.status, body: await response.json() as SearchBody };
  };
  const prepare = (input: object = {}) => command({ action: "prepare", ...input });
  const search = (input: object = {}) => command({ query: "중간고사", limit: 5, semantic: true, includeExcerpts: true, ...input });
  return { owner, item, seed, sourceSet, notebooks, originals, objects, vault, knowledge, sql: db.sql,
    runtime: runtime.sql, paid, audit, command, prepare, search };
}
