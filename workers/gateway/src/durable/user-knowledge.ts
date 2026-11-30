import { hashValue } from "../../../../packages/core/src/collection.js";
import type { LearnerScope } from "../../../../packages/contracts/src/learner-memory.js";
import type { ObjectStorePort } from "../../../../packages/vault/src/object-store.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { NotebookCourseCatalog } from "../../../../packages/vault/src/retrieval/notebook-course-catalog.js";
import { NotebookDenseCatalog } from "../../../../packages/vault/src/retrieval/notebook-dense-catalog.js";
import { NotebookVectorizeCatalog, type NotebookVectorizeOptions } from "../../../../packages/vault/src/retrieval/notebook-vectorize-catalog.js";
import { VaultStore } from "../../../../packages/vault/src/vault-store.js";
import { EpisodicMemoryStore } from "../../../../packages/vault/src/learner-memory/episodes.js";
import { LearnerMemoryProjection } from "../../../../packages/vault/src/learner-memory/projection.js";
import { LearnerMemoryStore } from "../../../../packages/vault/src/learner-memory/store.js";
import { MemoryBroker } from "../memory-broker.js";

type MemoryPort = Pick<MemoryBroker, "handle" | "review" | "history" | "discoverBlocks">;
export interface NotebookCoursePort {
  searchNotebook: NotebookCourseCatalog["search"];
  discloseNotebook: NotebookCourseCatalog["disclose"];
  notebookRevisionCurrent: NotebookCourseCatalog["current"];
}
export interface NotebookDensePort {
  notebookRevisionCurrent: NotebookCourseCatalog["current"];
  denseSources: NotebookDenseCatalog["sources"];
  denseDocuments: NotebookDenseCatalog["documents"];
  denseBatchState: NotebookDenseCatalog["batchState"];
  densePublish: NotebookDenseCatalog["publish"];
  denseCoverage: NotebookDenseCatalog["coverage"];
  denseCoverageStamp: NotebookDenseCatalog["coverageStamp"];
  denseSearch: NotebookDenseCatalog["search"];
}
type BrokerPort = MemoryPort & NotebookCoursePort & NotebookDensePort;
type Owner = Parameters<MemoryBroker["handle"]>[0];
export interface KnowledgeNamespace {
  idFromName(name: string): { toString(): string };
  get(id: { toString(): string }): BrokerPort;
}

// Restore and deletion logs are tenant-wide in R2. All owners in that tenant
// share its SQLite shard; every broker query still checks the current user.
export const knowledgeShard = (tenantId: string) => hashValue(["learner-knowledge", tenantId]);

export function knowledgePort(namespace: KnowledgeNamespace): BrokerPort {
  const stub = async (owner: Owner) => namespace.get(namespace.idFromName(await knowledgeShard(owner.tenantId)));
  return {
    handle: async (owner, input) => (await stub(owner)).handle(owner, input),
    review: async (owner, after) => (await stub(owner)).review(owner, after),
    history: async (owner, input) => (await stub(owner)).history(owner, input),
    discoverBlocks: async (owner, scope, query, limit) => (await stub(owner)).discoverBlocks(owner, scope, query, limit),
    searchNotebook: async (owner, ...args) => (await stub(owner)).searchNotebook(owner, ...args),
    discloseNotebook: async (owner, ...args) => (await stub(owner)).discloseNotebook(owner, ...args),
    notebookRevisionCurrent: async (owner, ...args) => (await stub(owner)).notebookRevisionCurrent(owner, ...args),
    denseSources: async (owner, ...args) => (await stub(owner)).denseSources(owner, ...args),
    denseDocuments: async (owner, ...args) => (await stub(owner)).denseDocuments(owner, ...args),
    denseBatchState: async (owner, ...args) => (await stub(owner)).denseBatchState(owner, ...args),
    densePublish: async (owner, ...args) => (await stub(owner)).densePublish(owner, ...args),
    denseCoverage: async (owner, ...args) => (await stub(owner)).denseCoverage(owner, ...args),
    denseCoverageStamp: async (owner, ...args) => (await stub(owner)).denseCoverageStamp(owner, ...args),
    denseSearch: async (owner, ...args) => (await stub(owner)).denseSearch(owner, ...args),
  };
}

