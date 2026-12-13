import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, CourseTarget, RawItem } from "../packages/contracts/src/collection.js";
import { hashValue, revisionIdOf } from "../packages/core/src/collection.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { DEFAULT_FANOUT_POLICY, fanoutAction } from "../workers/collector/src/fanout.js";

const owner = { tenantId: "ssu", userId: "synthetic-student" };
const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2026-2/course/01", sourceId: "canvas/course", service: "canvas" };
const day = "2026-11-30", now = day + "T00:00:00Z";
const options = { requestLimit: 5, current: async () => true };
const storeOf = (objects: MemoryObjectStore, principal = owner) => new PersistentCollectionStore(objects, principal, [target], options);
async function raw(principal = owner, text = "Synthetic original body", parent: string | null = null): Promise<Artifact<RawItem>> {
  const data: RawItem = { ...target, itemId: "notice/1", modifiedAt: now, kind: "notice", title: "Synthetic notice",
    body: text, sourceLocator: "https://fixture.invalid/notice/1", bodyFetched: true, attachments: [] };
  const contentHash = await hashValue([data.itemId, data.modifiedAt, data.kind, data.title, data.body,
    data.sourceLocator, null, []]);
  return { schemaVersion: "1", tenantId: principal.tenantId,
    artifactId: `${await collectionNamespace(principal)}/raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(data.itemId)}`,
    revisionId: await revisionIdOf(parent, contentHash), contentHash, kind: "RawItem", courseKey: target.courseKey,
    observedAt: now, state: "complete", provenance: { state: "original", sourceLocator: data.sourceLocator },
    producer: { pluginId: "lms-watch", version: "1.0.0", runId: "round-1", release: "synthetic" }, inputRefs: [], evidenceRefs: [], data };
}
async function snapshot(original: Artifact<RawItem>, roundId = "round/1", principal = owner): Promise<Artifact<CollectionSnapshot>> {
  const ref = artifactRef(original);
  const data: CollectionSnapshot = { roundId, targetCourses: [target], status: "collected", results: [{ target, status: "collected", snapshot: {
    cursor: null, seenIds: [{ itemId: original.data.itemId, revisionId: original.revisionId }],
    dailyBudget: { day, requestLimit: 5, requestsUsed: 2 }, discoveredIds: [original.data.itemId], bodyFetchedIds: [original.data.itemId],
    paginationComplete: true, artifactRefs: [ref], newRevisionRefs: [ref], completeScanIds: [original.data.itemId],
  } }] };
  const contentHash = await hashValue(data);
  return { schemaVersion: "1", tenantId: principal.tenantId,
    artifactId: `${await collectionNamespace(principal)}/collection/${encodeURIComponent(roundId)}`, revisionId: contentHash, contentHash,
    kind: "CollectionSnapshot", state: "complete", observedAt: now, provenance: { state: "derived", method: "fixed-target reconciliation" },
    producer: { pluginId: "lms-watch", version: "1.0.0", runId: roundId, release: "synthetic" }, inputRefs: [ref],
    evidenceRefs: [{ ...ref, anchor: { kind: "body" } }], data };
}

test("persistent collection state and committed evidence reconstruct without an in-memory ledger", async () => {
  const objects = new MemoryObjectStore(), first = storeOf(objects), original = await raw();
  assert.deepEqual((await first.load(target, day)).seenIds, []);
  assert.equal((await first.consumeRequest(target, day))?.requestsUsed, 1);
  assert.equal(await first.commitRaw(target, original), true);
  await first.checkpointCursor(target, "next-page");
  const receipt = await snapshot(original);
  await first.saveSnapshot(receipt);
  const reopened = storeOf(objects), state = await reopened.load(target, day);
  assert.equal(state.cursor, "next-page"); assert.equal(state.dailyBudget.requestsUsed, 1);
  assert.deepEqual(state.seenIds, [{ itemId: original.data.itemId, revisionId: original.revisionId }]);
  assert.deepEqual(await new VaultStore(objects).readRevision(original), original);
  assert.deepEqual(await reopened.loadSnapshot(owner.tenantId, receipt.data.roundId), receipt);
  assert.equal(await reopened.commitRaw(target, { ...original, observedAt: "2026-11-30T01:00:00Z" }), false);
});

