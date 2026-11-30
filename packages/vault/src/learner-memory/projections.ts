import {
  assertLearnerProjection, codePointLength, projectionCap, type LearnerEntry, type LearnerProjection,
  type ProjectionKind,
} from "../../../contracts/src/learner-memory.js";

// Readable learner projection generator (MY05.1 surface). Works over
// the canonical LearnerProjection contract as-is — no second schema.
// Only confirmed, current-pointer entries of the tenant render;
// overflow produces a compaction proposal and never silently
// truncates a confirmed entry. This plural `projections.ts` is the
// candidate generator; it is not the singular `projection.ts` SQLite
// storage projection. The frozen SOUL projection is not writable by
// tenant tools. SPEC-UNDECIDED: canonical rendering template;
// ordering and priority of confirmed entries; pointer definition and
// source; compaction algorithm and who approves compaction; whether
// stale confirmed entries are excluded or labelled.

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
