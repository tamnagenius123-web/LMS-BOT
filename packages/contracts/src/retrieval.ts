import { artifactRef, refKey, type Artifact, type ArtifactRef, type EvidenceRef } from "./artifacts.js";
import { assertLearnerEntry, assertLearnerSnapshot, assertNotebookSourceSet, type EpisodeRef,
  type LearnerEntry, type LearnerScope, type LearnerSnapshot, type NotebookSourceSet } from "./learner-memory.js";
import type { AudioChunkData, MediaBundleData } from "./media.js";
import type { ChunkTranscriptData, TranscriptData } from "./speech.js";
import { assertEvidenceAnchor, assertSparseOriginal, scopeKey, type SparseRetrievalReceipt } from "./sparse-retrieval.js";

const profileFields = ["id", "revision", "compatibilityGroup", "modelRevision", "adapterRevision",
  "tokenizerRevision", "pooling", "queryTemplate", "documentTemplate", "normalization", "encoding",
  "truncationPolicy", "priceSnapshot", "payerRef"] as const;
export type EmbeddingProfile = Record<typeof profileFields[number], string> & { dimensions: number };
export function sameEmbeddingProfile(a: EmbeddingProfile, b: EmbeddingProfile): boolean {
  return a.dimensions === b.dimensions && profileFields.every(k => a[k] === b[k]);
}
const purposeCorpus = { "course-evidence": "course", "learner-context": "wiki", "episode-history": "episode" } as const;
export type RetrievalPurpose = keyof typeof purposeCorpus;
export type RetrievalCandidate =
  | { corpus: "course"; ref: EvidenceRef; contentHash: string }
  | { corpus: "wiki"; ref: ArtifactRef; contentHash: string }
  | { corpus: "episode"; ref: EpisodeRef; contentHash: string };
type Owner = { tenantId: string; userId: string };
type Visibility = "published" | "revoked" | "deleting" | "deleted";
type CourseRow = { corpus: "course"; source: Artifact<unknown>; anchors: readonly EvidenceRef["anchor"][] };

/** The scoped publication catalog supplies authority independently of the search index. */
export type RetrievalPublication = Owner & { visibility: Visibility } & (CourseRow
  | { corpus: "wiki"; entry: LearnerEntry }
  | { corpus: "episode"; ref: EpisodeRef; scope: LearnerScope; contentHash: string; retainedUntil: string });
export type PublicationLookup = (owner: Owner, ref: ArtifactRef | EpisodeRef) => RetrievalPublication | null;

export interface RetrievalContext extends Owner, Pick<SparseRetrievalReceipt, "scope" | "indexRevision" | "deletionGeneration"> {
  snapshot: LearnerSnapshot; sourceSet: NotebookSourceSet; profile: EmbeddingProfile;
  chunkerRevision: string; analyzerRevision: string; now: string; allowDerivedLearnerContext: boolean;
}
export interface RetrievalReceipt extends Owner, Pick<SparseRetrievalReceipt, "scope" | "snapshotId" | "indexRevision" | "deletionGeneration"> {
  purpose: RetrievalPurpose; notebookId: string; sourceSetRevision: string; profile: EmbeddingProfile;
  chunkerRevision: string; analyzerRevision: string; accepted: readonly RetrievalCandidate[];
}

function pinnedProfile(profile: EmbeddingProfile): EmbeddingProfile {
  const fields = Object.fromEntries(profileFields.map(k => [k, profile[k]])) as Record<typeof profileFields[number], string>;
  return { ...fields, dimensions: profile.dimensions };
}

function receiptScope(scope: LearnerScope): LearnerScope {
  switch (scope.kind) {
    case "user": return { kind: "user" };
    case "course": return { kind: "course", courseKey: scope.courseKey };
    case "notebook": return { kind: "notebook", notebookId: scope.notebookId };
    case "concept": return { kind: "concept", courseKey: scope.courseKey, conceptId: scope.conceptId };
  }
}