for (const fault of ["publication", "seen-ledger"] as const) {
  test(`an interrupted ${fault} is reconciled before load exposes the seen ledger`, async () => {
    const objects = new MemoryObjectStore(), original = await raw(), put = objects.putIfMatch.bind(objects);
    let published = false, failed = false;
    objects.putIfMatch = async (key, bytes, expected) => {
      if (!failed && ((fault === "publication" && key.startsWith("head/")) ||
          (fault === "seen-ledger" && published && key.startsWith("collection-state/")))) {
        failed = true; throw new Error("synthetic write interruption");
      }
      const result = await put(key, bytes, expected);
      if (key.startsWith("head/") && result) published = true;
      return result;
    };
    await assert.rejects(storeOf(objects).commitRaw(target, original), /synthetic write interruption/);
    assert.equal(failed, true);
    const reopened = storeOf(objects), state = await reopened.load(target, day);
    assert.deepEqual(state.seenIds, [{ itemId: original.data.itemId, revisionId: original.revisionId }]);
    assert.deepEqual(await new VaultStore(objects).readRevision(original), original);
    assert.equal(await reopened.commitRaw(target, original), false);
    assert.equal((await reopened.load(target, day)).seenIds.length, 1);
  });
}

test("reconciliation cannot overwrite a competing revision with a stale ledger and a newer etag", async () => {
  const objects = new MemoryObjectStore(), first = await raw(), second = await raw(owner, "Updated original", first.revisionId);
  const put = objects.putIfMatch.bind(objects);
  objects.putIfMatch = async (key, bytes, expected) => {
    if (key.startsWith("head/")) throw new Error("synthetic publication interruption");
    return put(key, bytes, expected);
  };
  await assert.rejects(storeOf(objects).commitRaw(target, first), /interruption/);
  let interleave = true;
  objects.putIfMatch = async (key, bytes, expected) => {
    const result = await put(key, bytes, expected);
    if (result && interleave && key.startsWith("collection-state/") && JSON.parse(new TextDecoder().decode(bytes)).pending === null) {
      interleave = false;
      await storeOf(objects).commitRaw(target, second);
    }
    return result;
  };
  await storeOf(objects).checkpointCursor(target, "next-page");
  const state = await storeOf(objects).load(target, day);
  assert.deepEqual(state.seenIds.map(r => r.revisionId), [first.revisionId, second.revisionId]);
  assert.equal(state.cursor, "next-page");
});

test("daily request reservations race through CAS and never reset when an older day is read", async () => {
  const objects = new MemoryObjectStore();
  const reservations = await Promise.all(Array.from({ length: 18 }, () => storeOf(objects).consumeRequest(target, day)));
  assert.equal(reservations.filter(Boolean).length, 5);
  assert.deepEqual(reservations.filter(Boolean).map(row => row!.requestsUsed).sort(), [1, 2, 3, 4, 5]);
  assert.equal(await storeOf(objects).consumeRequest(target, day), null);
  assert.equal((await storeOf(objects).consumeRequest(target, "2026-12-01"))?.requestsUsed, 1);
  assert.equal((await storeOf(objects).load(target, day)).dailyBudget.requestsUsed, 5);
  assert.equal(await storeOf(objects).consumeRequest(target, day), null);
});

test("two legacy owners sharing tenant, source and item IDs retain independent revisions and snapshots", async () => {
  const objects = new MemoryObjectStore(), other = { ...owner, userId: "another-synthetic-student" };
  assert.notEqual(await collectionNamespace(owner), await collectionNamespace(other));
  const first = await raw(), second = await raw(other, "Another student's original");
  await storeOf(objects).commitRaw(target, first); await storeOf(objects, other).commitRaw(target, second);
  const receipt = await snapshot(first); await storeOf(objects).saveSnapshot(receipt);
  assert.equal(await storeOf(objects, other).loadSnapshot(other.tenantId, receipt.data.roundId), null);
  assert.deepEqual((await storeOf(objects, other).load(target, day)).seenIds,
    [{ itemId: second.data.itemId, revisionId: second.revisionId }]);
  await assert.rejects(storeOf(objects, other).commitRaw(target, first), /scope|owner/);
});

