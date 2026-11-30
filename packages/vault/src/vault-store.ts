import type { Artifact, ArtifactRef } from "../../contracts/src/artifacts.js";
import { artifactRef } from "../../contracts/src/artifacts.js";
import type { ObjectStorePort } from "./object-store.js";

// VaultStore — artifact publication over an ObjectStorePort (DESIGN §4.1).
// Objects and manifests are immutable and content-checked; the ONLY act that
// makes a revision visible is commitHead advancing the authoritative head
// pointer with a compare-and-swap on the head object's etag. A stored object
// whose revision never reaches the head is an orphan: readHead, readRevision
// and listHeads never return it. readRevision serves history only — a revision
// is readable exactly when it lies on the current head's manifest parent chain.
export type CommitResult =
  | { status: "committed"; ref: ArtifactRef }
  | { status: "already-committed"; ref: ArtifactRef }
  | { status: "conflict"; currentRevisionId: string | null };

// A committed head: the artifact plus its position on the parent chain.
// sequence is 0 for the first commit and parent + 1 after; it only grows as
// the head advances, which gives projections an order to guard on.
export interface HeadEntry { artifact: Artifact<unknown>; sequence: number }

// putArtifact's refusal: the revision key already holds other bytes. It names
// the stored artifact's contentHash so a publisher can tell its own earlier,
// interrupted attempt (same content, another observedAt) from a collision.
export class RevisionStoredError extends Error {
  constructor(key: string, readonly storedContentHash: string | null) {
    super(`immutable revision already stored: ${key}`);
  }
}

interface Manifest {
  tenantId: string; artifactId: string; revisionId: string;
  parentRevisionId: string | null; sequence: number;
  contentHash: string; objectDigest: string; // objectDigest: SHA-256 of the stored bytes
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (body: Uint8Array): string => new TextDecoder().decode(body);
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);
// Key components are percent-encoded so a '/' inside a tenant or artifact id
// can never be read as a key separator (no cross-tenant prefix collisions).
// Empty components are rejected rather than mapped to an ambiguous key.
const part = (component: string): string => {
  if (component === "") throw new Error("empty key component");
  return encodeURIComponent(component);
};
const scope = (tenantId: string, artifactId: string): string => `${part(tenantId)}/${part(artifactId)}`;
const sha256Hex = async (body: Uint8Array): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(body)))]
    .map(byte => byte.toString(16).padStart(2, "0")).join("");
const objectKey = (r: ArtifactRef): string => `obj/${scope(r.tenantId, r.artifactId)}/${part(r.revisionId)}`;
const manifestKey = (r: ArtifactRef): string => `manifest/${scope(r.tenantId, r.artifactId)}/${part(r.revisionId)}`;
const headKey = (tenantId: string, artifactId: string): string => `head/${scope(tenantId, artifactId)}`;

export class VaultStore {
  constructor(private readonly objects: ObjectStorePort) {}

  // Immutable write. Retrying the same write is a no-op returning the same ref
  // (no duplicate); different bytes under an existing revision key are rejected.
  async putArtifact<T>(artifact: Artifact<T>): Promise<ArtifactRef> {
    const ref = artifactRef(artifact);
    const key = objectKey(ref);
    const body = encode(JSON.stringify(artifact));
    // Atomic create-if-absent: of two racing writers exactly one stores its bytes.
    if (await this.objects.putIfMatch(key, body, null)) return ref;
    const existing = await this.objects.get(key);
    if (!existing?.body.length) throw new RevisionStoredError(key, null);
    if (!sameBytes(existing.body, body))
      throw new RevisionStoredError(key, (JSON.parse(decode(existing.body)) as Artifact<unknown>).contentHash);
    return ref;
  }

