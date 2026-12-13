import { z } from "zod";
import { refKey, type Artifact, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { isCollectionFault, type CollectionSnapshot, type CourseTarget } from "../../../packages/contracts/src/collection.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

const text = z.string().min(1).refine(value => value.trim().length > 0);
const refSchema = z.object({ tenantId: text, artifactId: text, revisionId: text });
const targetSchema = z.object({ tenantId: text, courseKey: text, sourceId: text, service: z.enum(["canvas", "learningx"]) });
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const snapshotSchema = z.object({
  roundId: text, previousRoundId: text.optional(), targetCourses: z.array(targetSchema).min(1),
  status: z.enum(["collected", "partial", "awaiting-auth", "failed"]),
  results: z.array(z.object({ target: targetSchema, status: z.enum(["collected", "awaiting-auth", "failed"]),
    fault: z.custom(isCollectionFault).optional(), snapshot: z.object({
      cursor: text.nullable(), seenIds: z.array(z.object({ itemId: text, revisionId: text })),
      dailyBudget: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), requestLimit: count, requestsUsed: count }).nullable(),
      discoveredIds: z.array(text), bodyFetchedIds: z.array(text), paginationComplete: z.boolean(),
      artifactRefs: z.array(refSchema), newRevisionRefs: z.array(refSchema), completeScanIds: z.array(text).nullable(),
      seenIdsUnknown: z.literal(true).optional(),
      carriedOver: z.literal(true).optional(),   // U94: carried over unread by a retry
    }),
  })).min(1),
});
const targetKey = (target: CourseTarget) => JSON.stringify([target.tenantId, target.courseKey, target.sourceId, target.service]);
const unique = (values: readonly string[]) => new Set(values).size === values.length;
function invalid(): never { throw new Error("invalid inbox collection snapshot"); }

/** Exact committed read only: no collection-ledger reconciliation or original-body reads. */
export async function readInboxSnapshot(vault: VaultStore, owner: { tenantId: string; userId: string },
  ref: ArtifactRef): Promise<Artifact<CollectionSnapshot> | null> {
  const namespace = await collectionNamespace(owner), prefix = `${namespace}/collection/`;
  if (!refSchema.safeParse(ref).success || ref.tenantId !== owner.tenantId || !ref.artifactId.startsWith(prefix)) invalid();
  const roundId = decodeURIComponent(ref.artifactId.slice(prefix.length));
  if (!text.safeParse(roundId).success || ref.artifactId !== prefix + encodeURIComponent(roundId)) invalid();
  const artifact = await vault.readRevision(ref);
  if (!artifact) return null;
  const parsed = snapshotSchema.safeParse(artifact.data);
  if (!parsed.success || artifact.schemaVersion !== "1" || artifact.kind !== "CollectionSnapshot"
    || refKey(artifact) !== refKey(ref) || !Array.isArray(artifact.inputRefs) || !Array.isArray(artifact.evidenceRefs)) invalid();
  const data = parsed.data;
  if (data.roundId !== roundId || data.previousRoundId === data.roundId
    || artifact.revisionId !== artifact.contentHash || artifact.contentHash !== await hashValue(artifact.data)
    || data.targetCourses.some(target => target.tenantId !== owner.tenantId)
    || !unique(data.targetCourses.map(target => target.courseKey)) || !unique(data.targetCourses.map(target => target.sourceId))
    || JSON.stringify(data.targetCourses.map(targetKey)) !== JSON.stringify(data.results.map(result => targetKey(result.target)))) invalid();

  const allRefs = new Set<string>();
  for (const result of data.results) {
    const { snapshot, target, status, fault } = result;
    if ((status === "collected" && (fault !== undefined || !snapshot.paginationComplete || snapshot.cursor !== null))
      || (status !== "collected" && snapshot.paginationComplete)
      || (status === "awaiting-auth") !== (fault === "reauth_required")
      || (snapshot.dailyBudget && snapshot.dailyBudget.requestsUsed > snapshot.dailyBudget.requestLimit)
      || !unique(snapshot.seenIds.map(entry => JSON.stringify([entry.itemId, entry.revisionId])))
      || !unique(snapshot.discoveredIds) || !unique(snapshot.bodyFetchedIds)
      || snapshot.bodyFetchedIds.some(item => !snapshot.discoveredIds.includes(item))
      || (snapshot.completeScanIds !== null && (!snapshot.paginationComplete || !unique(snapshot.completeScanIds)
        || snapshot.completeScanIds.some(item => !snapshot.bodyFetchedIds.includes(item))))) invalid();
    const ledger = new Set(snapshot.seenIds.map(entry => refKey({ tenantId: owner.tenantId,
      artifactId: `${namespace}/raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(entry.itemId)}`, revisionId: entry.revisionId })));
    const refs = snapshot.artifactRefs.map(refKey), fresh = snapshot.newRevisionRefs.map(refKey);
    if (!unique(refs) || !unique(fresh) || refs.some(key => !ledger.has(key)) || fresh.some(key => !refs.includes(key))) invalid();
    for (const key of refs) allRefs.add(key);
  }
  if ([...artifact.inputRefs, ...artifact.evidenceRefs].some(ref => !refSchema.safeParse(ref).success || !allRefs.has(refKey(ref)))) invalid();
  const status = data.results.every(result => result.status === "collected") ? "collected"
    : data.results.every(result => result.status === "awaiting-auth") ? "awaiting-auth"
      : data.results.every(result => result.status === "failed" && !result.snapshot.artifactRefs.length) ? "failed" : "partial";
  if (data.status !== status) invalid();
  return artifact as Artifact<CollectionSnapshot>;
}