function verifyContext(ctx: RetrievalContext, purpose: RetrievalPurpose): void {
  assertLearnerSnapshot(ctx.snapshot);
  assertNotebookSourceSet(ctx.sourceSet);
  scopeKey(ctx.scope);
  const notebook = ctx.snapshot.notebookSourceSet;
  const pins = [ctx.tenantId, ctx.userId, ctx.indexRevision, ctx.chunkerRevision, ctx.analyzerRevision,
    ctx.sourceSet.notebookId, ctx.sourceSet.revisionId, ctx.snapshot.snapshotId, ...profileFields.map(k => ctx.profile[k])];
  if (!Object.hasOwn(purposeCorpus, purpose) || pins.some(v => typeof v !== "string" || !v.trim()) ||
      !Number.isSafeInteger(ctx.profile.dimensions) || ctx.profile.dimensions < 1 ||
      !Number.isSafeInteger(ctx.deletionGeneration) || ctx.deletionGeneration < 0 || !Number.isFinite(Date.parse(ctx.now)) ||
      ctx.snapshot.tenantId !== ctx.tenantId || ctx.sourceSet.tenantId !== ctx.tenantId ||
      notebook?.notebookId !== ctx.sourceSet.notebookId || notebook.revisionId !== ctx.sourceSet.revisionId ||
      (ctx.scope.kind === "notebook" && ctx.scope.notebookId !== notebook.notebookId)) throw new Error("invalid retrieval pins");
}

function anchorOf(a: EvidenceRef["anchor"]): EvidenceRef["anchor"] {
  assertEvidenceAnchor(a);
  switch (a.kind) {
    case "body": return { kind: a.kind };
    case "span": return { kind: a.kind, start: a.start, end: a.end };
    case "page": return { kind: a.kind, page: a.page };
    case "time": return { kind: a.kind, startSeconds: a.startSeconds, endSeconds: a.endSeconds };
  }
}

function currentRow(ctx: Owner, ref: ArtifactRef | EpisodeRef, lookup: PublicationLookup): RetrievalPublication | null {
  if (ref.tenantId !== ctx.tenantId) return null;
  const row = lookup({tenantId: ctx.tenantId, userId: ctx.userId}, ref);
  return row?.visibility === "published" && row.tenantId === ctx.tenantId && row.userId === ctx.userId ? row : null;
}

// A stitched time citation must resolve to a present segment, its paid chunk result and the committed original
// recording bytes. A partial transcript can establish only a span covered by one present segment.
function recordedSpan(ctx: RetrievalContext, source: Artifact<unknown>, anchor: EvidenceRef["anchor"], lookup: PublicationLookup): boolean {
  if (anchor.kind !== "time" || source.kind !== "Transcript" || source.provenance.state !== "derived") return false;
  const transcript = source.data as TranscriptData;
  const segment = transcript.segments?.find(s => s.startSeconds <= anchor.startSeconds && s.endSeconds >= anchor.endSeconds);
  const bundleRef = source.inputRefs[0];
  if (!segment || !segment.text.trim() || !bundleRef || !source.inputRefs.some(r => refKey(r) === refKey(segment.result))) return false;
  const read = (ref: ArtifactRef, kind: string) => {
    const row = currentRow(ctx, ref, lookup);
    if (row?.corpus !== "course") return null;
    const artifact = row.source;
    return refKey(artifact) === refKey(ref) && artifact.kind === kind && artifact.courseKey === source.courseKey &&
      artifact.weekKey === source.weekKey && (artifact.state === "complete" || artifact.state === "partial") ? artifact : null;
  };
  const bundle = read(bundleRef, "MediaBundle");
  const result = read(segment.result, "ChunkTranscript");
  const chunk = read(segment.chunk, "AudioChunk");
  if (!bundle || !chunk || !result || result.state !== "complete" || chunk.state !== "complete") return false;
  const media = bundle.data as MediaBundleData;
  const words = result.data as ChunkTranscriptData;
  const audio = chunk.data as AudioChunkData;
  const recording = media.original;
  const slice = media.audio?.chunks.find(c => refKey(c.chunk) === refKey(segment.chunk) && c.index === segment.index);
  return !!recording?.objectKey && /^[a-f0-9]{64}$/i.test(recording.sha256) && recording.byteSize > 0 &&
    (recording.durationSeconds === null || anchor.endSeconds <= recording.durationSeconds) &&
    !!slice && slice.startSeconds === segment.startSeconds && slice.endSeconds === segment.endSeconds &&
    audio.startSeconds === slice.startSeconds && audio.endSeconds === slice.endSeconds && audio.index === slice.index &&
    audio.sha256 === slice.sha256 && !!slice.objectKey && audio.objectKey === slice.objectKey &&
    audio.byteSize === slice.byteSize && slice.byteSize > 0 && /^[a-f0-9]{64}$/i.test(slice.sha256) &&
    audio.itemId === media.itemId && audio.courseKey === media.courseKey && audio.contentId === media.contentId &&
    media.itemId === transcript.itemId && media.contentId === transcript.contentId && media.courseKey === source.courseKey &&
    words.index === segment.index && words.offsetSeconds === slice.startSeconds &&
    words.durationSeconds === slice.endSeconds - slice.startSeconds && words.text === segment.text &&
    refKey(words.chunk) === refKey(segment.chunk) &&
    result.inputRefs.some(r => refKey(r) === refKey(segment.chunk)) && result.inputRefs.some(r => refKey(r) === refKey(bundleRef));
}

