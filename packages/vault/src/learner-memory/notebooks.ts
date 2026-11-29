import {
  artifactRef, refKey, type Artifact, type ArtifactRef, type EvidenceRef,
} from "../../../contracts/src/artifacts.js";
import {
  assertNotebookSourceSet, type NotebookSourceSet,
} from "../../../contracts/src/learner-memory.js";
import { hashValue, revisionIdOf } from "../../../core/src/collection.js";
import type { ObjectStorePort } from "../object-store.js";
import type { VaultStore } from "../vault-store.js";
import type { ArtifactProjection } from "../sqlite-projection.js";

// NotebookSourceSetRepository — notebook source sets (MY07.1; LM-1
// §§2, 5). A notebook is an explicit, user-chosen source set: source-set
// revisions are immutable records in the tenant namespace and only the
// compare-and-swap head makes a revision the notebook's current set —
// the same publication discipline as MY02.1/MY02.2, with revisionId =
// revisionIdOf(parentRevisionId, contentHash) per the PR #30 convention
// (ADDENDA_SUPPLEMENT §5), contentHash over the set content (every field
// but the minted revisionId). Re-publishing the head's exact content is
// a replay and returns the committed revision.
//
// Retrieval is source-scoped and exact. It consumes the existing merged
// source index (ArtifactProjection over committed vault heads — not a
// roadmap unit; MY07.1's registered condition) to learn what is indexed
// and current, and reads each member back from the vault at the set's
// pinned revision, never at the artifact's current head. A member that
// is not indexed, or whose pinned revision is not committed on its head
// chain (missing, removed, or an orphan that never reached a head), is
// reported unavailable with its reason and a null artifact: it is never
// replaced by remembered prose, a newer revision, or another source
// (LM-1 §5; roadmap acceptance for MY07.1). When the index shows a
// newer head than the pin, the member is stale — visible on the result,
// never silently upgraded. Claims cite through readBackEvidence, which
// returns the member artifact read back at the exact pinned revision
// together with the citation's anchor, and refuses anything that is not
// a set member at that exact revision.
export type NotebookSourceSetDraft = Omit<NotebookSourceSet, "revisionId">;
export interface NotebookSourceSetPublication {
  status: "committed" | "already-committed"; sourceSet: NotebookSourceSet;
}
export interface RetrievedNotebookSource {
  ref: ArtifactRef;
  status: "available" | "unavailable";
  artifact: Artifact<unknown> | null;
  // The revision the source index currently names for this artifact, or
  // null when there is no index row (or no index was supplied).
  indexedRevisionId: string | null;
  // True when the index names a different (newer) head than the pin.
  stale: boolean;
  reason: string | null;
}
export interface NotebookRetrieval {
  notebookId: string; tenantId: string; sourceSetRevisionId: string;
  members: readonly RetrievedNotebookSource[];
  complete: boolean;
}
export interface NotebookEvidenceReadback {
  ref: ArtifactRef; artifact: Artifact<unknown>; anchor: EvidenceRef["anchor"];
}

interface StoredSourceSet { sourceSet: NotebookSourceSet; parentRevisionId: string | null }

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (body: Uint8Array): string => new TextDecoder().decode(body);
// Same key discipline as LearnerMemoryStore/LearnerGraphRepository:
// percent-encoded components, empty components rejected, so no tenant
// or notebook id can forge a prefix.
const part = (component: string): string => {
  if (component === "") throw new Error("empty key component");
  return encodeURIComponent(component);
};
const notebookPrefix = (tenantId: string, notebookId: string): string =>
  `memory/${part(tenantId)}/notebooks/${part(notebookId)}/`;
const revisionKey = (tenantId: string, notebookId: string, revisionId: string): string =>
  `${notebookPrefix(tenantId, notebookId)}revisions/${part(revisionId)}.json`;
const headKey = (tenantId: string, notebookId: string): string =>
  `${notebookPrefix(tenantId, notebookId)}head.json`;

const contentOf = (set: NotebookSourceSet): NotebookSourceSetDraft => {
  const { revisionId: _minted, ...content } = set;
  return content;
};

