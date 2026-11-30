import test from "node:test";
import assert from "node:assert/strict";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";

const artifact = (tenantId: string): Artifact<unknown> => ({
  tenantId, artifactId: "art-1", revisionId: "rev-1", schemaVersion: "1", kind: "note",
  courseKey: "course-1", weekKey: "week-1", observedAt: "2026-11-30T00:00:00Z",
  contentHash: "hash-rev-1",
  provenance: { state: "original", sourceLocator: "synthetic://source" },
  state: "complete",
  producer: { pluginId: "test-plugin", version: "1.0.0", runId: "run-1", release: "r1" },
  inputRefs: [], evidenceRefs: [], data: "body-1",
});

test("deleting the head unpublishes it and leaves the committed bytes stored", async () => {
  const objects = new MemoryObjectStore();
  const store = new VaultStore(objects);
  const ref = { tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-1" };
  await store.putArtifact(artifact("tenant-a"));
  assert.equal((await store.commitHead(ref, null)).status, "committed");

  assert.equal(await store.deleteHead("tenant-b", "art-1"), false);
  assert.equal(await store.deleteHead("tenant-a", "art-1"), true);
  assert.equal(await store.deleteHead("tenant-a", "art-1"), false);
  assert.equal(await store.readHead("tenant-a", "art-1"), null);
  assert.equal(await store.readRevision(ref), null);
  const stored = await objects.list("obj/");
  assert.equal(stored.length, 1);
  assert.ok(await objects.get(stored[0] ?? ""));
});