function eligible(ctx: RetrievalContext, purpose: RetrievalPurpose, hit: RetrievalCandidate, lookup: PublicationLookup): boolean {
  if (hit.corpus !== purposeCorpus[purpose] || !hit.contentHash) return false;
  if (hit.corpus === "course" && !ctx.sourceSet.sources.some(r => refKey(r) === refKey(hit.ref))) return false;
  if (hit.corpus === "wiki" && !ctx.snapshot.entryRevisions.some(r => refKey(r) === refKey(hit.ref))) return false;
  const row = currentRow(ctx, hit.ref, lookup);
  if (!row) return false;
  if (hit.corpus === "course" && row.corpus === "course") {
    const source = row.source;
    if (refKey(source) !== refKey(hit.ref) || source.kind === "learner-entry" || source.contentHash !== hit.contentHash ||
        (source.state !== "complete" && source.state !== "partial") ||
        ("courseKey" in ctx.scope && source.courseKey !== ctx.scope.courseKey)) return false;
    try {
      const key = JSON.stringify(anchorOf(hit.ref.anchor));
      if (!row.anchors.some(a => JSON.stringify(anchorOf(a)) === key)) return false;
      if (source.kind === "Transcript") return recordedSpan(ctx, source, hit.ref.anchor, lookup);
      assertSparseOriginal(hit.ref, source);
      return source.state === "complete";
    } catch { return false; }
  }
  if (hit.corpus === "wiki" && row.corpus === "wiki") {
    const entry = row.entry, data = entry.data, now = Date.parse(ctx.now);
    if (entry.state !== "complete" || refKey(entry) !== refKey(hit.ref) || entry.contentHash !== hit.contentHash ||
        scopeKey(data.scope) !== scopeKey(ctx.scope) || (data.validFrom !== null && !(Date.parse(data.validFrom) <= now)) ||
        (data.validUntil !== null && !(Date.parse(data.validUntil) > now))) return false;
    try { assertLearnerEntry(entry); } catch { return false; }
    return retrievableLifecycle(data.lifecycle, { confirmedByOwner: data.confirmation?.userId === ctx.userId,
      allowDerived: ctx.allowDerivedLearnerContext });
  }
  return hit.corpus === "episode" && row.corpus === "episode" && row.ref.tenantId === ctx.tenantId &&
    !!hit.ref.sessionId && !!hit.ref.turnRevision && row.ref.sessionId === hit.ref.sessionId &&
    row.ref.turnRevision === hit.ref.turnRevision && scopeKey(row.scope) === scopeKey(ctx.scope) &&
    row.contentHash === hit.contentHash && Date.parse(row.retainedUntil) > Date.parse(ctx.now);
}

