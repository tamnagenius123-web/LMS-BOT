import test from "node:test";
import assert from "node:assert/strict";
import { hashValue, revisionIdOf } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import type { RevisionDraft } from "../packages/vault/src/publish-revision.js";
import { RevisionStoredError, VaultStore } from "../packages/vault/src/vault-store.js";

// Synthetic fixtures only. The clock advances on every read, like production.
const advancingClock = (): (() => string) => {
  let at = Date.now();
  return () => new Date(at += 1000).toISOString();
};
const draft = (text: string, runId = "run-1"): RevisionDraft<{ text: string }> => ({
  schemaVersion: "1", tenantId: "tenant-a", artifactId: "art-1", kind: "Fixture",
  provenance: { state: "derived", method: "fixture" }, state: "complete",
  producer: { pluginId: "fixture", version: "0.1.0", runId, release: "test" },
  inputRefs: [], evidenceRefs: [], data: { text },
});
// Fails the first write whose key starts with `prefix`, then behaves normally.
const failingOnce = (inner: ObjectStorePort, prefix: string, message: string): ObjectStorePort => {
  let armed = true;
  return { get: key => inner.get(key), put: (key, body) => inner.put(key, body), list: p => inner.list(p), delete: key => inner.delete(key),
    putIfMatch: async (key, body, expected) => {
      if (armed && key.startsWith(prefix)) { armed = false; throw new Error(message); }
      return inner.putIfMatch(key, body, expected);
    } };
};

test("the same step twice is one revision: the re-run is already-committed and writes nothing", async () => {
  const vault = new VaultStore(new MemoryObjectStore()), now = advancingClock();
  const first = await publishRevision(vault, draft("A"), now);
  const second = await publishRevision(vault, draft("A", "run-2"), now);
  assert.equal(first.status, "committed");
  assert.equal(second.status, "already-committed");
  assert.deepEqual(second.ref, first.ref);
  const head = await vault.readHeadEntry("tenant-a", "art-1");
  assert.equal(head!.sequence, 0);
  assert.equal(head!.artifact.producer.runId, "run-1");
});

test("content returning to an earlier state (A → B → A) is a new revision on the head; history stays readable", async () => {
  const vault = new VaultStore(new MemoryObjectStore()), now = advancingClock();
  const a1 = await publishRevision(vault, draft("A"), now);
  const b = await publishRevision(vault, draft("B"), now);
  const a2 = await publishRevision(vault, draft("A"), now);
  assert.deepEqual([a1.status, b.status, a2.status], ["committed", "committed", "committed"]);
  assert.equal(new Set([a1, b, a2].map(r => r.ref.revisionId)).size, 3);
  const head = await vault.readHeadEntry("tenant-a", "art-1");
  assert.equal(head!.sequence, 2);
  assert.equal(head!.artifact.revisionId, a2.ref.revisionId);
  assert.deepEqual(head!.artifact.data, { text: "A" });
  assert.deepEqual((await vault.readRevision(a1.ref))?.data, { text: "A" });
  assert.deepEqual((await vault.readRevision(b.ref))?.data, { text: "B" });
  assert.equal(head!.artifact.revisionId, await revisionIdOf(b.ref.revisionId, await hashValue({ text: "A" })));
});

test("an attempt that stored its revision but failed before the commit is finished by the retry, as one revision", async () => {
  const vault = new VaultStore(failingOnce(new MemoryObjectStore(), "manifest/", "manifest write lost")), now = advancingClock();
  await assert.rejects(publishRevision(vault, draft("A"), now), /manifest write lost/);
  assert.equal(await vault.readHead("tenant-a", "art-1"), null);
  const retried = await publishRevision(vault, draft("A", "run-2"), now);
  assert.equal(retried.status, "committed");
  const head = await vault.readHeadEntry("tenant-a", "art-1");
  assert.equal(head!.sequence, 0);
  assert.equal(head!.artifact.revisionId, retried.ref.revisionId);
  assert.equal(head!.artifact.producer.runId, "run-1"); // the stored attempt was committed, not rewritten
});

test("a real store failure surfaces with its cause, and nothing is published", async () => {
  const vault = new VaultStore(failingOnce(new MemoryObjectStore(), "obj/", "object store unavailable")), now = advancingClock();
  await assert.rejects(publishRevision(vault, draft("A"), now), /object store unavailable/);
  assert.equal(await vault.readHead("tenant-a", "art-1"), null);
});

test("another content already stored under the minted revision ID is refused, never adopted", async () => {
  const vault = new VaultStore(new MemoryObjectStore()), now = advancingClock();
  const revisionId = await revisionIdOf(null, await hashValue({ text: "A" }));
  await vault.putArtifact({ ...draft("foreign"), revisionId, contentHash: "foreign-hash", observedAt: now() });
  await assert.rejects(publishRevision(vault, draft("A"), now), RevisionStoredError);
  assert.equal(await vault.readHead("tenant-a", "art-1"), null);
});
