import { refKey, type ArtifactRef } from "../../contracts/src/artifacts.js";
import type { EmbeddingProfile } from "../../contracts/src/retrieval.js";
import { hashValue } from "../../core/src/collection.js";
import type { BudgetedPassage } from "../../core/src/retrieval/token-chunks.js";
import { MAX_EMBEDDING_INPUTS, MAX_EMBEDDING_TOKENS, type EmbeddingTokenizer } from "./embedding-batch.js";
import type { EmbeddingAuthority, EmbeddingCheckPhase, EmbeddingRequest, EmbeddingResult } from "./embedding-broker.js";

type Owner = Pick<EmbeddingAuthority, "tenantId" | "userId">;
type Passage = Pick<BudgetedPassage, "id" | "input" | "mode" | "candidate">;
type Dense = Extract<EmbeddingResult, { mode: "dense" }>;
type PauseReason = Extract<EmbeddingResult, { mode: "lexical" }>["reason"] | "source" | "publication";

export interface CourseDocumentJob {
  source: ArtifactRef; indexRevision: string; index: EmbeddingProfile;
}
export interface CourseDocumentBatch extends CourseDocumentJob, Owner {
  id: string; sourceHash: string; inputDigest: string; passageIds: readonly string[];
}
export interface CourseDocumentTarget {
  /** Private source owner supplies the ordered, immutable manifest and exact rendered inputs. */
  read(owner: Owner, source: ArtifactRef): Promise<{ contentHash: string; passages: readonly Passage[] } | null>;
  /** Check source access, generation and input digest in both phases. Foreground work pauses new dispatches. */
  state(batch: CourseDocumentBatch, phase: EmbeddingCheckPhase): Promise<"indexed" | "eligible" | "paused">;
  /** Publish vectors and the coverage marker together only while the exact batch is current. */
  publishIfCurrent(batch: CourseDocumentBatch, result: Dense): Promise<boolean>;
}
type IndexProgress = { indexed: number; lexicalOnly: number } &
  ({ status: "complete" } | { status: "paused"; reason: PauseReason });

export async function indexCourseDocuments(owner: Owner, job: CourseDocumentJob, target: CourseDocumentTarget,
  tokenizer: EmbeddingTokenizer | null, embed: (request: EmbeddingRequest, authority: EmbeddingAuthority) => Promise<EmbeddingResult>
): Promise<IndexProgress> {
  let indexed = 0, lexicalOnly = 0;
  const pause = (reason: PauseReason): IndexProgress => ({ status: "paused", reason, indexed, lexicalOnly });
  if (!job.indexRevision.trim() || job.source.tenantId !== owner.tenantId || !job.source.artifactId || !job.source.revisionId) return pause("source");
  if (!tokenizer) return pause("unavailable");
  const source = await target.read(owner, job.source);
  if (!source?.contentHash) return pause("source");

  // Verify the entire source manifest before the first purchase. Individual inputs stay intact.
  const seen = new Set<string>();
  type Document = { id: string; text: string };
  const batches: Document[][] = [];
  let pending: Document[] = [], tokens = 0;
  for (const p of source.passages) {
    if (!p.id || seen.has(p.id) || p.candidate.corpus !== "course" || refKey(p.candidate.ref) !== refKey(job.source) ||
        p.candidate.contentHash !== source.contentHash) return pause("source");
    seen.add(p.id);
    if (p.mode === "lexical-only") { lexicalOnly++; continue; }
    if (p.mode !== "bounded" || !p.input.trim()) return pause("profile-or-input");
    const count = tokenizer.countInput(p.input);
    if (!Number.isSafeInteger(count) || count < 1) return pause("profile-or-input");
    if (count > MAX_EMBEDDING_TOKENS) { lexicalOnly++; continue; }
    if (pending.length === MAX_EMBEDDING_INPUTS || tokens + count > MAX_EMBEDDING_TOKENS) {
      batches.push(pending); pending = []; tokens = 0;
    }
    pending.push({ id: p.id, text: p.input });
    tokens += count;
  }
  if (pending.length) batches.push(pending);

  for (const [ordinal, docs] of batches.entries()) {
    // A changed payload under the same source/generation/ordinal conflicts with the existing paid attempt.
    const id = await hashValue(["course-document-batch", owner.tenantId, owner.userId, job.indexRevision, refKey(job.source), ordinal]);
    const passageIds = docs.map(d => d.id);
    const batch = { ...job, ...owner, id, passageIds, sourceHash: source.contentHash, inputDigest: await hashValue(docs) };
    const state = await target.state(batch, "dispatch");
    if (state === "paused") return pause("source");
    if (state === "eligible") {
      const result = await embed({ attemptId: id, index: job.index, items: docs.map(d => ({ role: "document", text: d.text })) },
        { ...owner, current: async (phase = "dispatch") => await target.state(batch, phase) === "eligible" });
      if (result.mode === "lexical") return pause(result.reason);
      if (!await target.publishIfCurrent(batch, result)) return pause("publication");
    } else if (state !== "indexed") return pause("source");
    indexed += docs.length;
  }
  return { status: "complete", indexed, lexicalOnly };
}