/** RAG-10: the one lifecycle rule for learner context. Only an entry its owner confirmed, or an active derived entry
 *  where derived context is allowed, can be retrieved; proposed, contested, superseded, archived and deleted entries
 *  never are, so a superseded entry cannot outrank or replace its confirmed successor. History questions are answered
 *  from episodes, not from superseded learner entries. Evaluations apply this same predicate. */
export function retrievableLifecycle(lifecycle: LearnerEntry["data"]["lifecycle"],
  owner: { confirmedByOwner: boolean; allowDerived: boolean }): boolean {
  return (lifecycle === "confirmed" && owner.confirmedByOwner) || (lifecycle === "active_derived" && owner.allowDerived);
}

/** Keep exact pointers and hashes without copying raw corpus text or index-supplied metadata. */
function receiptRef(hit: RetrievalCandidate): RetrievalCandidate {
  const { corpus, contentHash } = hit;
  if (corpus === "wiki") return { corpus, contentHash, ref: artifactRef(hit.ref) };
  if (corpus === "course") return { corpus, contentHash, ref: { ...artifactRef(hit.ref), anchor: anchorOf(hit.ref.anchor) } };
  const { tenantId, sessionId, turnRevision } = hit.ref;
  return { corpus, contentHash, ref: { tenantId, sessionId, turnRevision } };
}

export function admitRetrieval(ctx: RetrievalContext, purpose: RetrievalPurpose,
  hits: readonly RetrievalCandidate[], lookup: PublicationLookup): RetrievalReceipt {
  verifyContext(ctx, purpose);
  const unique = new Map<string, RetrievalCandidate>();
  for (const hit of hits) {
    if (!eligible(ctx, purpose, hit, lookup)) continue;
    const selected = receiptRef(hit);
    unique.set(JSON.stringify(selected), selected);
  }
  return { tenantId: ctx.tenantId, userId: ctx.userId, purpose, scope: receiptScope(ctx.scope),
    notebookId: ctx.sourceSet.notebookId, sourceSetRevision: ctx.sourceSet.revisionId, snapshotId: ctx.snapshot.snapshotId,
    profile: pinnedProfile(ctx.profile), indexRevision: ctx.indexRevision, analyzerRevision: ctx.analyzerRevision,
    chunkerRevision: ctx.chunkerRevision, deletionGeneration: ctx.deletionGeneration, accepted: [...unique.values()] };
}

/** Resume, cache and final disclosure re-read current publications even if the run pins are unchanged. */
export function assertRetrievalDisclosure(ctx: RetrievalContext, receipt: RetrievalReceipt, lookup: PublicationLookup): void {
  verifyContext(ctx, receipt.purpose);
  if (receipt.tenantId !== ctx.tenantId || receipt.userId !== ctx.userId || receipt.snapshotId !== ctx.snapshot.snapshotId ||
      scopeKey(receipt.scope) !== scopeKey(ctx.scope) || receipt.notebookId !== ctx.sourceSet.notebookId ||
      receipt.sourceSetRevision !== ctx.sourceSet.revisionId || !sameEmbeddingProfile(receipt.profile, ctx.profile) ||
      receipt.indexRevision !== ctx.indexRevision ||
      receipt.analyzerRevision !== ctx.analyzerRevision || receipt.chunkerRevision !== ctx.chunkerRevision ||
      !Number.isSafeInteger(receipt.deletionGeneration) || receipt.deletionGeneration < 0 ||
      ctx.deletionGeneration < receipt.deletionGeneration || receipt.accepted.some(hit => !eligible(ctx, receipt.purpose, hit, lookup)))
    throw new Error("retrieval disclosure no longer authorized");
}
