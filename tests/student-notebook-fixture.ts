import type { Artifact } from "../packages/contracts/src/artifacts.js";
import { hashValue } from "../packages/core/src/collection.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import type { NotebookOwner } from "../packages/vault/src/learner-memory/notebooks.js";
import type { VaultStore } from "../packages/vault/src/vault-store.js";

export async function seedNotebookOriginal(vault: VaultStore, originals: ObservedNotebookOriginals, owner: NotebookOwner, id: string,
  authorized: boolean, title = "Title " + id, kind: RawItem["kind"] = "material", body = "private material " + id) {
  const source: Artifact<RawItem> = { tenantId: owner.tenantId, artifactId: "raw/course/" + encodeURIComponent(id), revisionId: await hashValue(id),
    schemaVersion: "1", kind: "RawItem", state: "complete", courseKey: "course", observedAt: "2026-01-01T00:00:00Z",
    contentHash: "fixture-" + id, provenance: { state: "original", sourceLocator: "fixture://" + id },
    producer: { pluginId: "lms-watch", version: "1", release: "fixture", runId: "run" }, inputRefs: [], evidenceRefs: [],
    data: { tenantId: owner.tenantId, courseKey: "course", sourceId: "course", itemId: id, modifiedAt: "fixture", kind,
      title, sourceLocator: "fixture://" + id, body, bodyFetched: true, attachments: [] } };
  await vault.putArtifact(source); await vault.commitHead(source, null);
  if (authorized) await originals.observe(owner, source, async () => true);
  return { artifactId: source.artifactId, revisionId: source.revisionId };
}
