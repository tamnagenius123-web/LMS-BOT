import { artifactRef, type ArtifactRef } from "../../../contracts/src/artifacts.js";
import {
  assertLearnerEntry, canTransitionLearnerLifecycle,
  type LearnerDeletionRecord, type LearnerEntry,
} from "../../../contracts/src/learner-memory.js";
import { hashValue, revisionIdOf } from "../../../core/src/collection.js";
import type { ObjectStorePort } from "../object-store.js";
import { RevisionStoredError, VaultStore } from "../vault-store.js";
import type { LearnerMemoryProjection } from "./projection.js";

// LearnerMemoryStore — learner-entry storage (MY02.1). Publication runs
// over the vault's existing R2 commit/head protocol (VaultStore): objects
// are immutable, and only commitHead advancing the head makes a revision
// active learner state — a stored object whose revision never reaches
// the head is an orphan and no read path here returns it.
//
// The mint follows the PR #30 convention (ADDENDA_SUPPLEMENT §5):
// revisionId = revisionIdOf(parentRevisionId, contentHash), the same
// stored-same-content tolerance and conflict re-mint loop publishRevision
// runs. One deviation, forced by the MY01 contract: publishRevision
// derives contentHash as hashValue(data), but a confirmed entry's
// confirmation binds the artifact's OWN revisionId and contentHash
// (assertLearnerEntry), which cannot be expressed as a hash of data that
// contains the confirmation itself. So the producer binds contentHash —
// for a confirmation, the hash of the candidate content it confirms
// (LM-1 §4.1: the confirmation commits that candidate revision) — and
// this store validates the minted artifact against the full MY01
// contract before anything is written. For every non-confirmed lifecycle
// the publishRevision invariant is kept: contentHash must equal
// hashValue(data), checked here before the mint.
//
// Deletion (LM-1 §4.3): the non-content deletion record is published
// first, in the tenant namespace at the contract's logical path
// (memory/deletions/<operation-id>.json). From that moment — pending
// included — retrieval is refused, publication of the entry is refused
// (no resurrection), and the projection copies are removed. Removing the
// stored bodies and reconciling restores is the deletion coordinator's
// work (MY03.2); refusal here never depends on it.
export type LearnerEntryDraft = Omit<LearnerEntry, "revisionId" | "observedAt">;
export interface LearnerPublication { status: "committed" | "already-committed"; ref: ArtifactRef }

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (body: Uint8Array): string => new TextDecoder().decode(body);
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);
// Same key discipline as VaultStore: percent-encoded components, empty
// components rejected, so no tenant or operation id can forge a prefix.
const part = (component: string): string => {
  if (component === "") throw new Error("empty key component");
  return encodeURIComponent(component);
};
const deletionKey = (tenantId: string, operationId: string): string =>
  `memory/${part(tenantId)}/deletions/${part(operationId)}.json`;
const deletionPrefix = (tenantId: string): string => `memory/${part(tenantId)}/deletions/`;

export class LearnerMemoryStore {
  constructor(
    private readonly vault: VaultStore,
    private readonly objects: ObjectStorePort,
    private readonly projection: LearnerMemoryProjection | null = null,
  ) {}

