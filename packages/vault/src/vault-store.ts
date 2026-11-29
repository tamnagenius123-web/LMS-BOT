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

interface Manifest {
  tenantId: string; artifactId: string; revisionId: string;
  parentRevisionId: string | null; contentHash: string;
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
    if (!existing || !sameBytes(existing.body, body)) throw new Error(`immutable revision already stored: ${key}`);
    return ref;
  }

  async commitHead(ref: ArtifactRef, expectedRevisionId: string | null): Promise<CommitResult> {
    if (!(await this.objects.get(objectKey(ref)))) {
      throw new Error(`cannot commit unstored revision: ${ref.artifactId}/${ref.revisionId}`);
    }
    const key = headKey(ref.tenantId, ref.artifactId);
    const head = await this.objects.get(key);
    const currentRevisionId = head ? decode(head.body) : null;
    if (currentRevisionId === ref.revisionId) return { status: "already-committed", ref };
    if (currentRevisionId !== expectedRevisionId) return { status: "conflict", currentRevisionId };

    const stored = await this.objects.get(objectKey(ref));
    const artifact = JSON.parse(decode(stored!.body)) as Artifact<unknown>;
    const manifest = encode(JSON.stringify({
      tenantId: ref.tenantId, artifactId: ref.artifactId, revisionId: ref.revisionId,
      parentRevisionId: expectedRevisionId, contentHash: artifact.contentHash,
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
    const head = await this.objects.get(headKey(tenantId, artifactId));
    if (!head) return null;
    return this.readObject({ tenantId, artifactId, revisionId: decode(head.body) });
  }

  async readRevision(ref: ArtifactRef): Promise<Artifact<unknown> | null> {
    let cursor = await this.headRevision(ref.tenantId, ref.artifactId);
    const visited = new Set<string>();
    while (cursor !== null) {
      // Write-once manifests cannot loop; a loop means the store was corrupted out of band.
      if (visited.has(cursor)) throw new Error(`cyclic manifest chain: ${ref.artifactId}/${cursor}`);
      visited.add(cursor);
      if (cursor === ref.revisionId) return this.readObject(ref);
      const manifest = await this.objects.get(manifestKey({ ...ref, revisionId: cursor }));
      if (!manifest) return null;
      cursor = (JSON.parse(decode(manifest.body)) as Manifest).parentRevisionId;
    }
    return null;
  }

  async listHeads(tenantId: string): Promise<ArtifactRef[]> {
    const prefix = `head/${part(tenantId)}/`;
    const refs: ArtifactRef[] = [];
    for (const key of await this.objects.list(prefix)) {
      const head = await this.objects.get(key);
      if (head) refs.push({ tenantId, artifactId: decodeURIComponent(key.slice(prefix.length)), revisionId: decode(head.body) });
    }
    return refs;
  }

  private async headRevision(tenantId: string, artifactId: string): Promise<string | null> {
    const head = await this.objects.get(headKey(tenantId, artifactId));
    return head ? decode(head.body) : null;
  }

  private async readObject(ref: ArtifactRef): Promise<Artifact<unknown> | null> {
    const stored = await this.objects.get(objectKey(ref));
    return stored ? (JSON.parse(decode(stored.body)) as Artifact<unknown>) : null;
  }
}
