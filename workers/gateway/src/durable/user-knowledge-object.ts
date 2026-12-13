import { DurableObject } from "cloudflare:workers";
import { r2ObjectStore, type R2BucketLike } from "../../../collector/src/r2-object-store.js";
import { doSqlPort, type DoStorageLike } from "./do-sql.js";
import { knowledgeShard, UserKnowledgeMemory, type KnowledgeNamespace } from "./user-knowledge.js";
import { notebookVectorizeOptions, type NotebookVectorizeBindings } from "../../../../packages/vault/src/retrieval/notebook-vectorize-catalog.js";

export class UserKnowledgeDORuntime extends DurableObject {
  private readonly impl: UserKnowledgeMemory;
  constructor(ctx: { id: { toString(): string }; storage: DoStorageLike }, env: { VAULT: R2BucketLike; USER_KNOWLEDGE: KnowledgeNamespace } & NotebookVectorizeBindings) {
    super(ctx, env);
    this.impl = new UserKnowledgeMemory(doSqlPort(ctx.storage), r2ObjectStore(env.VAULT),
      async tenantId => env.USER_KNOWLEDGE.idFromName(await knowledgeShard(tenantId)).toString() === ctx.id.toString(), notebookVectorizeOptions(env));
  }
  handle(...args: Parameters<UserKnowledgeMemory["handle"]>) { return this.impl.handle(...args); }
  review(...args: Parameters<UserKnowledgeMemory["review"]>) { return this.impl.review(...args); }
  history(...args: Parameters<UserKnowledgeMemory["history"]>) { return this.impl.history(...args); }
  discoverBlocks(...args: Parameters<UserKnowledgeMemory["discoverBlocks"]>) { return this.impl.discoverBlocks(...args); }
  searchNotebook(...args: Parameters<UserKnowledgeMemory["searchNotebook"]>) { return this.impl.searchNotebook(...args); }
  discloseNotebook(...args: Parameters<UserKnowledgeMemory["discloseNotebook"]>) { return this.impl.discloseNotebook(...args); }
  notebookRevisionCurrent(...args: Parameters<UserKnowledgeMemory["notebookRevisionCurrent"]>) { return this.impl.notebookRevisionCurrent(...args); }
  denseSources(...args: Parameters<UserKnowledgeMemory["denseSources"]>) { return this.impl.denseSources(...args); }
  denseDocuments(...args: Parameters<UserKnowledgeMemory["denseDocuments"]>) { return this.impl.denseDocuments(...args); }
  denseBatchState(...args: Parameters<UserKnowledgeMemory["denseBatchState"]>) { return this.impl.denseBatchState(...args); }
  densePublish(...args: Parameters<UserKnowledgeMemory["densePublish"]>) { return this.impl.densePublish(...args); }
  denseCoverage(...args: Parameters<UserKnowledgeMemory["denseCoverage"]>) { return this.impl.denseCoverage(...args); }
  denseCoverageStamp(...args: Parameters<UserKnowledgeMemory["denseCoverageStamp"]>) { return this.impl.denseCoverageStamp(...args); }
  denseSearch(...args: Parameters<UserKnowledgeMemory["denseSearch"]>) { return this.impl.denseSearch(...args); }
  fetch() { return Response.json({ error: "rpc_only" }, { status: 404 }); }
}
