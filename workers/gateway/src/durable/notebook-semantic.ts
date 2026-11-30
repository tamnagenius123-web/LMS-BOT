import { randomUUID } from "node:crypto";
import { browserRefSchema } from "../../../../packages/contracts/src/browser.js";
import { hashValue } from "../../../../packages/core/src/collection.js";
import { chunkPassage } from "../../../../packages/core/src/retrieval/token-chunks.js";
import { MAX_EMBEDDING_TOKENS } from "../../../../packages/providers/src/embedding-batch.js";
import type { NotebookCourseReceipt } from "../../../../packages/vault/src/retrieval/notebook-course-catalog.js";
import { notebookDenseGeneration, type NotebookDenseChunk } from "../../../../packages/vault/src/retrieval/notebook-dense-catalog.js";
import type { CourseOwner } from "./course-embedding-policy.js";
import { openCourseEmbeddingRuntime, type CourseEmbeddingBindings } from "./course-embedding-runtime.js";
import type { NotebookDensePort } from "./user-knowledge.js";

export type NotebookSemanticInput = { notebookId: string; sourceSetRevisionId: string; requestId: string } &
  ({ kind: "query"; query: string; limit: number } | { kind: "prepare" } | { kind: "current"; indexRevision: string });
export type NotebookSemanticResult = { kind: "query"; receipt: NotebookCourseReceipt | null; indexRevision?: string } | { kind: "current"; current: boolean } |
  { kind: "prepare"; state: "ready" | "more" | "unavailable" };

export async function semanticNotebook(owner: CourseOwner, sessionDigest: string, input: NotebookSemanticInput,
  bindings: CourseEmbeddingBindings, knowledge: NotebookDensePort): Promise<NotebookSemanticResult> {
  const unavailable: NotebookSemanticResult = input.kind === "query" ? { kind: "query", receipt: null } :
    input.kind === "current" ? { kind: "current", current: false } : { kind: "prepare", state: "unavailable" };
  if (![input.requestId, input.notebookId, input.sourceSetRevisionId].every(id => browserRefSchema.safeParse(id).success) ||
      (input.kind === "query" && (!input.query?.trim() || input.query.length > 512 || !Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 30))) return unavailable;
  try {
    const runtime = await openCourseEmbeddingRuntime(owner, sessionDigest, bindings);
    if (!runtime) return unavailable;
    const indexRevision = await notebookDenseGeneration(owner, input.notebookId, runtime.profile);
    const pin = { notebookId: input.notebookId, sourceSetRevisionId: input.sourceSetRevisionId, indexRevision, profile: runtime.profile };
    const currentSet = () => knowledge.notebookRevisionCurrent(owner, pin.notebookId, pin.sourceSetRevisionId);
    if (input.kind === "current") return { kind: "current", current: input.indexRevision === indexRevision &&
      await runtime.current(() => knowledge.denseCoverage(owner, pin)) };
    const sql = bindings.sql, now = bindings.now ?? Date.now;
    const principal = [owner.tenantId, owner.userId];
    sql.run(`CREATE TABLE IF NOT EXISTS notebook_foreground (
      tenant TEXT, actor TEXT, lease TEXT, expires INTEGER NOT NULL, PRIMARY KEY(tenant,actor,lease))`);
    sql.run("DELETE FROM notebook_foreground WHERE tenant=? AND actor=? AND expires<=?", ...principal, now());
    if (input.kind === "query") {
      const lease = randomUUID();
      // A crash relinquishes scheduling priority. The paid counter independently protects any outstanding charge.
      const extend = () => sql.run("UPDATE notebook_foreground SET expires=? WHERE tenant=? AND actor=? AND lease=?", now() + 30_000, ...principal, lease);
      sql.run("INSERT INTO notebook_foreground VALUES(?,?,?,?)", ...principal, lease, now() + 30_000);
      try {
        const covered = async () => { extend(); return knowledge.denseCoverage(owner, pin); };
        if (!await runtime.current(covered)) return unavailable;
        const attemptId = await hashValue(["notebook-query", ...principal, input.requestId]);
        const result = await runtime.embed({ attemptId, index: pin.profile, items: [{ role: "query", text: input.query }] }, covered);
        if (result.mode !== "dense") return unavailable;
        const receipt = await knowledge.denseSearch(owner, pin, result.vectors[0]!, input.limit);
        return receipt?.sourceSetRevisionId === pin.sourceSetRevisionId && receipt.hits.length && await runtime.current(covered)
          ? { kind: "query", receipt, indexRevision } : unavailable;
      } finally { sql.run("DELETE FROM notebook_foreground WHERE tenant=? AND actor=? AND lease=?", ...principal, lease); }
    }
    const foreground = () => !!sql.rows("SELECT 1 FROM notebook_foreground WHERE tenant=? AND actor=? AND expires>? LIMIT 1", ...principal, now()).length;
    sql.run(`CREATE TABLE IF NOT EXISTS notebook_prepare_request (
      tenant TEXT, actor TEXT, request TEXT, batch TEXT NOT NULL, PRIMARY KEY(tenant,actor,request))`);
    const request = await hashValue(["notebook-prepare", ...principal, input.requestId]);
    const sources = await knowledge.denseSources(owner, pin);
    if (!sources?.length || !await runtime.current(currentSet)) return unavailable;
    let deferred = false;
    for (const source of sources) {
      const doc = await knowledge.denseDocuments(owner, pin, source);
      if (!doc) return unavailable;
      const chunks = doc.passages.flatMap(p => chunkPassage(p, { tokenizerRevision: runtime.tokenizer.revision,
        maxTokens: MAX_EMBEDDING_TOKENS, countInput: runtime.tokenizer.countInput }));
      const layout: NotebookDenseChunk[] = chunks.map(c => ({ id: c.id, mode: c.mode,
        tokens: c.mode === "bounded" ? runtime.tokenizer.countInput(c.input) : null }));
      const result = await runtime.indexDocuments({ source, indexRevision, index: pin.profile }, {
        async read() { return { contentHash: doc.contentHash, passages: chunks }; },
        async state(batch, phase = "dispatch") {
          const state = await knowledge.denseBatchState(owner, pin, batch, layout);
          if (state !== "eligible" || phase === "readback") return state;
          if (!foreground()) {
            sql.run("INSERT OR IGNORE INTO notebook_prepare_request VALUES(?,?,?,?)", ...principal, request, batch.id);
            if (sql.rows("SELECT batch FROM notebook_prepare_request WHERE tenant=? AND actor=? AND request=?", ...principal, request)[0]?.batch === batch.id)
              return "eligible";
          }
          deferred = true;
          return "paused";
        },
        publishIfCurrent: (batch, result) => knowledge.densePublish(owner, pin, batch, layout, result),
      }, currentSet);
      if (result.status === "paused") return deferred && await runtime.current(currentSet) ? { kind: "prepare", state: "more" } : unavailable;
    }
    return await runtime.current(() => knowledge.denseCoverage(owner, pin)) ? { kind: "prepare", state: "ready" } : unavailable;
  } catch { return unavailable; }
}
