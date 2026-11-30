import { hashValue } from "../../../../packages/core/src/collection.js";
import type { LearnerScope } from "../../../../packages/contracts/src/learner-memory.js";
import type { ObjectStorePort } from "../../../../packages/vault/src/object-store.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { NotebookCourseCatalog } from "../../../../packages/vault/src/retrieval/notebook-course-catalog.js";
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
type BrokerPort = MemoryPort & NotebookCoursePort;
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
  };
}

export class UserKnowledgeMemory implements BrokerPort {
  private readonly broker: MemoryBroker;
  private readonly courses: NotebookCourseCatalog;
  constructor(sql: SqlPort, objects: ObjectStorePort, private readonly serves: (tenantId: string) => Promise<boolean>) {
    this.courses = new NotebookCourseCatalog(sql, objects);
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
}