  async commitHead(ref: ArtifactRef, expectedRevisionId: string | null): Promise<CommitResult> {
    const stored = await this.objects.get(objectKey(ref));
    if (!stored?.body.length) throw new Error(`cannot commit unstored revision: ${ref.artifactId}/${ref.revisionId}`);
    const key = headKey(ref.tenantId, ref.artifactId);
    const head = await this.objects.get(key);
    const currentRevisionId = head ? decode(head.body) : null;
    if (currentRevisionId === ref.revisionId) return { status: "already-committed", ref };
    if (currentRevisionId !== expectedRevisionId) return { status: "conflict", currentRevisionId };

    const parent = expectedRevisionId === null
      ? null : await this.readManifest({ ...ref, revisionId: expectedRevisionId });
    const manifest = encode(JSON.stringify({
      tenantId: ref.tenantId, artifactId: ref.artifactId, revisionId: ref.revisionId,
      parentRevisionId: expectedRevisionId, sequence: parent ? parent.sequence + 1 : 0,
      contentHash: (JSON.parse(decode(stored.body)) as Artifact<unknown>).contentHash,
      objectDigest: await sha256Hex(stored.body),
    } satisfies Manifest));
    // Manifests are write-once: a revision is bound to the first parent it was
    // offered under, so a committed manifest can never be rewritten and the
    // parent chain can never loop. Re-offering the same parent is a no-op.
    if (!(await this.objects.putIfMatch(manifestKey(ref), manifest, null))) {
      const bound = await this.objects.get(manifestKey(ref));
      if (!bound || !sameBytes(bound.body, manifest)) {
        const nowRevisionId = await this.headRevision(ref.tenantId, ref.artifactId);
        if (nowRevisionId === ref.revisionId) return { status: "already-committed", ref };
        if (nowRevisionId !== expectedRevisionId) return { status: "conflict", currentRevisionId: nowRevisionId };
        // Fail closed: the head is where the caller expects, but this revision
        // already belongs under another parent. The caller must mint a new revision.
        throw new Error(`revision is bound to a different parent: ${ref.artifactId}/${ref.revisionId}`);
      }
    }

    const swapped = await this.objects.putIfMatch(key, encode(ref.revisionId), head?.etag ?? null);
    if (swapped) return { status: "committed", ref };
    // Lost the race between reading the head and the swap: re-read once.
    const now = await this.objects.get(key);
    const nowRevisionId = now ? decode(now.body) : null;
    return nowRevisionId === ref.revisionId
      ? { status: "already-committed", ref }
      : { status: "conflict", currentRevisionId: nowRevisionId };
  }

  async readHead(tenantId: string, artifactId: string): Promise<Artifact<unknown> | null> {
    return (await this.readHeadEntry(tenantId, artifactId))?.artifact ?? null;
  }

  async readHeadEntry(tenantId: string, artifactId: string): Promise<HeadEntry | null> {
    const revisionId = await this.headRevision(tenantId, artifactId);
    if (revisionId === null) return null;
    const ref = { tenantId, artifactId, revisionId };
    return this.readCommitted(ref, await this.readManifest(ref));
  }

  async readRevision(ref: ArtifactRef): Promise<Artifact<unknown> | null> {
    return this.findCommitted(ref.tenantId, ref.artifactId, (_manifest, revisionId) => revisionId === ref.revisionId);
  }

  /** Recheck the published head after the caller validates the selected original and its independent grant. */
  readStableRevision(ref: ArtifactRef, validate: (artifact: Artifact<unknown>) => Promise<boolean>): Promise<Artifact<unknown> | null> {
    return this.findCommitted(ref.tenantId, ref.artifactId, (_manifest, revisionId) => revisionId === ref.revisionId, validate);
  }

  readRevisionByContent(tenantId: string, artifactId: string, hashes: readonly string[]): Promise<Artifact<unknown> | null> {
    return this.findCommitted(tenantId, artifactId, manifest => hashes.includes(manifest.contentHash));
  }

  private async findCommitted(tenantId: string, artifactId: string,
    matches: (manifest: Manifest, revisionId: string) => boolean,
    validate?: (artifact: Artifact<unknown>) => Promise<boolean>): Promise<Artifact<unknown> | null> {
    const head = await this.headRevision(tenantId, artifactId);
    let cursor = head;
    const visited = new Set<string>();
    while (cursor !== null) {
      // Write-once manifests cannot loop; a loop means the store was corrupted out of band.
      if (visited.has(cursor)) throw new Error(`cyclic manifest chain: ${artifactId}/${cursor}`);
      visited.add(cursor);
      const ref = { tenantId, artifactId, revisionId: cursor };
      const manifest = await this.readManifest(ref);
      if (matches(manifest, cursor)) {
        const { artifact } = await this.readCommitted(ref, manifest);
        if (validate && (!await validate(artifact) || await this.headRevision(tenantId, artifactId) !== head)) return null;
        return artifact;
      }
      cursor = manifest.parentRevisionId;
    }
    return null;
  }

  async listHeads(tenantId: string): Promise<ArtifactRef[]> {
    const prefix = `head/${part(tenantId)}/`;
    const refs: ArtifactRef[] = [];
    for (const key of await this.objects.list(prefix)) {
      const head = await this.objects.get(key);
      if (head?.body.length) refs.push({ tenantId, artifactId: decodeURIComponent(key.slice(prefix.length)), revisionId: decode(head.body) });
    }
    return refs;
  }

