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
import type { AuthContext } from "../../../contracts/src/gateway.js";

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
export type NotebookOwner = Pick<AuthContext, "tenantId" | "userId">;
export interface NotebookSourceAccess {
  canRead(owner: NotebookOwner, ref: ArtifactRef): Promise<boolean>;
}
export class NotebookSourceUnavailable extends Error {}
export class NotebookSelectionConflict extends Error {}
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
  private readonly owner: Readonly<NotebookOwner>;
  private readonly namespace: Promise<string>;
  constructor(
    private readonly objects: ObjectStorePort,
    private readonly vault: VaultStore,
    private readonly index: ArtifactProjection | null,
    owner: NotebookOwner,
    private readonly access: NotebookSourceAccess,
  ) {
    if (!owner.tenantId || !owner.userId) throw new Error("notebook owner required");
    this.owner = Object.freeze({ tenantId: owner.tenantId, userId: owner.userId });
    this.namespace = hashValue(["notebook-owner-v1", owner.tenantId, owner.userId]);
  }

  private async prefix(notebookId: string): Promise<string> {
    return `memory/${part(this.owner.tenantId)}/notebook-owners/${await this.namespace}/notebooks/${part(notebookId)}/`;
  }

  private async permitted(set: NotebookSourceSetDraft): Promise<boolean> {
    if (set.tenantId !== this.owner.tenantId) return false;
    // Each check can hydrate and hash a complete original. Bound concurrent reads even for older, large notebooks.
    const batchSize = 4;
    for (let start = 0; start < set.sources.length; start += batchSize) {
      const batch = set.sources.slice(start, start + batchSize);
      if (!(await Promise.all(batch.map(ref => this.access.canRead(this.owner, ref)))).every(Boolean)) return false;
    }
    return true;
  }

  private async requirePermitted(set: NotebookSourceSetDraft): Promise<void> {
    if (!await this.permitted(set)) throw new NotebookSourceUnavailable("notebook source unavailable");
  }

  async publishSourceSet(
    input: NotebookSourceSetDraft,
    edit?: { expectedRevisionId: string | null; authorize(): Promise<void> },
  ): Promise<NotebookSourceSetPublication> {
    const draft = { notebookId: input.notebookId, tenantId: input.tenantId, sources: input.sources.map(artifactRef) };
    if (!draft.notebookId) throw new Error("notebook source set needs a notebook id");
    assertNotebookSourceSet({ ...draft, revisionId: "pending" });
    await this.requirePermitted(draft);
    const prefix = await this.prefix(draft.notebookId);
    const contentHash = await hashValue([await this.namespace, draft]);
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.readHeadRaw(draft.tenantId, draft.notebookId);
      let parentRevisionId: string | null = null;
      if (head) {
        if (await hashValue([await this.namespace, contentOf(head.stored.sourceSet)]) === contentHash) {
          // Response-loss replay: the committed revision is returned
          // as-is; exactly one revision is reachable for this content.
          assertNotebookSourceSet(head.stored.sourceSet);
          await this.requirePermitted(draft);
          return { status: "already-committed", sourceSet: head.stored.sourceSet };
        }
        parentRevisionId = head.stored.sourceSet.revisionId;
      }
      if (edit && edit.expectedRevisionId !== parentRevisionId) throw new NotebookSelectionConflict("notebook head changed");
      const sourceSet: NotebookSourceSet = {
        ...draft, revisionId: await revisionIdOf(parentRevisionId, contentHash),
      };
      // Full MY01 validation of the exact set that would be stored —
      // cross-tenant members and duplicates included — before any
      // write, so a refused set leaves no object behind.
      assertNotebookSourceSet(sourceSet);
      const stored: StoredSourceSet = { sourceSet, parentRevisionId };
      const body = encode(JSON.stringify(stored));
      const key = prefix + `revisions/${part(sourceSet.revisionId)}.json`;
      if (!(await this.objects.putIfMatch(key, body, null))) {
        const existing = await this.objects.get(key);
        if (!existing || decode(existing.body) !== decode(body)) {
          throw new Error("source-set revision id already stored with different content");
        }
      }
      const headBody = encode(JSON.stringify({
        notebookId: draft.notebookId, revisionId: sourceSet.revisionId,
      }));
      await this.requirePermitted(draft);
      await edit?.authorize();
      const swapped = await this.objects.putIfMatch(prefix + "head.json", headBody, head?.etag ?? null);
      if (!swapped) continue; // the head moved; mint again on the new head
      await this.requirePermitted(draft);
      return { status: "committed", sourceSet };
    }
    throw new Error(`publish conflict: the source-set head kept moving: ${draft.notebookId}`);
  }

  // The notebook's current committed source set, or null.
  async readCurrentSourceSet(
    tenantId: string, notebookId: string, expectedRevisionId?: string,
  ): Promise<NotebookSourceSet | null> {
    const head = await this.readHeadRaw(tenantId, notebookId);
    if (!head || (expectedRevisionId !== undefined && head.stored.sourceSet.revisionId !== expectedRevisionId)) return null;
    assertNotebookSourceSet(head.stored.sourceSet);
    if (!await this.permitted(head.stored.sourceSet)) return null;
    const latest = await this.objects.get(await this.prefix(notebookId) + "head.json");
    return latest?.etag === head.etag ? head.stored.sourceSet : null;
  }

  // The owner can repair their notebook after a pin disappears. Never return unavailable pins
  // or describe a partial edit view as the committed source set.
  async readSelectionForEdit(notebookId: string) {
    const tenantId = this.owner.tenantId;
    const head = await this.readHeadRaw(tenantId, notebookId);
    if (!head) return null;
    const { sourceSet } = head.stored;
    const sources: ArtifactRef[] = [];
    for (const ref of sourceSet.sources) if (await this.access.canRead(this.owner, ref)) sources.push(ref);
    if ((await this.readHeadRaw(tenantId, notebookId))?.etag !== head.etag)
      throw new NotebookSelectionConflict("notebook head changed");
    if (sources.length === sourceSet.sources.length) return { sourceSet };
    return { reselection: { notebookId, expectedRevisionId: sourceSet.revisionId, sources } };
  }

  async listCurrentNotebooks(cursor?: string): Promise<{ notebooks: string[]; cursor: string | null }> {
    if (!this.objects.listPage) throw new Error("notebook catalog unavailable");
    const directory = `memory/${part(this.owner.tenantId)}/notebook-owners/${await this.namespace}/notebooks/`;
    const page = await this.objects.listPage(directory, cursor, 20), names: string[] = [];
    for (const key of page.keys) {
      if (!key.startsWith(directory)) continue;
      const match = /^([^/]+)\/head\.json$/.exec(key.slice(directory.length));
      if (match) names.push(decodeURIComponent(match[1]!));
    }
    const current = await Promise.all(names.map(name => this.readHeadRaw(this.owner.tenantId, name)));
    return { notebooks: names.filter((_name, i) => current[i] !== null), cursor: page.cursor };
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
        return await this.permitted(cursor.sourceSet) ? cursor.sourceSet : null;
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
    const visible = await Promise.all(chain.map(set => this.permitted(set)));
    return chain.filter((_set, i) => visible[i]).reverse();
  }

  private async owned(set: NotebookSourceSet): Promise<NotebookSourceSet> {
    assertNotebookSourceSet(set);
    const committed = await this.readSourceSetRevision(set.tenantId, set.notebookId, set.revisionId);
    if (!committed || committed.sources.length !== set.sources.length ||
      committed.sources.some((ref, i) => refKey(ref) !== refKey(set.sources[i]!))) throw new Error("notebook revision unavailable");
    return committed;
  }

  private async requireCurrentMembers(set: NotebookSourceSet): Promise<void> {
    const current = await this.readCurrentSourceSet(set.tenantId, set.notebookId);
    const pins = new Set(current?.sources.map(refKey));
    if (!current || set.sources.some(ref => !pins.has(refKey(ref)))) throw new Error("notebook source unavailable");
  }

  // Source-scoped retrieval of one source set: every member resolved at
  // its pinned revision, or reported unavailable with the reason. The
  // set is validated first, so a hand-built set with a foreign member
  // fails before any source is read.
  async retrieve(input: NotebookSourceSet): Promise<NotebookRetrieval> {
    return this.retrieveChecked(input);
  }

  // Keep the complete source-set authorization checks while materializing
  // only the cited artifacts. A historical pin is never promoted to a new head.
  async retrieveSelected(input: NotebookSourceSet, refs: readonly ArtifactRef[]):
    Promise<Omit<NotebookRetrieval, "complete">> {
    const { complete: _unused, ...subset } = await this.retrieveChecked(input, new Set(refs.map(refKey)));
    return subset;
  }

  private async retrieveChecked(input: NotebookSourceSet, requested?: ReadonlySet<string>): Promise<NotebookRetrieval> {
    const set = await this.owned(input);
    await this.requireCurrentMembers(set);
    const selected = requested ? set.sources.filter(source => requested.has(refKey(source))) : set.sources;
    if (requested && (!requested.size || selected.length !== requested.size)) throw new Error("notebook evidence is not selected");
    const members: RetrievedNotebookSource[] = [];
    for (const source of selected) {
      members.push(await this.retrieveMember(source, requested !== undefined));
    }
    await this.requireCurrentMembers(set);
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
    input: NotebookSourceSet, citation: EvidenceRef,
  ): Promise<NotebookEvidenceReadback> {
    const cited = structuredClone(citation);
    const set = await this.owned(input);
    await this.requireCurrentMembers(set);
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
    await this.requireCurrentMembers(set);
    return { ref: artifactRef(member), artifact: retrieved.artifact, anchor: cited.anchor };
  }

  private async retrieveMember(source: ArtifactRef, trackVaultHead = false): Promise<RetrievedNotebookSource> {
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
    // The existing student picker uses no search index. A selected citation
    // can still mark an authorized pin stale against the committed vault head.
    const vaultHead = !this.index && trackVaultHead && artifact
      ? await this.vault.headRevision(source.tenantId, source.artifactId) : undefined;
    if (!artifact || vaultHead === null) {
      return {
        ref: artifactRef(source), status: "unavailable", artifact: null,
        indexedRevisionId, stale,
        reason: "pinned revision is not committed on the source head chain",
      };
    }
    return {
      ref: artifactRef(source), status: "available", artifact,
      indexedRevisionId, stale: vaultHead === undefined ? stale : vaultHead !== source.revisionId, reason: null,
    };
  }

  private async readRevisionRaw(
    tenantId: string, notebookId: string, revisionId: string,
  ): Promise<StoredSourceSet | null> {
    if (tenantId !== this.owner.tenantId) return null;
    const stored = await this.objects.get(await this.prefix(notebookId) + `revisions/${part(revisionId)}.json`);
    if (!stored) return null;
    const record = JSON.parse(decode(stored.body)) as StoredSourceSet;
    const set = record.sourceSet;
    if (set.tenantId !== tenantId || set.notebookId !== notebookId || set.revisionId !== revisionId ||
      await revisionIdOf(record.parentRevisionId, await hashValue([await this.namespace, contentOf(set)])) !== revisionId)
      throw new Error("notebook revision identity mismatch");
    assertNotebookSourceSet(set);
    return record;
  }

  private async readHeadRaw(
    tenantId: string, notebookId: string,
  ): Promise<{ stored: StoredSourceSet; etag: string } | null> {
    if (tenantId !== this.owner.tenantId) return null;
    const headObject = await this.objects.get(await this.prefix(notebookId) + "head.json");
    if (!headObject) return null;
    const head = JSON.parse(decode(headObject.body)) as { revisionId: string };
    const stored = await this.readRevisionRaw(tenantId, notebookId, head.revisionId);
    if (!stored) throw new Error("source-set head points at a missing revision");
    return { stored, etag: headObject.etag };
  }
}
