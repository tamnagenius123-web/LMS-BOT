import { z } from "zod";
import { refKey, type Artifact } from "../../contracts/src/artifacts.js";
import { isCollectionFault, type CollectionSnapshot, type CourseTarget } from "../../contracts/src/collection.js";
import { hashValue } from "../../core/src/collection.js";
import { collectionNamespace } from "./collection-store.js";
import type { ObjectStorePort, StoredObject } from "./object-store.js";
import type { VaultStore } from "./vault-store.js";

type Owner = { tenantId: string; userId: string };
export interface CurrentCollection {
  sequence: number; generation: number; snapshot: Artifact<CollectionSnapshot>; version: string;
}

const text = z.string().min(1).max(4096).refine(value => value.trim().length > 0);
const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const ownerSchema = z.strictObject({ tenantId: text, userId: text });
const targetSchema = z.strictObject({ tenantId: text, courseKey: text, sourceId: text, service: z.enum(["canvas", "learningx"]) });
const targetsSchema = z.array(targetSchema).max(64);
const refSchema = z.strictObject({ tenantId: text, artifactId: text, revisionId: text });
const refsSchema = z.array(refSchema).max(4096);
const idsSchema = z.array(text).max(4096);
const snapshotSchema = z.strictObject({
  roundId: text, previousRoundId: text.optional(), targetCourses: targetsSchema,
  status: z.enum(["collected", "partial", "awaiting-auth", "failed"]),
  results: z.array(z.strictObject({ target: targetSchema, status: z.enum(["collected", "awaiting-auth", "failed"]),
    fault: z.custom<NonNullable<CollectionSnapshot["results"][number]["fault"]>>(isCollectionFault).optional(),
    snapshot: z.strictObject({ cursor: text.nullable(),
      seenIds: z.array(z.strictObject({ itemId: text, revisionId: text })).max(4096),
      dailyBudget: z.strictObject({ day: text, requestLimit: z.number().int().nonnegative(), requestsUsed: z.number().int().nonnegative() }).nullable(),
      discoveredIds: idsSchema, bodyFetchedIds: idsSchema, paginationComplete: z.boolean(),
      artifactRefs: refsSchema, newRevisionRefs: refsSchema, completeScanIds: idsSchema.nullable(), seenIdsUnknown: z.literal(true).optional(),
      carriedOver: z.literal(true).optional(),   // U94: carried over unread by a retry
    }),
  })).max(64),
});
const runsSchema = z.strictObject({ owner: ownerSchema, sequence: positive, active: z.null(),
  last: z.strictObject({ roundId: text, sequence: positive, generation: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), targets: targetsSchema }),
});
const publicationSchema = z.strictObject({ owner: ownerSchema, roundId: text, latest: text, pending: z.null() });
const targetKey = (target: CourseTarget) => JSON.stringify([target.tenantId, target.courseKey, target.sourceId, target.service]);
const sameOwner = (a: Owner, b: Owner) => a.tenantId === b.tenantId && a.userId === b.userId;
const sameObjects = (a: StoredObject, b: StoredObject | null) => b !== null && a.etag === b.etag
  && a.body.length === b.body.length && a.body.every((byte, i) => byte === b.body[i]);
const parseRow = (object: StoredObject | null): unknown => {
  if (!object || !object.etag || object.body.length > 64 * 1024) return null;
  return JSON.parse(new TextDecoder().decode(object.body));
};

/** Structural proof of the owner's latest settled collection, not school/session authorization.
 * Callers must separately check current authority, enrollment and original read grants, and fence
 * their own publication. This read-only check never recovers pending writes. It reads at most eight
 * objects (no listing/history traversal), so even cyclic historical manifests cannot extend work.
 * The final head/ledger/owner checks detect observed races; they are not a multi-object transaction. */