  async publishEntry(draft: LearnerEntryDraft, now: () => string, expectedParent?: string | null): Promise<LearnerPublication> {
    if (draft.kind !== "learner-entry") throw new Error("not a learner-entry artifact");
    if (await this.deletionFor(draft.tenantId, draft.artifactId)) {
      throw new Error("learner entry is deleted: publication refused");
    }
    if (draft.data.lifecycle !== "confirmed" && draft.contentHash !== await hashValue(draft.data)) {
      throw new Error("content hash does not match the entry data");
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.vault.readHeadEntry(draft.tenantId, draft.artifactId);
      if (head) {
        if (head.artifact.kind !== "learner-entry") {
          throw new Error("artifact id already holds a non-learner artifact");
        }
        const headEntry = head.artifact as LearnerEntry;
        // Response-loss replay: the committed result is returned as-is;
        // exactly one revision is reachable for this content. The data
        // comparison matters: a confirmed revision carries the candidate's
        // content hash by construction (see the header), so hash equality
        // alone would mistake a confirmation for a replay of its candidate.
        if ((expectedParent === undefined || headEntry.revisionId === await revisionIdOf(expectedParent, draft.contentHash))
          && headEntry.contentHash === draft.contentHash
          && await hashValue(headEntry.data) === await hashValue(draft.data)) {
          assertLearnerEntry(headEntry);
          this.projection?.applyHead(headEntry, head.sequence, null);
          return { status: "already-committed", ref: artifactRef(headEntry) };
        }
        if (expectedParent !== undefined && expectedParent !== headEntry.revisionId) throw new StaleLearnerRevision();
        const from = headEntry.data.lifecycle, to = draft.data.lifecycle;
        if (from !== to && !canTransitionLearnerLifecycle(from, to)) {
          throw new Error(`illegal learner lifecycle transition: ${from} -> ${to}`);
        }
      }
      const parentRevisionId = head?.artifact.revisionId ?? null;
      // Explicit user decisions may publish only against the exact presented revision.
      if (!head && expectedParent != null) throw new StaleLearnerRevision();
      const artifact: LearnerEntry = {
        ...draft, revisionId: await revisionIdOf(parentRevisionId, draft.contentHash),
        observedAt: now(),
      };
      // Full MY01 validation of the exact artifact that would be stored —
      // cross-tenant refs, scope, and the confirmation binding included —
      // before any write, so a refused entry leaves no object behind.
      assertLearnerEntry(artifact);
      try { await this.vault.putArtifact(artifact); }
      catch (error) {
        if (expectedParent !== undefined || !(error instanceof RevisionStoredError) || error.storedContentHash !== draft.contentHash) {
          throw error;
        }
      }
      const result = await this.vault.commitHead(artifactRef(artifact), parentRevisionId);
      if (result.status === "conflict") continue; // the head moved; mint again on the new head
      const committed = await this.vault.readHeadEntry(draft.tenantId, draft.artifactId);
      if (!committed) throw new Error("committed head vanished on readback");
      const committedEntry = committed.artifact as LearnerEntry;
      assertLearnerEntry(committedEntry);
      this.projection?.applyHead(committedEntry, committed.sequence, parentRevisionId);
      return result;
    }
    throw new Error(`publish conflict: the head kept moving: ${draft.artifactId}`);
  }

  // The current committed entry, or null. A deletion record — pending or
  // complete — refuses retrieval even though the vault head still exists.
  async readCurrentEntry(tenantId: string, entryId: string): Promise<LearnerEntry | null> {
    if (await this.deletionFor(tenantId, entryId)) return null;
    const head = await this.vault.readHead(tenantId, entryId);
    if (!head || head.kind !== "learner-entry") return null;
    const entry = head as LearnerEntry;
    assertLearnerEntry(entry);
    return entry;
  }

  async listCurrentEntries(tenantId: string): Promise<LearnerEntry[]> {
    const deleted = new Set((await this.listDeletions(tenantId)).map(d => d.entryId));
    const entries: LearnerEntry[] = [];
    for (const ref of await this.vault.listHeads(tenantId)) {
      if (deleted.has(ref.artifactId)) continue;
      const head = await this.vault.readHead(tenantId, ref.artifactId);
      if (head?.kind === "learner-entry") {
        assertLearnerEntry(head as LearnerEntry);
        entries.push(head as LearnerEntry);
      }
    }
    return entries.sort((a, b) => a.artifactId.localeCompare(b.artifactId));
  }

  // Publish the non-content deletion record (create-if-absent). Replaying
  // the identical record is a no-op; the same operation id with different
  // content fails, except the one legitimate progression — pending ->
  // complete for the same entry — which updates the record in place.
  async recordDeletion(record: LearnerDeletionRecord): Promise<void> {
    if (!record.operationId || !record.entryId) {
      throw new Error("deletion record needs an operation id and entry id");
    }
    const key = deletionKey(record.tenantId, record.operationId);
    const body = encode(JSON.stringify(record));
    if (!(await this.objects.putIfMatch(key, body, null))) {
      const existing = await this.objects.get(key);
      if (!existing) throw new Error("deletion record write raced and vanished");
      if (!sameBytes(existing.body, body)) {
        const prior = JSON.parse(decode(existing.body)) as LearnerDeletionRecord;
        const completes = prior.status === "pending" && record.status === "complete"
          && prior.tenantId === record.tenantId && prior.entryId === record.entryId
          && prior.includeEpisodes === record.includeEpisodes;
        if (!completes) {
          throw new Error("deletion operation id already recorded with different content");
        }
        await this.objects.put(key, body);
      }
    }
    this.projection?.removeEntry(record.tenantId, record.entryId);
  }

  async listDeletions(tenantId: string): Promise<LearnerDeletionRecord[]> {
    const records: LearnerDeletionRecord[] = [];
    for (const key of await this.objects.list(deletionPrefix(tenantId))) {
      const stored = await this.objects.get(key);
      if (stored) records.push(JSON.parse(decode(stored.body)) as LearnerDeletionRecord);
    }
    return records.sort((a, b) => a.operationId.localeCompare(b.operationId));
  }

  async deletionFor(tenantId: string, entryId: string): Promise<LearnerDeletionRecord | null> {
    return (await this.listDeletions(tenantId)).find(d => d.entryId === entryId) ?? null;
  }
}

export class StaleLearnerRevision extends Error {}
