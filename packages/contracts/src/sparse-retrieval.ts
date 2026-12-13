import { refKey, type Artifact, type ArtifactRef, type EvidenceRef, type Provenance } from "./artifacts.js";
import {
  assertLearnerEntry, type EpisodeRef, type LearnerEntry, type LearnerScope,
} from "./learner-memory.js";

export interface SparseAnchor {
  scope: LearnerScope;
  entryRef: ArtifactRef;
  contentHash: string;
}

export type SparseLeaf =
  | { kind: "source"; ref: EvidenceRef }
  | { kind: "episode"; ref: EpisodeRef };

export interface SparseBlock {
  blockRef: ArtifactRef;
  scope: LearnerScope;
  interval: { from: string; until: string };
  conceptIds: readonly string[];
  entityIds: readonly string[];
  synopsis: string;
  provenance: Extract<Provenance, { state: "derived" }>;
  lifecycle: "current" | "superseded" | "deleted";
  deletionGeneration: number;
  estimatedTokens: number;
  leaves: readonly SparseLeaf[];
}

export interface SparseRetrievalReceipt {
  tenantId: string;
  scope: LearnerScope;
  query: string;
  intentEstimate: string | null;
  anchorRefs: readonly ArtifactRef[];
  blockRefs: readonly ArtifactRef[];
  leaves: readonly SparseLeaf[];
  exclusions: readonly { ref: ArtifactRef | EpisodeRef; reason: string }[];
  routingPreset: string;
  modelRoute: string | null;
  snapshotId: string;
  indexRevision: string;
  deletionGeneration: number;
  tokenUse: { kind: "estimated" | "measured"; count: number } | null;
}

function identifier(value: string): void {
  if (typeof value !== "string" || !value.length || value !== value.trim()
    || value !== value.normalize("NFC") || /\p{Cc}/u.test(value)) {
    throw new Error("invalid normalized identifier");
  }
}

function nonnegativeInteger(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("invalid nonnegative integer");
}

function timestamp(value: string): number {
  const parsed = Date.parse(value);
  if (typeof value !== "string" || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(parsed)) throw new Error("invalid timestamp");
  return parsed;
}

export function scopeKey(scope: LearnerScope): string {
  switch (scope.kind) {
    case "user": return "user";
    case "notebook":
      identifier(scope.notebookId);
      return JSON.stringify([scope.kind, scope.notebookId]);
    case "course":
      identifier(scope.courseKey);
      return JSON.stringify([scope.kind, scope.courseKey]);
    case "concept":
      identifier(scope.courseKey);
      identifier(scope.conceptId);
      return JSON.stringify([scope.kind, scope.courseKey, scope.conceptId]);
    default: throw new Error("invalid learner scope");
  }
}

function assertScopedRef(ref: ArtifactRef | EpisodeRef, tenantId: string): void {
  identifier(ref.tenantId);
  if (ref.tenantId !== tenantId) throw new Error("cross-tenant sparse reference");
  if ("artifactId" in ref) {
    identifier(ref.artifactId);
    identifier(ref.revisionId);
  } else {
    identifier(ref.sessionId);
    identifier(ref.turnRevision);
  }
}

function assertArtifactRef(ref: ArtifactRef, tenantId: string): void {
  assertScopedRef(ref, tenantId);
  identifier(ref.artifactId);
  identifier(ref.revisionId);
}

export function assertEvidenceAnchor(anchor: EvidenceRef["anchor"]): void {
  switch (anchor.kind) {
    case "body": return;
    case "page":
      if (Number.isSafeInteger(anchor.page) && anchor.page >= 1) return;
      break;
    case "span":
      if (Number.isSafeInteger(anchor.start) && Number.isSafeInteger(anchor.end)
        && anchor.start >= 0 && anchor.end > anchor.start) return;
      break;
    case "time":
      if (Number.isFinite(anchor.startSeconds) && Number.isFinite(anchor.endSeconds)
        && anchor.startSeconds >= 0 && anchor.endSeconds > anchor.startSeconds) return;
      break;
  }
  throw new Error("invalid evidence anchor");
}

