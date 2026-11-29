import test from "node:test";
import assert from "node:assert/strict";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const NOW = "2026-11-29T00:00:00Z";

function artifact(tenantId: string, artifactId: string, revisionId: string, data: string): Artifact<unknown> {
  return {
    tenantId, artifactId, revisionId, schemaVersion: "1", kind: "note",
    courseKey: "course-1", weekKey: "week-1", observedAt: NOW,
    contentHash: `hash-${revisionId}`,
    provenance: { state: "original", sourceLocator: "synthetic://source" },
    state: "complete",
    producer: { pluginId: "test-plugin", version: "1.0.0", runId: "run-1", release: "r1" },
    inputRefs: [], evidenceRefs: [], data,
  };
}

test("orphan object is invisible on every read path until its head commits", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  const a = artifact("tenant-a", "art-1", "rev-1", "body-1");
  await store.putArtifact(a);
  assert.equal(await store.readHead("tenant-a", "art-1"), null);
  assert.equal(await store.readRevision({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-1" }), null);

  const result = await store.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-1" }, null);
  assert.equal(result.status, "committed");
  assert.deepEqual(await store.readHead("tenant-a", "art-1"), a);
  assert.deepEqual(
    await store.readRevision({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-1" }), a);
});

test("retry of the same write and commit creates no duplicate", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  const a = artifact("tenant-a", "art-1", "rev-1", "body-1");
  const ref1 = await store.putArtifact(a);
  const ref2 = await store.putArtifact(a);
  assert.deepEqual(ref2, ref1);
  assert.equal((await store.commitHead(ref1, null)).status, "committed");
  assert.equal((await store.commitHead(ref1, null)).status, "already-committed");
  assert.deepEqual(await store.readHead("tenant-a", "art-1"), a);
  assert.deepEqual(await store.listHeads("tenant-a"), [ref1]);
});

test("an immutable revision cannot be overwritten with different bytes", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  await store.putArtifact(artifact("tenant-a", "art-1", "rev-1", "body-1"));
  await assert.rejects(
    store.putArtifact(artifact("tenant-a", "art-1", "rev-1", "tampered")),
    /immutable/);
});

test("committing a revision that was never stored is an error, not a commit", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  await assert.rejects(
    store.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-x" }, null),
    /unstored/);
});

test("stale expected revision conflicts without moving the head", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  const a1 = artifact("tenant-a", "art-1", "rev-1", "body-1");
  const a2 = artifact("tenant-a", "art-1", "rev-2", "body-2");
  await store.putArtifact(a1);
  await store.putArtifact(a2);
  await store.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-1" }, null);
  const stale = await store.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-2" }, null);
  assert.equal(stale.status, "conflict");
  assert.deepEqual(await store.readHead("tenant-a", "art-1"), a1);
  // rev-2 was stored but never committed: still invisible.
  assert.equal(await store.readRevision({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-2" }), null);
  // With the correct expectation it commits, and rev-1 stays readable as history.
  assert.equal(
    (await store.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-2" }, "rev-1")).status,
    "committed");
  assert.deepEqual(await store.readRevision({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-1" }), a1);
});

test("two writers racing on one expected head: exactly one commits", async () => {
  const objects = new MemoryObjectStore();
  const writerA = new VaultStore(objects);
  const writerB = new VaultStore(objects);
  const base = artifact("tenant-a", "art-1", "rev-0", "base");
  const nextA = artifact("tenant-a", "art-1", "rev-a", "from-a");
  const nextB = artifact("tenant-a", "art-1", "rev-b", "from-b");
  await writerA.putArtifact(base);
  await writerA.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-0" }, null);
  await writerA.putArtifact(nextA);
  await writerB.putArtifact(nextB);

  const [ra, rb] = await Promise.all([
    writerA.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-a" }, "rev-0"),
    writerB.commitHead({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-b" }, "rev-0"),
  ]);
  const statuses = [ra.status, rb.status].sort();
  assert.deepEqual(statuses, ["committed", "conflict"]);
  const winner = ra.status === "committed" ? nextA : nextB;
  const loser = ra.status === "committed" ? nextB : nextA;
  assert.deepEqual(await writerA.readHead("tenant-a", "art-1"), winner);
  assert.equal(
    await writerA.readRevision({ tenantId: "tenant-a", artifactId: "art-1", revisionId: loser.revisionId }),
    null);
});
