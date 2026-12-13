import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, CourseTarget } from "../packages/contracts/src/collection.js";
import { hashValue } from "../packages/core/src/collection.js";
import { collectionNamespace } from "../packages/vault/src/collection-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { readInboxSnapshot } from "../workers/gateway/src/student-inbox-snapshot.js";

const owner = { tenantId: "ssu", userId: "synthetic-reader" };
const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2099-1/SYN/01", sourceId: "canvas/course", service: "canvas" };
async function snapshot(): Promise<Artifact<CollectionSnapshot>> {
  const namespace = await collectionNamespace(owner);
  const ref = { tenantId: owner.tenantId, artifactId: `${namespace}/raw/canvas%2Fcourse/notice%2F1`, revisionId: "revision-2" };
  const data: CollectionSnapshot = { roundId: "round/1", targetCourses: [target], status: "collected", results: [{
    target, status: "collected", snapshot: { cursor: null, seenIds: [
      { itemId: "notice/1", revisionId: "revision-1" }, { itemId: "notice/1", revisionId: "revision-2" },
    ], dailyBudget: { day: "2099-01-01", requestLimit: 10, requestsUsed: 2 }, discoveredIds: ["notice/1"],
    bodyFetchedIds: ["notice/1"], paginationComplete: true, artifactRefs: [ref], newRevisionRefs: [ref], completeScanIds: ["notice/1"] },
  }] };
  const contentHash = await hashValue(data);
  return { schemaVersion: "1", tenantId: owner.tenantId, artifactId: `${namespace}/collection/round%2F1`,
    revisionId: contentHash, contentHash, kind: "CollectionSnapshot", observedAt: "2099-01-01T00:00:00Z", state: "complete",
    provenance: { state: "derived", method: "fixed-target reconciliation" },
    producer: { pluginId: "lms-watch", version: "1", runId: data.roundId, release: "synthetic" },
    inputRefs: [ref], evidenceRefs: [{ ...ref, anchor: { kind: "body" } }], data };
}
async function publish(vault: VaultStore, value: Artifact<CollectionSnapshot>, parent: string | null = null) {
  await vault.putArtifact(value);
  assert.equal((await vault.commitHead(value, parent)).status, "committed");
}
async function rehash(value: Artifact<CollectionSnapshot>) {
  value.contentHash = await hashValue(value.data); value.revisionId = value.contentHash;
  return value;
}

test("reads the requested committed revision without writing or opening original bodies", async () => {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects), first = await snapshot();
  await publish(vault, first);
  const later = structuredClone(first); later.data.previousRoundId = "older-round";
  await rehash(later); await publish(vault, later, first.revisionId);
  const reads: string[] = [], get = objects.get.bind(objects);
  objects.get = async key => { reads.push(key); return get(key); };
  objects.put = objects.putIfMatch = async () => { throw new Error("read cannot publish"); };
  objects.delete = async () => { throw new Error("read cannot erase"); };
  objects.list = async () => { throw new Error("read cannot enumerate"); };
  assert.deepEqual(await readInboxSnapshot(vault, owner, artifactRef(first)), first);
  assert.ok(reads.every(key => !key.includes("%2Fraw%2F") && !key.startsWith("collection-state/")));
});

test("missing or unpublished snapshot revisions return null", async () => {
  const vault = new VaultStore(new MemoryObjectStore()), value = await snapshot();
  assert.equal(await readInboxSnapshot(vault, owner, value), null);
  await vault.putArtifact(value);
  assert.equal(await readInboxSnapshot(vault, owner, value), null);
});

test("another owner in the same legacy tenant cannot select the snapshot", async () => {
  const vault = new VaultStore(new MemoryObjectStore()), value = await snapshot(); await publish(vault, value);
  await assert.rejects(readInboxSnapshot(vault, { ...owner, userId: "synthetic-peer" }, value));
  await assert.rejects(readInboxSnapshot(vault, owner, { ...artifactRef(value), tenantId: "another-tenant" }));
});