  /** Bounded current-head candidates; callers still validate the original and its read grant. */
  async listHeadRefsPage(tenantId: string, artifactIdPrefix: string, cursor?: string,
    limit = 4): Promise<{ refs: ArtifactRef[]; cursor: string | null }> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20 || !this.objects.listPage)
      throw new Error("bounded head listing unavailable");
    const directory = `head/${part(tenantId)}/`, prefix = directory + part(artifactIdPrefix);
    const page = await this.objects.listPage(prefix, cursor, limit);
    if (page.keys.length > limit || new Set(page.keys).size !== page.keys.length ||
      (page.cursor !== null && (!page.cursor || page.cursor === cursor))) throw new Error("invalid head page");
    const refs: ArtifactRef[] = [];
    for (const key of page.keys) {
      if (!key.startsWith(prefix)) throw new Error("invalid head page");
      const artifactId = decodeURIComponent(key.slice(directory.length));
      if (!artifactId.startsWith(artifactIdPrefix) || headKey(tenantId, artifactId) !== key)
        throw new Error("invalid head page");
      const head = await this.objects.get(key);
      if (head?.body.length) refs.push({ tenantId, artifactId, revisionId: decode(head.body) });
    }
    return { refs, cursor: page.cursor };
  }

  // Unpublish the head. Committed object bytes and manifests stay, so a
  // revision that was on the head remains readable by its exact ref.
  async deleteHead(tenantId: string, artifactId: string): Promise<boolean> {
    const key = headKey(tenantId, artifactId);
    if (!(await this.objects.get(key))?.body.length) return false;
    return this.objects.delete(key);
  }

  /** Internal erasure for an already-tombstoned learner entry, including orphan revisions. */
  async eraseLearnerRevisions(tenantId: string, artifactId: string, pendingRevisions: readonly string[]): Promise<void> {
    const target = scope(tenantId, artifactId);
    const prefix = "obj/" + target + "/";
    const bodies = await this.objects.list(prefix);
    // A malformed tombstone must never erase lecture source artifacts, even during restore.
    for (const key of bodies) {
      const item = await this.objects.get(key);
      if (!item?.body.length) continue;
      const value = JSON.parse(decode(item.body)) as Artifact<unknown>;
      if (value.kind !== "learner-entry" || value.tenantId !== tenantId || value.artifactId !== artifactId)
        throw new Error("refusing to erase a non-learner artifact");
    }
    // A zero-byte head prevents late CAS publication. For revisions that had
    // registered intent, zero-byte create-if-absent fences stop a delayed body
    // or manifest write. Ordinary historical revisions are physically removed.
    const empty = new Uint8Array();
    await this.objects.put(headKey(tenantId, artifactId), empty);
    for (const revisionId of pendingRevisions) {
      const ref = { tenantId, artifactId, revisionId };
      await this.objects.put(objectKey(ref), empty);
      await this.objects.put(manifestKey(ref), empty);
    }
    const manifests = "manifest/" + target + "/";
    for (const area of [prefix, manifests]) {
      for (const key of await this.objects.list(area)) {
        if ((await this.objects.get(key))?.body.length) await this.objects.delete(key);
      }
      for (const key of await this.objects.list(area)) {
        if ((await this.objects.get(key))?.body.length) throw new Error("learner erasure incomplete");
      }
    }
  }

  async headRevision(tenantId: string, artifactId: string): Promise<string | null> {
    const head = await this.objects.get(headKey(tenantId, artifactId));
    return head?.body.length ? decode(head.body) : null;
  }

  // Every committed revision has a manifest (it is written before the head
  // can name the revision), so a missing one is corruption: fail closed.
  private async readManifest(ref: ArtifactRef): Promise<Manifest> {
    const stored = await this.objects.get(manifestKey(ref));
    if (!stored) throw new Error(`integrity: committed revision has no manifest: ${ref.artifactId}/${ref.revisionId}`);
    return JSON.parse(decode(stored.body)) as Manifest;
  }

  // Reconcile by hash (DESIGN §4.1): the bytes served for a committed revision
  // must be the bytes its manifest was written for.
  private async readCommitted(ref: ArtifactRef, manifest: Manifest): Promise<HeadEntry> {
    const stored = await this.objects.get(objectKey(ref));
    if (!stored || (await sha256Hex(stored.body)) !== manifest.objectDigest) {
      throw new Error(`integrity: stored bytes do not match the manifest: ${ref.artifactId}/${ref.revisionId}`);
    }
    return { artifact: JSON.parse(decode(stored.body)) as Artifact<unknown>, sequence: manifest.sequence };
  }
}