export class UserKnowledgeMemory implements BrokerPort {
  private readonly broker: MemoryBroker;
  private readonly courses: NotebookCourseCatalog;
  private readonly dense: NotebookDenseCatalog;
  private readonly vectorize?: NotebookVectorizeCatalog;
  constructor(sql: SqlPort, objects: ObjectStorePort, private readonly serves: (tenantId: string) => Promise<boolean>, vectorize?: NotebookVectorizeOptions) {
    this.courses = new NotebookCourseCatalog(sql, objects);
    this.dense = new NotebookDenseCatalog(sql, objects);
    if (vectorize) this.vectorize = new NotebookVectorizeCatalog(sql, objects, vectorize);
    const entries = new LearnerMemoryStore(new VaultStore(objects), objects, new LearnerMemoryProjection(sql));
    const episodes = new EpisodicMemoryStore(sql, objects);
    this.broker = new MemoryBroker(sql, entries, episodes, { async generate() { throw Error("memory generation unavailable"); } });
  }
  async handle(owner: Owner, input: Parameters<BrokerPort["handle"]>[1]) {
    if (!await this.serves(owner.tenantId)) return { status: 403 };
    // Generation requires a separately admitted and bounded model route.
    // Reject before opening a proposal journal or booking any work.
    if (input.action === "propose") return { status: 503 };
    return this.broker.handle(owner, input);
  }
  async review(owner: Owner, after: string) {
    if (!await this.serves(owner.tenantId)) throw Error("knowledge shard mismatch");
    return this.broker.review(owner, after);
  }
  async history(owner: Owner, input: Parameters<BrokerPort["history"]>[1]) {
    if (!await this.serves(owner.tenantId)) return { status: 403 };
    return this.broker.history(owner, input);
  }
  async discoverBlocks(owner: Owner, scope: LearnerScope, query: string, limit: number) {
    if (!await this.serves(owner.tenantId)) throw Error("knowledge shard mismatch");
    return this.broker.discoverBlocks(owner, scope, query, limit);
  }
  async searchNotebook(...args: Parameters<NotebookCourseCatalog["search"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    return this.courses.search(...args);
  }
  async discloseNotebook(...args: Parameters<NotebookCourseCatalog["disclose"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    return this.courses.disclose(...args);
  }
  async notebookRevisionCurrent(...args: Parameters<NotebookCourseCatalog["current"]>) {
    return await this.serves(args[0].tenantId) && this.courses.current(...args);
  }
  async denseSources(...args: Parameters<NotebookDenseCatalog["sources"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    return this.dense.sources(...args);
  }
  async denseDocuments(...args: Parameters<NotebookDenseCatalog["documents"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    return this.dense.documents(...args);
  }
  async denseBatchState(...args: Parameters<NotebookDenseCatalog["batchState"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    return this.dense.batchState(...args);
  }
  async densePublish(...args: Parameters<NotebookDenseCatalog["publish"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    return this.dense.publish(...args);
  }
  async denseCoverage(...args: Parameters<NotebookDenseCatalog["coverage"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    if (this.vectorize) return !!await this.vectorize.coverageStamp(...args);
    return this.dense.coverage(...args);
  }
  async denseCoverageStamp(...args: Parameters<NotebookDenseCatalog["coverageStamp"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    if (this.vectorize) return this.vectorize.coverageStamp(...args);
    return this.dense.coverageStamp(...args);
  }
  async denseSearch(...args: Parameters<NotebookDenseCatalog["search"]>) {
    if (!await this.serves(args[0].tenantId)) throw Error("knowledge shard mismatch");
    if (this.vectorize) return this.vectorize.search(...args);
    return this.dense.search(...args);
  }
}