// The anchor rules of contracts/artifacts.ts assertEvidencePack, applied
// to a single citation: an anchor the pack validator would reject can
// never ride a notebook citation either.
const assertAnchor = (ref: EvidenceRef): void => {
  const a = ref.anchor;
  if ((a.kind === "time" && (!Number.isFinite(a.startSeconds) || !Number.isFinite(a.endSeconds)
      || a.startSeconds < 0 || a.endSeconds <= a.startSeconds))
    || (a.kind === "page" && (!Number.isSafeInteger(a.page) || a.page < 1))
    || (a.kind === "span" && (!Number.isSafeInteger(a.start) || !Number.isSafeInteger(a.end)
      || a.start < 0 || a.end <= a.start)))
    throw new Error("invalid evidence anchor");
};

export class NotebookSourceSetRepository {
  constructor(
    private readonly objects: ObjectStorePort,
    private readonly vault: VaultStore,
    private readonly index: ArtifactProjection | null = null,
  ) {}

  async publishSourceSet(
    draft: NotebookSourceSetDraft,
  ): Promise<NotebookSourceSetPublication> {
    if (!draft.notebookId) throw new Error("notebook source set needs a notebook id");
    const contentHash = await hashValue(draft);
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.readHeadRaw(draft.tenantId, draft.notebookId);
      let parentRevisionId: string | null = null;
      if (head) {
        if (await hashValue(contentOf(head.stored.sourceSet)) === contentHash) {
          // Response-loss replay: the committed revision is returned
          // as-is; exactly one revision is reachable for this content.
          assertNotebookSourceSet(head.stored.sourceSet);
          return { status: "already-committed", sourceSet: head.stored.sourceSet };
        }
        parentRevisionId = head.stored.sourceSet.revisionId;
      }
      const sourceSet: NotebookSourceSet = {
        ...draft, revisionId: await revisionIdOf(parentRevisionId, contentHash),
      };
      // Full MY01 validation of the exact set that would be stored —
      // cross-tenant members and duplicates included — before any
      // write, so a refused set leaves no object behind.
      assertNotebookSourceSet(sourceSet);
      const stored: StoredSourceSet = { sourceSet, parentRevisionId };
      const body = encode(JSON.stringify(stored));
      const key = revisionKey(draft.tenantId, draft.notebookId, sourceSet.revisionId);
      if (!(await this.objects.putIfMatch(key, body, null))) {
        const existing = await this.objects.get(key);
        if (!existing || decode(existing.body) !== decode(body)) {
          throw new Error("source-set revision id already stored with different content");
        }
      }
      const headBody = encode(JSON.stringify({
        notebookId: draft.notebookId, revisionId: sourceSet.revisionId,
      }));
      const swapped = await this.objects.putIfMatch(
        headKey(draft.tenantId, draft.notebookId), headBody, head?.etag ?? null);
      if (!swapped) continue; // the head moved; mint again on the new head
      return { status: "committed", sourceSet };
    }
    throw new Error(`publish conflict: the source-set head kept moving: ${draft.notebookId}`);
  }

  // The notebook's current committed source set, or null.
  async readCurrentSourceSet(
    tenantId: string, notebookId: string,
  ): Promise<NotebookSourceSet | null> {
    const head = await this.readHeadRaw(tenantId, notebookId);
    if (!head) return null;
    assertNotebookSourceSet(head.stored.sourceSet);
    return head.stored.sourceSet;
  }

  // One exact historical revision, or null. Only revisions on the
  // current head's parent chain are readable — the vault's own history
  // rule (VaultStore.readRevision) applied to source sets.
  async readSourceSetRevision(
    tenantId: string, notebookId: string, revisionId: string,
  ): Promise<NotebookSourceSet | null> {
    const head = await this.readHeadRaw(tenantId, notebookId);
    if (!head) return null;
    let cursor: StoredSourceSet | null = head.stored;
    while (cursor) {
      if (cursor.sourceSet.revisionId === revisionId) {
        assertNotebookSourceSet(cursor.sourceSet);
        return cursor.sourceSet;
      }
      cursor = cursor.parentRevisionId === null
        ? null
        : await this.readRevisionRaw(tenantId, notebookId, cursor.parentRevisionId);
    }
    return null;
  }

  // The revision chain of one notebook, oldest first.
  async listSourceSetRevisions(
    tenantId: string, notebookId: string,
  ): Promise<NotebookSourceSet[]> {
    const head = await this.readHeadRaw(tenantId, notebookId);
    if (!head) return [];
    const chain: NotebookSourceSet[] = [];
    let cursor: StoredSourceSet | null = head.stored;
    while (cursor) {
      assertNotebookSourceSet(cursor.sourceSet);
      chain.push(cursor.sourceSet);
      cursor = cursor.parentRevisionId === null
        ? null
        : await this.readRevisionRaw(tenantId, notebookId, cursor.parentRevisionId);
    }
    return chain.reverse();
  }

  // Source-scoped retrieval of one source set: every member resolved at
  // its pinned revision, or reported unavailable with the reason. The
  // set is validated first, so a hand-built set with a foreign member
  // fails before any source is read.
  async retrieve(set: NotebookSourceSet): Promise<NotebookRetrieval> {
    assertNotebookSourceSet(set);
    const members: RetrievedNotebookSource[] = [];
    for (const source of set.sources) {
      members.push(await this.retrieveMember(source));
    }
    return {
      notebookId: set.notebookId, tenantId: set.tenantId,
      sourceSetRevisionId: set.revisionId, members,
      complete: members.every(m => m.status === "available"),
    };
  }

  // Read back the artifact and anchor behind one citation. The citation
  // must name a set member at the set's exact pinned revision; anything
  // else — another artifact, another revision, another tenant, a bad
  // anchor, or a member that no longer resolves — is refused, so a
  // claim can only ever cite what the notebook actually pins.
  async readBackEvidence(
    set: NotebookSourceSet, cited: EvidenceRef,
  ): Promise<NotebookEvidenceReadback> {
    assertNotebookSourceSet(set);
    if (cited.tenantId !== set.tenantId) {
      throw new Error("notebook evidence tenant mismatch");
    }
    assertAnchor(cited);
    const member = set.sources.find(s => refKey(s) === refKey(cited));
    if (!member) throw new Error("cited source is not a member of the notebook source set");
    const retrieved = await this.retrieveMember(member);
    if (retrieved.status !== "available" || !retrieved.artifact) {
      throw new Error(`cited source is unavailable: ${retrieved.reason}`);
    }
    return { ref: artifactRef(member), artifact: retrieved.artifact, anchor: cited.anchor };
  }

  private async retrieveMember(source: ArtifactRef): Promise<RetrievedNotebookSource> {
    const row = this.index?.readBack(source.tenantId, source.artifactId) ?? null;
    const indexedRevisionId = row?.revisionId ?? null;
    const stale = indexedRevisionId !== null && indexedRevisionId !== source.revisionId;
    if (this.index && !row) {
      return {
        ref: artifactRef(source), status: "unavailable", artifact: null,
        indexedRevisionId, stale,
        reason: "source is not in the source index (no committed head)",
      };
    }
    const artifact = await this.vault.readRevision(source);
    if (!artifact) {
      return {
        ref: artifactRef(source), status: "unavailable", artifact: null,
        indexedRevisionId, stale,
        reason: "pinned revision is not committed on the source head chain",
      };
    }
    return {
      ref: artifactRef(source), status: "available", artifact,
      indexedRevisionId, stale, reason: null,
    };
  }

  private async readRevisionRaw(
    tenantId: string, notebookId: string, revisionId: string,
  ): Promise<StoredSourceSet | null> {
    const stored = await this.objects.get(revisionKey(tenantId, notebookId, revisionId));
    if (!stored) return null;
    return JSON.parse(decode(stored.body)) as StoredSourceSet;
  }

  private async readHeadRaw(
    tenantId: string, notebookId: string,
  ): Promise<{ stored: StoredSourceSet; etag: string } | null> {
    const headObject = await this.objects.get(headKey(tenantId, notebookId));
    if (!headObject) return null;
    const head = JSON.parse(decode(headObject.body)) as { revisionId: string };
    const stored = await this.readRevisionRaw(tenantId, notebookId, head.revisionId);
    if (!stored) throw new Error("source-set head points at a missing revision");
    return { stored, etag: headObject.etag };
  }
}