export async function readCurrentCollection(objects: ObjectStorePort, vault: VaultStore, owner: Owner): Promise<CurrentCollection | null> {
  try {
    if (!ownerSchema.safeParse(owner).success) return null;
    const namespace = await collectionNamespace(owner);
    const key = `student-collection-runs/${encodeURIComponent(owner.tenantId)}/${namespace}`;
    const row = await objects.get(key), parsed = runsSchema.safeParse(parseRow(row));
    if (!row || !parsed.success || !sameOwner(parsed.data.owner, owner)) return null;
    const { sequence, last } = parsed.data;
    if (sequence !== last.sequence || last.targets.some(target => target.tenantId !== owner.tenantId)
      || new Set(last.targets.map(target => target.courseKey)).size !== last.targets.length
      || new Set(last.targets.map(target => target.sourceId)).size !== last.targets.length) return null;
    const ledgerKey = `collection-state/${encodeURIComponent(owner.tenantId)}/${namespace}/snapshot/${encodeURIComponent(last.roundId)}`;
    const ledger = await objects.get(ledgerKey), publication = publicationSchema.safeParse(parseRow(ledger));
    if (!ledger || !publication.success || !sameOwner(publication.data.owner, owner) || publication.data.roundId !== last.roundId) return null;
    const artifactId = `${namespace}/collection/${encodeURIComponent(last.roundId)}`;
    const artifact = await vault.readHead(owner.tenantId, artifactId);
    if (!artifact || artifact.schemaVersion !== "1" || artifact.kind !== "CollectionSnapshot"
      || artifact.tenantId !== owner.tenantId || artifact.artifactId !== artifactId
      || artifact.revisionId !== publication.data.latest || artifact.revisionId !== artifact.contentHash
      || artifact.provenance?.state !== "derived" || artifact.provenance.method !== "fixed-target reconciliation"
      || artifact.producer?.pluginId !== "lms-watch" || artifact.producer.runId !== last.roundId
      || !Number.isFinite(Date.parse(artifact.observedAt)) || JSON.stringify(artifact.data).length > 4 * 1024 * 1024) return null;
    const data = snapshotSchema.safeParse(artifact.data);
    if (!data.success || data.data.roundId !== last.roundId || artifact.contentHash !== await hashValue(artifact.data)
      || JSON.stringify(data.data.targetCourses.map(targetKey)) !== JSON.stringify(last.targets.map(targetKey))
      || JSON.stringify(data.data.results.map(result => targetKey(result.target))) !== JSON.stringify(last.targets.map(targetKey))) return null;
    const status = data.data.results.every(result => result.status === "collected") ? "collected"
      : data.data.results.every(result => result.status === "awaiting-auth") ? "awaiting-auth"
      : data.data.results.every(result => result.status === "failed" && !result.snapshot.artifactRefs.length) ? "failed" : "partial";
    if (data.data.status !== status || artifact.state !== (status === "collected" ? "complete" : status === "failed" ? "failed" : "partial")) return null;
    const inputs = refsSchema.safeParse(artifact.inputRefs);
    const evidence = z.array(refSchema.extend({ anchor: z.strictObject({ kind: z.literal("body") }) })).max(4096).safeParse(artifact.evidenceRefs);
    if (!inputs.success || !evidence.success) return null;
    const expected = new Set<string>();
    for (const result of data.data.results) {
      const listed = new Set(result.snapshot.artifactRefs.map(refKey));
      const seen = new Set(result.snapshot.seenIds.map(entry => refKey({ tenantId: owner.tenantId,
        artifactId: `${namespace}/raw/${encodeURIComponent(result.target.sourceId)}/${encodeURIComponent(entry.itemId)}`, revisionId: entry.revisionId })));
      if (result.snapshot.artifactRefs.some(ref => !seen.has(refKey(ref)))
        || result.snapshot.newRevisionRefs.some(ref => !listed.has(refKey(ref)))) return null;
      for (const ref of result.snapshot.artifactRefs) expected.add(refKey(ref));
    }
    for (const refs of [inputs.data, evidence.data]) {
      const keys = new Set(refs.map(refKey));
      if (keys.size !== refs.length || keys.size !== expected.size || [...keys].some(ref => !expected.has(ref))) return null;
    }
    if (await vault.headRevision(owner.tenantId, artifactId) !== artifact.revisionId
      || !sameObjects(ledger, await objects.get(ledgerKey)) || !sameObjects(row, await objects.get(key))) return null;
    return { sequence, generation: last.generation, snapshot: artifact as Artifact<CollectionSnapshot>, version: row.etag };
  } catch {
    // Malformed or unavailable private storage is never reflected into a consumer response/audit.
    return null;
  }
}
