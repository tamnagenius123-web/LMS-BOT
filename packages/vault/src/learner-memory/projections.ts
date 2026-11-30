import { artifactRef } from "../../../contracts/src/artifacts.js";
import { hashValue } from "../../../core/src/collection.js";
import {
  assertLearnerProjection, codePointLength, projectionCap, type LearnerEntry, type LearnerProjection,
  type ProjectionKind,
} from "../../../contracts/src/learner-memory.js";
import type { LearnerDependentCopies } from "./dependent-copies.js";
import type { LearnerMemoryStore } from "./store.js";

export const projectionPaths = { user: "memory/USER.md", memory: "memory/MEMORY.md" } as const;

export function projectionKindFor(entry: LearnerEntry): ProjectionKind {
  const kind = entry.data.entryKind;
  return kind === "preference" || kind === "profile_attribute" || kind === "goal" ? "user" : "memory";
}

/** Current global statements only. Scope-specific facts remain in the corresponding notebook or wiki view. */
function readableAt(entry: LearnerEntry, userId: string, kind: ProjectionKind, at: number): boolean {
  const data = entry.data;
  return entry.state === "complete" && data.lifecycle === "confirmed" && data.confirmation?.userId === userId
    && data.scope.kind === "user" && data.entryKind !== "tuning_overlay" && projectionKindFor(entry) === kind
    && (data.sourceStatus === "current" || data.sourceStatus === "not_applicable")
    && (data.validFrom === null || Date.parse(data.validFrom) <= at)
    && (data.validUntil === null || Date.parse(data.validUntil) > at);
}

/** Materialize from committed wiki heads. A changed selection during hashing requires a fresh read. */
export async function materializeReadableProjection(
  entries: LearnerMemoryStore, copies: LearnerDependentCopies, tenantId: string, userId: string, kind: ProjectionKind,
  now: () => string,
): Promise<ProjectionGeneration> {
  const copyId = JSON.stringify([userId, projectionPaths[kind]]);
  const select = async () => {
    const heads = await entries.listCurrentEntries(tenantId);
    const at = Date.parse(now());
    return heads.filter(entry => readableAt(entry, userId, kind, at));
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const heads = await select();
    const entryRevisions = heads.map(artifactRef);
    const key = await hashValue([tenantId, userId, kind, entryRevisions, "wiki-projection/v1",
      "verbatim-wiki-renderer/v1", "confirmed-global-current/v1", projectionCap(kind)]);
    const cached = heads.length > 0 && copies.hasProjectionReceipt(tenantId, copyId, key);
    const generation = cached ? null : await generateReadableProjection(kind, tenantId, now(), heads.map(entry => ({
      entry, currentPointer: true, renderedLine: kind === "user" ? entry.data.statement
        : entry.data.statement + " ([wiki](wiki/" + encodeURIComponent(entry.artifactId) + "/" + encodeURIComponent(entry.revisionId) + ".md))",
    })));
    const current = await select();
    if (current.length !== heads.length || current.some((entry, i) => entry.artifactId !== heads[i]?.artifactId
      || entry.revisionId !== heads[i]?.revisionId)) continue;
    // The store reads the deletion log before scanning heads. Close that window before returning any text,
    // including text in a compaction proposal that never reaches the SQLite copy writer.
    const deleted = new Set((await entries.listDeletions(tenantId)).map(record => record.entryId));
    const at = Date.parse(now());
    if (heads.some(entry => deleted.has(entry.artifactId) || !readableAt(entry, userId, kind, at))) continue;
    if (!generation) {
      // Load the body only after the last asynchronous authority check.
      const hit = copies.readProjection(tenantId, copyId, key);
      if (!hit) continue;
      const { body, contentHash, generatedAt } = hit;
      return { status: "generated", result: { body, projection: {
        tenantId, kind, entryRevisions, bodyCodePoints: codePointLength(body), contentHash, generatedAt,
      } } };
    }
    if (generation.status === "generated" && heads.length) {
      const { body, projection } = generation.result;
      copies.save(tenantId, "projection", copyId, heads.map(entry => entry.artifactId), body,
        { key, contentHash: projection.contentHash, generatedAt: projection.generatedAt });
    } else copies.discard(tenantId, "projection", copyId);
    return generation;
  }
  throw new Error("learner projection heads changed during generation");
}

const sha256 = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map(v => v.toString(16).padStart(2, "0")).join("");
export interface ProjectionCandidate {
  readonly entry: LearnerEntry; readonly renderedLine: string; readonly currentPointer: boolean;
}
export interface CompressionProposal {
  readonly kind: ProjectionKind; readonly maximumCodePoints: number;
  readonly currentCodePoints: number; readonly proposedLines: readonly string[];
  readonly overflowLines: readonly string[];
  readonly reason: "projection_overflow";
}
export interface GeneratedReadableProjection { readonly projection: LearnerProjection; readonly body: string }
export type ProjectionGeneration =
  | { readonly status: "generated"; readonly result: GeneratedReadableProjection }
  | { readonly status: "compression_proposed"; readonly proposal: CompressionProposal };
export async function generateReadableProjection(
  kind: ProjectionKind, tenantId: string, generatedAt: string, candidates: readonly ProjectionCandidate[],
): Promise<ProjectionGeneration> {
  const maximum = projectionCap(kind);
  const confirmed = candidates.filter(c => c.entry.tenantId === tenantId &&
    c.entry.data.lifecycle === "confirmed" && c.currentPointer)
    .map(c => c.renderedLine);
  const body = confirmed.join("\n");
  const count = codePointLength(body);
  if (count > maximum) {
    const kept: string[] = []; const overflow: string[] = []; let used = 0;
    for (const line of confirmed) {
      const cost = codePointLength(line) + (kept.length ? 1 : 0);
      if (used + cost <= maximum) { kept.push(line); used += cost; } else overflow.push(line);
    }
    return { status: "compression_proposed", proposal: { kind, maximumCodePoints: maximum,
      currentCodePoints: count, proposedLines: kept, overflowLines: overflow, reason: "projection_overflow" } };
  }
  const sourceEntries = candidates.filter(c => c.entry.tenantId === tenantId &&
    c.entry.data.lifecycle === "confirmed" && c.currentPointer).map(c => c.entry);
  const contentHash = await sha256(body);
  const projection: LearnerProjection = { tenantId, kind, bodyCodePoints: count,
    entryRevisions: sourceEntries.map(e => ({ tenantId: e.tenantId, artifactId: e.artifactId, revisionId: e.revisionId })),
    contentHash, generatedAt };
  assertLearnerProjection(projection, sourceEntries);
  return { status: "generated", result: { projection, body } };
}
