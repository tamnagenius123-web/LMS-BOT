import {
  assertLearnerRelation, MAX_ACTIVE_WIKI_RELATIONS,
  type LearnerRelation,
} from "../../../contracts/src/learner-memory.js";
import { hashValue, revisionIdOf } from "../../../core/src/collection.js";
import type { ObjectStorePort } from "../object-store.js";
import type { LearnerMemoryStore } from "./store.js";
import type { LearnerGraphProjection } from "./graph-projection.js";

// LearnerGraphRepository — the learner graph over the graph/evidence
// store (MY02.2; LM-1 §3.1). Relations are tenant-private records
// between learner entries: relationId, revisionId, from/to entry IDs,
// kind, evidenceRefs, provenance, validity window. Source concept
// relations stay in the source/evidence graph; nothing here can express
// one, because both endpoints must resolve to current learner entries
// of the same tenant — and a curriculum relation never implies learner
// understanding (LM-1 §§1, 3.1): an edge carries no strength or mastery
// value, and the active-personalization view below admits an edge only
// while BOTH endpoint entries are confirmed (or active_derived), so a
// proposed hypothesis stays out of personalization until the user
// confirms it, exactly as it does for entries themselves.
//
// Publication mirrors MY02.1's discipline over the object store:
// relation revisions are immutable objects in the tenant namespace, and
// only the compare-and-swap head object makes a revision current — a
// stored revision the head never reaches is an orphan no read path
// returns. revisionId = revisionIdOf(parentRevisionId, contentHash) per
// the PR #30 convention (ADDENDA_SUPPLEMENT §5), where contentHash is
// the hash of the relation content (the draft: every field but the
// minted revisionId). Re-publishing the head's exact content is a
// replay and returns the committed revision.
//
// Deletion (LM-1 §4.3): an entry under a deletion record — pending
// included — refuses new edges and refuses every current-state read of
// edges touching it, without waiting for body removal (MY03.2).
export type LearnerRelationDraft = Omit<LearnerRelation, "revisionId">;
export interface LearnerRelationPublication {
  status: "committed" | "already-committed"; relation: LearnerRelation;
}
export interface LearnerRelationHead {
  relation: LearnerRelation; parentRevisionId: string | null; depth: number;
}

interface StoredRelation { relation: LearnerRelation; parentRevisionId: string | null }

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (body: Uint8Array): string => new TextDecoder().decode(body);
// Same key discipline as LearnerMemoryStore: percent-encoded components,
// empty components rejected, so no tenant or relation id can forge a prefix.
const part = (component: string): string => {
  if (component === "") throw new Error("empty key component");
  return encodeURIComponent(component);
};
const relationsPrefix = (tenantId: string): string => `memory/${part(tenantId)}/relations/`;
const relationPrefix = (tenantId: string, relationId: string): string =>
  `${relationsPrefix(tenantId)}${part(relationId)}/`;
const revisionKey = (tenantId: string, relationId: string, revisionId: string): string =>
  `${relationPrefix(tenantId, relationId)}revisions/${part(revisionId)}.json`;
const headKey = (tenantId: string, relationId: string): string =>
  `${relationPrefix(tenantId, relationId)}head.json`;

const contentOf = (relation: LearnerRelation): LearnerRelationDraft => {
  const { revisionId: _minted, ...content } = relation;
  return content;
};

export class LearnerGraphRepository {
  private readonly maxRelations: number;

  constructor(
    private readonly objects: ObjectStorePort,
    private readonly entries: LearnerMemoryStore,
    private readonly projection: LearnerGraphProjection | null = null,
    options: { maxRelations?: number } = {},
  ) {
    this.maxRelations = options.maxRelations ?? MAX_ACTIVE_WIKI_RELATIONS;
  }

