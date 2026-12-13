import { artifactRef } from "../../contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../contracts/src/artifacts.js";
import { hashValue, revisionIdOf } from "../../core/src/collection.js";
import { RevisionStoredError } from "./vault-store.js";
import type { VaultStore } from "./vault-store.js";

// The one publication path for a worker's derived state (DESIGN §4.1): mint
// the revision from (current head, content), store it, advance the head.
//
// - The head already holds this content: nothing is written and the head's
//   ref is returned (already-committed) — re-running a step is a no-op.
// - Content differs from the head, including content the chain held earlier:
//   a new revision is committed on top of the head.
// - An earlier attempt stored this revision but stopped before its commit:
//   the minted ID is the same (same head, same content), so that stored
//   object is committed. Only this case survives putArtifact's refusal; any
//   other failure — a store fault, another content under the ID — is thrown
//   as it came.
export type RevisionDraft<T> = Omit<Artifact<T>, "revisionId" | "contentHash" | "observedAt">;
export interface PublishedRevision { status: "committed" | "already-committed"; ref: ArtifactRef }

export async function publishRevision<T>(vault: VaultStore, draft: RevisionDraft<T>,
  now: () => string, beforeCommit?: () => Promise<void>): Promise<PublishedRevision> {
  const contentHash = await hashValue(draft.data);
  for (let attempt = 0; attempt < 3; attempt++) {
    const head = await vault.readHead(draft.tenantId, draft.artifactId);
    if (head?.contentHash === contentHash) return { status: "already-committed", ref: artifactRef(head) };
    const parentRevisionId = head?.revisionId ?? null;
    const artifact: Artifact<T> = { ...draft, revisionId: await revisionIdOf(parentRevisionId, contentHash),
      contentHash, observedAt: now() };
    try { await vault.putArtifact(artifact); }
    catch (error) {
      if (!(error instanceof RevisionStoredError) || error.storedContentHash !== contentHash) throw error;
    }
    if (beforeCommit) await beforeCommit();
    const result = await vault.commitHead(artifactRef(artifact), parentRevisionId);
    if (result.status !== "conflict") return result; // conflict: the head moved; mint again on the new head
  }
  throw new Error(`publish conflict: the head kept moving: ${draft.artifactId}`);
}
