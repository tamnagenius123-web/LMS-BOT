import test from "node:test";
import assert from "node:assert/strict";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import { gatedStore } from "./gated-store.js";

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
  assert.equal(await store.readHead("tenant-a", "art-1"), null);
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

const ref = (a: ArtifactRef): ArtifactRef =>
  ({ tenantId: a.tenantId, artifactId: a.artifactId, revisionId: a.revisionId });
const raw = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

test("a committed revision cannot be re-committed under another parent", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  const a0 = artifact("tenant-a", "art-1", "rev-0", "body-0");
  const a1 = artifact("tenant-a", "art-1", "rev-1", "body-1");
  await store.putArtifact(a0);
  await store.putArtifact(a1);
  await store.commitHead(ref(a0), null);
  await store.commitHead(ref(a1), "rev-0");
  // rev-0 is bound to parent null; committing it on top of rev-1 would make the chain a cycle.
  await assert.rejects(store.commitHead(ref(a0), "rev-1"), /different parent/);
  assert.deepEqual(await store.readHead("tenant-a", "art-1"), a1);
  assert.deepEqual(await store.readRevision(ref(a0)), a0);
  assert.equal(await store.readRevision({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-unknown" }), null);
});

test("a stale committer cannot rewrite the manifest of a committed revision", async () => {
  const objects = new MemoryObjectStore();
  const store = new VaultStore(objects);
  const a0 = artifact("tenant-a", "art-1", "rev-0", "body-0");
  const a1 = artifact("tenant-a", "art-1", "rev-1", "body-1");
  const ax = artifact("tenant-a", "art-1", "rev-x", "body-x");
  for (const a of [a0, a1, ax]) await store.putArtifact(a);
  await store.commitHead(ref(a0), null);

  // The stale writer passes the head check (head = rev-0) and stalls before its manifest write.
  const gate = gatedStore(objects, (op, key) => op === "write" && key.startsWith("manifest/"));
  const stale = new VaultStore(gate.port).commitHead(ref(ax), "rev-0");
  await gate.reached;
  assert.equal((await store.commitHead(ref(a1), "rev-0")).status, "committed");
  assert.equal((await store.commitHead(ref(ax), "rev-1")).status, "committed");
  assert.deepEqual(await store.readRevision(ref(a1)), a1);
  gate.release();

  assert.equal((await stale).status, "already-committed");
  assert.deepEqual(await store.readRevision(ref(a1)), a1);
  assert.deepEqual(await store.readHead("tenant-a", "art-1"), ax);
});

test("readRevision terminates on a cyclic manifest chain", async () => {
  const objects = new MemoryObjectStore();
  const store = new VaultStore(objects);
  const a0 = artifact("tenant-a", "art-1", "rev-0", "body-0");
  await store.putArtifact(a0);
  await store.commitHead(ref(a0), null);
  // Corrupt the store out of band: rev-0 -> rev-1 -> rev-0.
  const link = (revisionId: string, parentRevisionId: string): unknown =>
    ({ tenantId: "tenant-a", artifactId: "art-1", revisionId, parentRevisionId, sequence: 1, contentHash: "h", objectDigest: "d" });
  await objects.put("manifest/tenant-a/art-1/rev-0", raw(link("rev-0", "rev-1")));
  await objects.put("manifest/tenant-a/art-1/rev-1", raw(link("rev-1", "rev-0")));
  await assert.rejects(
    store.readRevision({ tenantId: "tenant-a", artifactId: "art-1", revisionId: "rev-unknown" }), /cyclic/);
});

test("tenant and artifact ids containing '/' cannot collide with another tenant", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  const other = artifact("a/b", "c", "rev-1", "other-tenant-body");
  await store.putArtifact(other);
  await store.commitHead(ref(other), null);
  assert.deepEqual(await store.listHeads("a"), []);
  assert.equal(await store.readHead("a", "b/c"), null);
  assert.equal(await store.readRevision({ tenantId: "a", artifactId: "b/c", revisionId: "rev-1" }), null);
  // The owning tenant still round-trips ids with separators.
  assert.deepEqual(await store.listHeads("a/b"), [ref(other)]);
  assert.deepEqual(await store.readHead("a/b", "c"), other);
  const nested = artifact("a", "b/c", "rev-9", "own-body");
  await store.putArtifact(nested);
  await store.commitHead(ref(nested), null);
  assert.deepEqual(await store.listHeads("a"), [ref(nested)]);
  assert.deepEqual(await store.readHead("a/b", "c"), other);
});

test("empty key components are rejected", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  await assert.rejects(store.putArtifact(artifact("", "art-1", "rev-1", "body")), /empty key component/);
  await assert.rejects(store.listHeads(""), /empty key component/);
});

test("concurrent writes of different bytes for one revision: exactly one is stored", async () => {
  const store = new VaultStore(new MemoryObjectStore());
  const first = artifact("tenant-a", "art-1", "rev-1", "body-1");
  const second = artifact("tenant-a", "art-1", "rev-1", "body-2");
  const results = await Promise.allSettled([store.putArtifact(first), store.putArtifact(second)]);
  assert.deepEqual(results.map(r => r.status).sort(), ["fulfilled", "rejected"]);
  await store.commitHead(ref(first), null);
  const winner = results[0]!.status === "fulfilled" ? first : second;
  assert.deepEqual(await store.readHead("tenant-a", "art-1"), winner);
});

test("committed reads verify the stored bytes against the manifest digest", async () => {
  const objects = new MemoryObjectStore();
  const store = new VaultStore(objects);
  const a0 = artifact("tenant-a", "art-1", "rev-0", "body-0");
  const a1 = artifact("tenant-a", "art-1", "rev-1", "body-1");
  await store.putArtifact(a0);
  await store.putArtifact(a1);
  await store.commitHead(ref(a0), null);
  await store.commitHead(ref(a1), "rev-0");
  assert.deepEqual(await store.readHeadEntry("tenant-a", "art-1"), { artifact: a1, sequence: 1 });
  // Bytes replaced out of band (not through the vault): reads fail closed instead of serving them.
  await objects.put("obj/tenant-a/art-1/rev-1", raw({ ...a1, data: "tampered" }));
  await objects.put("obj/tenant-a/art-1/rev-0", raw({ ...a0, data: "tampered" }));
  await assert.rejects(store.readHead("tenant-a", "art-1"), /integrity/);
  await assert.rejects(store.readRevision(ref(a0)), /integrity/);
});