test("foreign targets and unknown, orphaned or another owner's snapshot references are refused", async () => {
  const objects = new MemoryObjectStore(), store = storeOf(objects), original = await raw();
  await assert.rejects(store.load({ ...target, tenantId: "foreign" }, day), /scope|target/);
  await assert.rejects(store.load({ ...target, courseKey: "other-course" }, day), /scope|target/);
  await assert.rejects(store.load({ ...target, service: "learningx" }, day), /scope|target/);
  await assert.rejects(store.loadSnapshot("foreign", "round"), /scope|owner/);
  const receipt = await snapshot(original);
  await assert.rejects(store.saveSnapshot(receipt), /reference|committed|ledger/);
  await new VaultStore(objects).putArtifact(original);
  await assert.rejects(store.saveSnapshot(receipt), /reference|committed|ledger/);
  await store.commitRaw(target, original);
  await assert.rejects(store.saveSnapshot({ ...receipt, data: { ...receipt.data, targetCourses: [] } }), /scope|target|snapshot/);
  const other = { ...owner, userId: "another-synthetic-student" }, foreign = await raw(other);
  await storeOf(objects, other).commitRaw(target, foreign);
  await assert.rejects(store.saveSnapshot(await snapshot(foreign)), /scope|reference|owner/);
});

test("revoked work cannot publish a snapshot or advance cursor after a remote write", async () => {
  const objects = new MemoryObjectStore(), original = await raw(), put = objects.putIfMatch.bind(objects);
  let current = true;
  const store = new PersistentCollectionStore(objects, owner, [target], { ...options, current: async () => current });
  objects.putIfMatch = async (key, bytes, expected) => {
    const result = await put(key, bytes, expected);
    if (key.startsWith("head/") && result) current = false;
    return result;
  };
  await assert.rejects(store.commitRaw(target, original), /authority|current/);
  await assert.rejects(store.checkpointCursor(target, "must-not-advance"), /authority|current/);
  await assert.rejects(store.saveSnapshot(await snapshot(original)), /authority|current/);
  assert.equal(await new VaultStore(objects).readHead(owner.tenantId, (await snapshot(original)).artifactId), null);
  current = true; objects.putIfMatch = put;
  assert.equal((await storeOf(objects).load(target, day)).cursor, null);
});

test("a valid owner reference cannot be attributed to another course or invented seen entry", async () => {
  const objects = new MemoryObjectStore(), otherTarget = { ...target, courseKey: "2026-2/course/02", sourceId: "canvas/other" };
  const store = new PersistentCollectionStore(objects, owner, [target, otherTarget], options);
  const original = await raw(), other = { ...original, courseKey: otherTarget.courseKey,
    artifactId: `${await collectionNamespace(owner)}/raw/${encodeURIComponent(otherTarget.sourceId)}/${encodeURIComponent(original.data.itemId)}`,
    data: { ...original.data, courseKey: otherTarget.courseKey, sourceId: otherTarget.sourceId } };
  await store.commitRaw(target, original); await store.commitRaw(otherTarget, other);
  const receipt = await snapshot(original), firstResult = receipt.data.results[0]!;
  const data: CollectionSnapshot = { ...receipt.data, targetCourses: [target, otherTarget], results: [
    { ...firstResult, snapshot: { ...firstResult.snapshot, artifactRefs: [artifactRef(other)], newRevisionRefs: [] } },
    { ...firstResult, target: otherTarget, snapshot: { ...firstResult.snapshot,
      artifactRefs: [artifactRef(other)], newRevisionRefs: [artifactRef(other)] } },
  ] };
  const save = async (value: CollectionSnapshot) => {
    const contentHash = await hashValue(value);
    return store.saveSnapshot({ ...receipt, data: value, contentHash, revisionId: contentHash,
      inputRefs: [artifactRef(original), artifactRef(other)], evidenceRefs: [] });
  };
  await assert.rejects(save(data), /course|target|scope/);
  const corrected = { ...data, results: [firstResult, data.results[1]!] };
  await save(corrected);
  const invented = { ...corrected, roundId: "invented-seen", results: [
    { ...firstResult, snapshot: { ...firstResult.snapshot, seenIds: [{ itemId: "invented", revisionId: "unknown" }] } }, data.results[1]!,
  ] };
  const contentHash = await hashValue(invented);
  await assert.rejects(store.saveSnapshot({ ...receipt, data: invented, contentHash, revisionId: contentHash,
    artifactId: `${await collectionNamespace(owner)}/collection/invented-seen` }), /seen|ledger/);
});