function assertLeaves(leaves: readonly SparseLeaf[], tenantId: string): void {
  for (const leaf of leaves) {
    switch (leaf.kind) {
      case "source":
        assertArtifactRef(leaf.ref, tenantId);
        assertEvidenceAnchor(leaf.ref.anchor);
        break;
      case "episode":
        assertScopedRef(leaf.ref, tenantId);
        identifier(leaf.ref.sessionId);
        identifier(leaf.ref.turnRevision);
        break;
      default: throw new Error("invalid sparse leaf kind");
    }
  }
}

/** Verifies an original-source claim after the caller resolves the exact artifact. */
export function assertSparseOriginal(ref: EvidenceRef, artifact: Artifact<unknown>): void {
  assertArtifactRef(ref, artifact.tenantId);
  assertEvidenceAnchor(ref.anchor);
  if (refKey(ref) !== refKey(artifact)) throw new Error("wrong original source revision");
  if (artifact.provenance.state !== "original" || !artifact.provenance.sourceLocator.trim()
    || artifact.inputRefs.length !== 0) throw new Error("untransformed original required");
}

export function assertSparseAnchor(anchor: SparseAnchor, entry: LearnerEntry): void {
  assertArtifactRef(anchor.entryRef, entry.tenantId);
  identifier(anchor.contentHash);
  assertLearnerEntry(entry);
  const confirmation = entry.data.confirmation;
  if (entry.data.lifecycle !== "confirmed" || !confirmation) {
    throw new Error("sparse anchor requires a confirmed learner entry");
  }
  identifier(confirmation.userId);
  timestamp(confirmation.confirmedAt);
  if (refKey(anchor.entryRef) !== refKey(entry) || anchor.contentHash !== entry.contentHash
    || scopeKey(anchor.scope) !== scopeKey(entry.data.scope)) {
    throw new Error("sparse anchor does not bind the exact learner scope, revision and hash");
  }
}

export function assertSparseBlock(block: SparseBlock): void {
  const tenantId = block.blockRef.tenantId;
  assertArtifactRef(block.blockRef, tenantId);
  scopeKey(block.scope);
  if (timestamp(block.interval.from) > timestamp(block.interval.until)) {
    throw new Error("reversed sparse block interval");
  }
  for (const id of [...block.conceptIds, ...block.entityIds]) identifier(id);
  if (block.provenance.state !== "derived" || !block.provenance.method.trim()) {
    throw new Error("sparse synopsis requires derived provenance");
  }
  if (typeof block.synopsis !== "string") throw new Error("invalid synopsis");
  if (!["current", "superseded", "deleted"].includes(block.lifecycle)) {
    throw new Error("invalid sparse block lifecycle");
  }
  nonnegativeInteger(block.deletionGeneration);
  nonnegativeInteger(block.estimatedTokens);
  assertLeaves(block.leaves, tenantId);
}

export function assertSparseRetrievalReceipt(receipt: SparseRetrievalReceipt): void {
  const { tenantId } = receipt;
  identifier(tenantId);
  scopeKey(receipt.scope);
  if (typeof receipt.query !== "string" || !receipt.query.trim()
    || (receipt.intentEstimate !== null
      && (typeof receipt.intentEstimate !== "string" || !receipt.intentEstimate.trim()))) {
    throw new Error("invalid retrieval query or intent estimate");
  }
  identifier(receipt.routingPreset);
  if (receipt.modelRoute !== null) identifier(receipt.modelRoute);
  identifier(receipt.snapshotId);
  identifier(receipt.indexRevision);
  nonnegativeInteger(receipt.deletionGeneration);
  for (const refs of [receipt.anchorRefs, receipt.blockRefs]) {
    for (const ref of refs) assertArtifactRef(ref, tenantId);
    if (new Set(refs.map(refKey)).size !== refs.length) throw new Error("duplicate sparse revision");
  }
  assertLeaves(receipt.leaves, tenantId);
  for (const { ref, reason } of receipt.exclusions) {
    assertScopedRef(ref, tenantId);
    if (typeof reason !== "string" || !reason.trim()) throw new Error("missing exclusion reason");
  }
  if (receipt.tokenUse !== null) {
    if (!["estimated", "measured"].includes(receipt.tokenUse.kind)) throw new Error("invalid token use kind");
    nonnegativeInteger(receipt.tokenUse.count);
  }
}