  async publishRelation(draft: LearnerRelationDraft): Promise<LearnerRelationPublication> {
    if (!draft.relationId) throw new Error("relation needs a relation id");
    // Endpoint validation is also the deletion and tenant gate: the
    // entry store returns a current entry only for this tenant and only
    // while no deletion record covers it.
    const from = await this.entries.readCurrentEntry(draft.tenantId, draft.fromEntryId);
    const to = await this.entries.readCurrentEntry(draft.tenantId, draft.toEntryId);
    if (!from || !to) throw new Error("relation endpoint is not a current learner entry");
    const contentHash = await hashValue(draft);
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.readHeadRaw(draft.tenantId, draft.relationId);
      let parentRevisionId: string | null = null;
      let depth = 0;
      if (head) {
        if (await hashValue(contentOf(head.stored.relation)) === contentHash) {
          // Response-loss replay: the committed revision is returned
          // as-is; exactly one revision is reachable for this content.
          assertLearnerRelation(head.stored.relation);
          this.projection?.applyHead(head.stored.relation, head.stored.parentRevisionId, head.depth);
          return { status: "already-committed", relation: head.stored.relation };
        }
        parentRevisionId = head.stored.relation.revisionId;
        depth = head.depth + 1;
      } else if ((await this.countRelations(draft.tenantId)) >= this.maxRelations) {
        throw new Error(
          `learner graph relation cap reached (${this.maxRelations} active relations)`);
      }
      const relation: LearnerRelation = {
        ...draft, revisionId: await revisionIdOf(parentRevisionId, contentHash),
      };
      // Full MY01 validation of the exact relation that would be stored
      // — self-edge, cross-tenant evidence, validity window — before
      // any write, so a refused relation leaves no object behind.
      assertLearnerRelation(relation);
      const stored: StoredRelation = { relation, parentRevisionId };
      const body = encode(JSON.stringify(stored));
      const key = revisionKey(draft.tenantId, draft.relationId, relation.revisionId);
      const created = await this.objects.putIfMatch(key, body, null);
      if (!created) {
        const existing = await this.objects.get(key);
        if (!existing || decode(existing.body) !== decode(body)) {
          throw new Error("relation revision id already stored with different content");
        }
      }
      const headBody = encode(JSON.stringify({
        relationId: draft.relationId, revisionId: relation.revisionId,
      }));
      const swapped = await this.objects.putIfMatch(
        headKey(draft.tenantId, draft.relationId), headBody, head?.etag ?? null);
      if (!swapped) continue; // the head moved; mint again on the new head
      this.projection?.applyHead(relation, parentRevisionId, depth);
      return { status: "committed", relation };
    }
    throw new Error(`publish conflict: the relation head kept moving: ${draft.relationId}`);
  }

  // The current committed relation, or null. A deletion record on
  // either endpoint refuses the read even though the head still exists.
  async readRelation(tenantId: string, relationId: string): Promise<LearnerRelation | null> {
    const head = await this.readRelationHead(tenantId, relationId);
    if (!head) return null;
    if (await this.touchesDeletion(tenantId, head.relation)) return null;
    return head.relation;
  }

  async readRelationHead(
    tenantId: string, relationId: string,
  ): Promise<LearnerRelationHead | null> {
    const head = await this.readHeadRaw(tenantId, relationId);
    if (!head) return null;
    assertLearnerRelation(head.stored.relation);
    return {
      relation: head.stored.relation,
      parentRevisionId: head.stored.parentRevisionId, depth: head.depth,
    };
  }

  // One exact historical revision, or null. Deleted endpoints refuse
  // history reads too: deletion is not only about the current head.
  async readRelationRevision(
    tenantId: string, relationId: string, revisionId: string,
  ): Promise<LearnerRelation | null> {
    const stored = await this.readRevisionRaw(tenantId, relationId, revisionId);
    if (!stored) return null;
    if (await this.touchesDeletion(tenantId, stored.relation)) return null;
    assertLearnerRelation(stored.relation);
    return stored.relation;
  }

  // The revision chain of one relation, oldest first — the history of
  // a hypothesis edge as it was revised. Empty when the relation is
  // unknown or an endpoint is deleted.
  async listRelationRevisions(
    tenantId: string, relationId: string,
  ): Promise<LearnerRelation[]> {
    const head = await this.readHeadRaw(tenantId, relationId);
    if (!head) return [];
    if (await this.touchesDeletion(tenantId, head.stored.relation)) return [];
    const chain: LearnerRelation[] = [];
    let cursor: StoredRelation | null = head.stored;
    while (cursor) {
      assertLearnerRelation(cursor.relation);
      chain.push(cursor.relation);
      cursor = cursor.parentRevisionId === null
        ? null
        : await this.readRevisionRaw(tenantId, relationId, cursor.parentRevisionId);
    }
    return chain.reverse();
  }

  async listRelations(tenantId: string): Promise<LearnerRelation[]> {
    const prefix = relationsPrefix(tenantId);
    const relationIds = new Set<string>();
    for (const key of await this.objects.list(prefix)) {
      if (!key.endsWith("/head.json")) continue;
      const id = decodeURIComponent(key.slice(prefix.length, -"/head.json".length).split("/")[0]!);
      relationIds.add(id);
    }
    const relations: LearnerRelation[] = [];
    for (const relationId of relationIds) {
      const relation = await this.readRelation(tenantId, relationId);
      if (relation) relations.push(relation);
    }
    return relations.sort((a, b) => a.relationId.localeCompare(b.relationId));
  }

  async listEdgesFrom(tenantId: string, entryId: string): Promise<LearnerRelation[]> {
    return (await this.listRelations(tenantId)).filter(r => r.fromEntryId === entryId);
  }

  async listEdgesTo(tenantId: string, entryId: string): Promise<LearnerRelation[]> {
    return (await this.listRelations(tenantId)).filter(r => r.toEntryId === entryId);
  }

  // The active-personalization view: current edges whose endpoints are
  // both confirmed (or active_derived) and whose validity window covers
  // `at`. Proposed or contested hypotheses never appear here, so they
  // cannot steer personalization before the user confirms them.
  async listActiveEdges(tenantId: string, at: string): Promise<LearnerRelation[]> {
    const active: LearnerRelation[] = [];
    for (const relation of await this.listRelations(tenantId)) {
      if (relation.validFrom !== null && relation.validFrom > at) continue;
      if (relation.validUntil !== null && relation.validUntil < at) continue;
      const from = await this.entries.readCurrentEntry(tenantId, relation.fromEntryId);
      const to = await this.entries.readCurrentEntry(tenantId, relation.toEntryId);
      const usable = (lifecycle: string | undefined): boolean =>
        lifecycle === "confirmed" || lifecycle === "active_derived";
      if (usable(from?.data.lifecycle) && usable(to?.data.lifecycle)) active.push(relation);
    }
    return active;
  }

  // Source/assessment links into the learner graph: the current edges
  // whose evidence cites the given artifact (any revision).
  async listEvidenceLinks(tenantId: string, artifactId: string): Promise<LearnerRelation[]> {
    return (await this.listRelations(tenantId))
      .filter(r => r.evidenceRefs.some(ref => ref.artifactId === artifactId));
  }

  private async touchesDeletion(tenantId: string, relation: LearnerRelation): Promise<boolean> {
    return (await this.entries.deletionFor(tenantId, relation.fromEntryId)) !== null
      || (await this.entries.deletionFor(tenantId, relation.toEntryId)) !== null;
  }

  private async countRelations(tenantId: string): Promise<number> {
    const prefix = relationsPrefix(tenantId);
    return (await this.objects.list(prefix)).filter(k => k.endsWith("/head.json")).length;
  }

  private async readRevisionRaw(
    tenantId: string, relationId: string, revisionId: string,
  ): Promise<StoredRelation | null> {
    const stored = await this.objects.get(revisionKey(tenantId, relationId, revisionId));
    if (!stored) return null;
    return JSON.parse(decode(stored.body)) as StoredRelation;
  }

  private async readHeadRaw(
    tenantId: string, relationId: string,
  ): Promise<{ stored: StoredRelation; etag: string; depth: number } | null> {
    const headObject = await this.objects.get(headKey(tenantId, relationId));
    if (!headObject) return null;
    const head = JSON.parse(decode(headObject.body)) as { revisionId: string };
    let stored = await this.readRevisionRaw(tenantId, relationId, head.revisionId);
    if (!stored) throw new Error("relation head points at a missing revision");
    let depth = 0;
    let cursor: StoredRelation | null = stored;
    while (cursor.parentRevisionId !== null) {
      depth++;
      cursor = await this.readRevisionRaw(tenantId, relationId, cursor.parentRevisionId);
      if (!cursor) throw new Error("relation revision chain is broken");
    }
    return { stored, etag: headObject.etag, depth };
  }
}