test("snapshot publication resumes its immutable intent after reconstruction", async () => {
  const objects = new MemoryObjectStore(), store = storeOf(objects), original = await raw();
  await store.commitRaw(target, original);
  const receipt = await snapshot(original), put = objects.putIfMatch.bind(objects);
  let failed = false;
  objects.putIfMatch = async (key, bytes, expected) => {
    if (!failed && key.startsWith("head/")) { failed = true; throw new Error("synthetic snapshot interruption"); }
    return put(key, bytes, expected);
  };
  await assert.rejects(store.saveSnapshot(receipt), /snapshot interruption/);
  assert.deepEqual(await storeOf(objects).loadSnapshot(owner.tenantId, receipt.data.roundId), receipt);
});

test("an interrupted round recovers actual committed refs and resumes its checkpoint through fanout", async () => {
  const objects = new MemoryObjectStore(), first = storeOf(objects), original = await raw();
  await first.consumeRequest(target, day); await first.consumeRequest(target, day);
  await first.commitRaw(target, original); await first.checkpointCursor(target, "second-page");
  const reopened = storeOf(objects);
  const recovered = await reopened.recoverSnapshot("interrupted", () => "2026-12-01T00:00:00Z", "synthetic-release");
  assert.equal(recovered.data.status, "partial");
  assert.equal(recovered.provenance.state, "derived");
  const result = recovered.data.results[0]!;
  assert.equal(result.status, "failed"); assert.equal(result.snapshot.cursor, "second-page");
  assert.equal(result.snapshot.dailyBudget?.day, day); assert.equal(result.snapshot.dailyBudget.requestsUsed, 2);
  assert.deepEqual(result.snapshot.artifactRefs, [artifactRef(original)]);
  assert.deepEqual(result.snapshot.bodyFetchedIds, []); assert.deepEqual(result.snapshot.discoveredIds, []);
  assert.deepEqual(result.snapshot.newRevisionRefs, []); assert.equal(result.snapshot.completeScanIds, null);
  assert.equal(result.snapshot.paginationComplete, false);
  assert.deepEqual(await storeOf(objects).recoverSnapshot("interrupted", () => now, "later-release"), recovered);
  const namespace = await collectionNamespace(owner), reads: (string | null)[] = [];
  const deps = { store: storeOf(objects), now: () => now, release: "synthetic-release", policy: DEFAULT_FANOUT_POLICY,
    artifactNamespace: namespace, source: {
      async list(_target: CourseTarget, cursor: string | null) {
        reads.push(cursor); return { items: [{ ...original.data, itemId: "notice/2" }], nextCursor: null };
      },
      async body() { return { ...original.data, itemId: "notice/2", body: "Second page original" }; },
    } };
  const retried = await fanoutAction(deps).execute({ tenantId: owner.tenantId, userId: owner.userId,
    roundId: "retry", previousRoundId: "interrupted", mode: "retry-failed", day, targetCourses: [target] });
  assert.equal(retried.snapshot.data.status, "collected");
  assert.deepEqual(reads, ["second-page"]);
  assert.equal(retried.snapshot.data.results[0]!.snapshot.artifactRefs.length, 2);
  assert.equal(retried.snapshot.data.results[0]!.snapshot.completeScanIds, null);
});

test("recovery before any source read records failure without inventing originals", async () => {
  const objects = new MemoryObjectStore();
  const recovered = await storeOf(objects).recoverSnapshot("empty-interruption", () => now, "synthetic-release");
  assert.equal(recovered.data.status, "failed"); assert.equal(recovered.state, "failed");
  assert.deepEqual(recovered.inputRefs, []); assert.deepEqual(recovered.evidenceRefs, []);
  assert.deepEqual(recovered.data.results[0]!.snapshot.artifactRefs, []);
  assert.deepEqual(await objects.list("memory/"), []);
});
