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
// Same key discipline as VaultStore: percent-encoded components, empty
// components rejected, so no tenant or operation id can forge a prefix.
const part = (component: string): string => {
  if (component === "") throw new Error("empty key component");
  return encodeURIComponent(component);
};
const deletionKey = (tenantId: string, operationId: string): string =>
  `memory/${part(tenantId)}/deletions/${part(operationId)}.json`;
const deletionPrefix = (tenantId: string): string => `memory/${part(tenantId)}/deletions/`;
const writersPrefix = (tenantId: string, entryId: string): string =>
  `memory/${part(tenantId)}/writers/${part(entryId)}/`;

function deletionFields(record: LearnerDeletionRecord): LearnerDeletionRecord {
  const { operationId, tenantId, entryId, recordedAt, status, includeEpisodes } = record;
  if (![operationId, tenantId, entryId, recordedAt].every(v => typeof v === "string" && v.length > 0)
      || !Number.isFinite(Date.parse(recordedAt)) || typeof includeEpisodes !== "boolean"
      || (status !== "pending" && status !== "complete")) throw new Error("invalid deletion record");
  return { operationId, tenantId, entryId, recordedAt, status, includeEpisodes };
}

/** The owner of proposal/index storage acknowledges only after the requested application copies are gone. */
export type SweepLearnerCopies = (record: Readonly<LearnerDeletionRecord>) => Promise<void>;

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
          if (await this.deletionFor(draft.tenantId, draft.artifactId)) throw new Error("learner entry is deleted");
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
      // Register the exact revision before the final deletion check. A second store
      // can fence this immutable key even if this process stops before publication.
      const writer = writersPrefix(draft.tenantId, draft.artifactId) + crypto.randomUUID();
      await this.objects.put(writer, encode(artifact.revisionId));
      try {
        if (await this.deletionFor(draft.tenantId, draft.artifactId)) throw new Error("learner entry is deleted");
        try { await this.vault.putArtifact(artifact); }
        catch (error) {
          if (expectedParent !== undefined || !(error instanceof RevisionStoredError) || error.storedContentHash !== draft.contentHash) {
            throw error;
          }
        }
        const result = await this.vault.commitHead(artifactRef(artifact), parentRevisionId);
        if (result.status === "conflict") continue;
        const committed = await this.vault.readHeadEntry(draft.tenantId, draft.artifactId);
        if (!committed || await this.deletionFor(draft.tenantId, draft.artifactId)) throw new Error("learner head unavailable");
        const committedEntry = committed.artifact as LearnerEntry;
        assertLearnerEntry(committedEntry);
        this.projection?.applyHead(committedEntry, committed.sequence, parentRevisionId);
        return result;
      } finally { await this.objects.delete(writer); }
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
    const fields = deletionFields(record);
    const key = deletionKey(record.tenantId, record.operationId);
    const { operationId, tenantId, entryId, recordedAt, status, includeEpisodes } = fields;
    const body = encode(JSON.stringify(fields));
    if (!(await this.objects.putIfMatch(key, body, null))) {
      const existing = await this.objects.get(key);
      if (!existing) throw new Error("deletion record write raced and vanished");
      const prior = JSON.parse(decode(existing.body)) as LearnerDeletionRecord;
      if (prior.tenantId !== tenantId || prior.operationId !== operationId || prior.entryId !== entryId
          || prior.includeEpisodes !== includeEpisodes) throw new Error("deletion operation id already recorded with different content");
      if (prior.status === "pending" && status === "complete") await this.objects.put(key, body);
      else if (prior.recordedAt !== recordedAt) throw new Error("deletion operation id already recorded with different content");
    }
    this.projection?.removeEntry(record.tenantId, record.entryId);
  }

  /** Private storage boundary. Its caller authorizes the entry's owner before requesting erasure. */
  async eraseEntry(request: LearnerDeletionRecord, sweep: SweepLearnerCopies): Promise<LearnerDeletionRecord> {
    const { tenantId, entryId, operationId } = request;
    const prior = (await this.listDeletions(tenantId)).find(r => r.operationId === operationId);
    if (prior && (prior.entryId !== entryId || prior.includeEpisodes !== request.includeEpisodes))
      throw new Error("deletion operation conflicts with its prior request");
    if (!prior && !(await this.readCurrentEntry(tenantId, entryId))) throw new Error("unknown learner entry");
    const record: LearnerDeletionRecord = prior ?? { tenantId, entryId, operationId, recordedAt: request.recordedAt,
      includeEpisodes: request.includeEpisodes, status: "pending" };
    await this.recordDeletion(record);
    return this.finishErasure(record, sweep);
  }

  /** Run before serving restored application copies. Replay completed records too. */
  async reconcileDeletions(tenantId: string, sweep: SweepLearnerCopies): Promise<void> {
    for (const record of await this.listDeletions(tenantId)) await this.finishErasure(record, sweep);
  }

  private async finishErasure(record: LearnerDeletionRecord, sweep: SweepLearnerCopies): Promise<LearnerDeletionRecord> {
    const { tenantId, entryId } = record;
    const writers = await this.objects.list(writersPrefix(tenantId, entryId));
    const revisions: string[] = [];
    for (const key of writers) {
      const stored = await this.objects.get(key);
      if (stored) revisions.push(decode(stored.body));
    }
    await this.vault.eraseLearnerRevisions(tenantId, entryId, revisions);
    for (const key of writers) await this.objects.delete(key);
    this.projection?.removeEntry(tenantId, entryId);
    await sweep(record);
    const complete: LearnerDeletionRecord = { ...record, status: "complete" };
    await this.recordDeletion(complete);
    return complete;
  }

  async listDeletions(tenantId: string): Promise<LearnerDeletionRecord[]> {
    const records: LearnerDeletionRecord[] = [];
    for (const key of await this.objects.list(deletionPrefix(tenantId))) {
      const stored = await this.objects.get(key);
      if (stored) {
        const record = deletionFields(JSON.parse(decode(stored.body)) as LearnerDeletionRecord);
        if (record.tenantId !== tenantId || deletionKey(tenantId, record.operationId) !== key)
          throw new Error("invalid deletion record ownership");
        records.push(record);
      }
    }
    return records.sort((a, b) => a.operationId.localeCompare(b.operationId));
  }

  async deletionFor(tenantId: string, entryId: string): Promise<LearnerDeletionRecord | null> {
    return (await this.listDeletions(tenantId)).find(d => d.entryId === entryId) ?? null;
  }
}

export class StaleLearnerRevision extends Error {}