test("published bytes must still match the snapshot kind, round path and content hash", async () => {
  for (const change of [
    (value: Artifact<CollectionSnapshot>) => { value.kind = "RawItem"; },
    (value: Artifact<CollectionSnapshot>) => { value.data.roundId = "other-round"; },
    (value: Artifact<CollectionSnapshot>) => { value.contentHash = "0".repeat(64); },
    (value: Artifact<CollectionSnapshot>) => { value.revisionId = "1".repeat(64); },
  ]) {
    const vault = new VaultStore(new MemoryObjectStore()), value = await snapshot(); change(value);
    await publish(vault, value); await assert.rejects(readInboxSnapshot(vault, owner, value));
  }
});

test("malformed diff inputs and contradictory collection states are rejected before use", async () => {
  for (const [key, bad] of [
    ["seenIds", null], ["seenIds", [{ itemId: "", revisionId: "revision-2" }]],
    ["seenIds", [{ itemId: "notice/1", revisionId: "revision-2" }, { itemId: "notice/1", revisionId: "revision-2" }]],
    ["completeScanIds", [42]], ["seenIdsUnknown", false], ["paginationComplete", false],
    ["dailyBudget", { day: "2099-01-01", requestLimit: 1, requestsUsed: 2 }],
  ] as const) {
    const vault = new VaultStore(new MemoryObjectStore()), value = await snapshot();
    Object.assign(value.data.results[0]!.snapshot, { [key]: bad }); await rehash(value);
    await publish(vault, value); await assert.rejects(readInboxSnapshot(vault, owner, value), Error, key);
  }
  for (const change of [
    (value: CollectionSnapshot) => { value.results[0]!.fault = "reauth_required"; },
    (value: CollectionSnapshot) => { value.status = "partial"; },
    (value: CollectionSnapshot) => { value.targetCourses = [target, target]; value.results = [value.results[0]!, value.results[0]!]; },
    (value: CollectionSnapshot) => { value.results[0]!.target = { ...target, sourceId: "other-source" }; },
  ]) {
    const vault = new VaultStore(new MemoryObjectStore()), value = await snapshot(); change(value.data); await rehash(value);
    await publish(vault, value); await assert.rejects(readInboxSnapshot(vault, owner, value));
  }
});

test("original references must match their owner, course source and seen revision ledger", async () => {
  for (const change of [
    (value: CollectionSnapshot) => { value.results[0]!.snapshot.newRevisionRefs = [{ ...value.results[0]!.snapshot.artifactRefs[0]!, revisionId: "unseen" }]; },
    (value: CollectionSnapshot) => { value.results[0]!.snapshot.artifactRefs[0]!.tenantId = "foreign"; },
    (value: CollectionSnapshot) => { value.results[0]!.snapshot.artifactRefs[0]!.artifactId = "raw/canvas%2Fcourse/notice%2F1"; },
    (value: CollectionSnapshot) => { value.results[0]!.snapshot.artifactRefs[0]!.artifactId = value.results[0]!.snapshot.artifactRefs[0]!.artifactId.replace("canvas%2Fcourse", "other-source"); },
    (value: CollectionSnapshot) => { value.results[0]!.snapshot.seenIds = [{ itemId: "another-item", revisionId: "revision-2" }]; },
  ]) {
    const vault = new VaultStore(new MemoryObjectStore()), value = await snapshot(); change(value.data); await rehash(value);
    await publish(vault, value); await assert.rejects(readInboxSnapshot(vault, owner, value));
  }
});

test("incomplete and unknown-ledger courses stay readable without becoming completed scans", async () => {
  const vault = new VaultStore(new MemoryObjectStore()), value = await snapshot(), course = value.data.results[0]!;
  value.data.status = "partial"; course.status = "failed"; course.fault = "source_unavailable";
  course.snapshot.paginationComplete = false; course.snapshot.completeScanIds = null; course.snapshot.seenIdsUnknown = true;
  await rehash(value); await publish(vault, value);
  assert.deepEqual(await readInboxSnapshot(vault, owner, value), value);
});
