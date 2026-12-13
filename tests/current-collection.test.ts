import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot } from "../packages/contracts/src/collection.js";
import { CollectionError, hashValue } from "../packages/core/src/collection.js";
import { collectionNamespace } from "../packages/vault/src/collection-store.js";
import { readCurrentCollection } from "../packages/vault/src/current-collection.js";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { handleStudentCollection } from "../workers/collector/src/student-collection.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const decode = (body: Uint8Array): Record<string, unknown> => JSON.parse(new TextDecoder().decode(body));

async function collected(t: TestContext, partial = false) {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  if (partial) f.faults.set("synthetic-source-102", "unavailable");
  const response = await f.request("/api/student/collect", cookie, {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.collection.result.status, partial ? "partial" : "collected");
  const namespace = await collectionNamespace(owner);
  const runsKey = `student-collection-runs/${encodeURIComponent(owner.tenantId)}/${namespace}`;
  const snapshot = await f.vault.readHead(owner.tenantId, body.collection.result.snapshotRef.artifactId) as Artifact<CollectionSnapshot>;
  assert.ok(snapshot);
  const ledgerKey = `collection-state/${encodeURIComponent(owner.tenantId)}/${namespace}/snapshot/${encodeURIComponent(snapshot.data.roundId)}`;
  return { ...f, cookie, owner, namespace, runsKey, ledgerKey, snapshot, receipt: body.collection.result };
}

for (const partial of [false, true]) {
  test(`current collection reads the actual producer's ${partial ? "partial" : "complete"} committed receipt`, async t => {
    const f = await collected(t, partial);
    const result = await readCurrentCollection(f.objects, f.vault, f.owner);
    assert.ok(result);
    assert.equal(result.sequence, f.receipt.sequence);
    const row = await f.objects.get(f.runsKey); assert.ok(row);
    assert.equal(result.version, row.etag);
    assert.equal(result.generation, (decode(row.body).last as { generation: number }).generation);
    assert.deepEqual(artifactRef(result.snapshot), f.receipt.snapshotRef);
    assert.equal(result.snapshot.data.status, partial ? "partial" : "collected");
    f.reopen();
    assert.deepEqual(await readCurrentCollection(f.objects, f.vault, f.owner), result);
  });
}

test("a producer-authorized generation 0 receipt remains a valid current collection", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const authority = { ...owner, generation: 0, sessionDigest: "0".repeat(64) };
  const response = await handleStudentCollection(new Request("https://collector.synthetic.invalid/student/collect", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(authority),
  }), { ...f.collectorEnv, OBJECTS: f.objects, STUDENT_COLLECTION_AUTHORITY: {
    async current(input) { return input.tenantId === owner.tenantId && input.userId === owner.userId
      && input.generation === 0 && input.sessionDigest === authority.sessionDigest; },
  } });
  assert.equal(response.status, 200);
  const outcome = await response.json(); assert.equal(outcome.ok, true);
  const result = await readCurrentCollection(f.objects, f.vault, owner);
  assert.ok(result);
  assert.equal(result.generation, 0);
  assert.deepEqual(artifactRef(result.snapshot), outcome.result.snapshotRef);
});

test("a changed source retry preserves historical refs and the producer's complete seen revision chain", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const original = f.collectorEnv.STUDENT_COLLECTION_SOURCE!;
  let phase = 0;
  f.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await original.open(owner); if (!source) return null;
    return { ...source, source: {
      async list(target, cursor) {
        const page = await source.source.list(target, cursor);
        return target.sourceId === "synthetic-source-101" ? { ...page,
          items: [...page.items, { ...page.items[0]!, itemId: "notice-2" }] } : page;
      },
      async body(target, header) {
        if (target.sourceId === "synthetic-source-101" && header.itemId === "notice-2" && phase === 0)
          throw new CollectionError("source_unavailable");
        const raw = await source.source.body(target, header);
        return { ...raw, body: raw.body + ` synthetic phase ${phase}` };
      },
    } };
  } };
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const first = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(first.collection.result.status, "partial");
  const before = await readCurrentCollection(f.objects, f.vault, owner); assert.ok(before);
  const priorRef = before.snapshot.data.results[0]!.snapshot.artifactRefs[0]!;
  phase = 1;
  const second = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(second.collection.result.status, "collected");
  const after = await readCurrentCollection(f.objects, f.vault, owner); assert.ok(after);
  const course = after.snapshot.data.results[0]!.snapshot;
  const history = course.seenIds.filter(entry => entry.itemId === "notice-1");
  assert.equal(history.length, 2);
  assert.equal(history[0]!.revisionId, priorRef.revisionId);
  assert.notEqual(history[1]!.revisionId, priorRef.revisionId);
  assert.ok(course.artifactRefs.some(ref => ref.revisionId === priorRef.revisionId));
  assert.ok(course.artifactRefs.some(ref => ref.revisionId === history[1]!.revisionId));
  assert.deepEqual(artifactRef(after.snapshot), second.collection.result.snapshotRef);
});

test("a different owner cannot borrow a completed receipt, including in a shared tenant", async t => {
  const f = await collected(t);
  for (const peer of [{ ...f.owner, userId: "synthetic-peer" }, { ...f.owner, tenantId: "app-peer" }]) {
    assert.equal(await readCurrentCollection(f.objects, f.vault, peer), null);
    const peerNamespace = await collectionNamespace(peer);
    const stored = await f.objects.get(f.runsKey); assert.ok(stored);
    await f.objects.put(`student-collection-runs/${encodeURIComponent(peer.tenantId)}/${peerNamespace}`, stored.body);
    assert.equal(await readCurrentCollection(f.objects, f.vault, peer), null);
  }
});

test("an actual subsequent running round hides the previous receipt until completion", { timeout: 30_000 }, async t => {
  const f = await collected(t, true);
  f.faults.clear();
  let entered!: () => void, release!: () => void;
  const enteredPromise = new Promise<void>(resolve => { entered = resolve; });
  const releasePromise = new Promise<void>(resolve => { release = resolve; });
  t.after(() => release());
  f.blockBody(async () => { entered(); await releasePromise; });
  const running = f.request("/api/student/collect", f.cookie, {});
  await enteredPromise;
  assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
  release();
  assert.equal((await running).status, 200);
  const next = await readCurrentCollection(f.objects, f.vault, f.owner);
  assert.ok(next);
  assert.equal(next.snapshot.data.status, "collected");
  assert.ok(next.sequence > f.receipt.sequence);
});

test("untrusted, recoverable, active and target-mismatched run records fail closed", async t => {
  const f = await collected(t), saved = (await f.objects.get(f.runsKey))!;
  const original = decode(saved.body);
  const last = original.last as Record<string, unknown>;
  for (const row of [
    { ...original, sequence: -1 },
    { ...original, sequence: Number(last.sequence) + 1 },
    { ...original, last: { ...last, generation: -1 } },
    { ...original, last: { ...last, recoverable: true } },
    { ...original, last: { ...last, targets: [] } },
    { ...original, active: { interrupted: true } },
    { ...original, active: {} },
    { ...original, owner: { ...f.owner, userId: "synthetic-peer" } },
  ]) {
    await f.objects.put(f.runsKey, encode(row));
    assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
  }
  await f.objects.put(f.runsKey, new TextEncoder().encode("{invalid"));
  assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
  await f.objects.put(f.runsKey, new Uint8Array(128 * 1024));
  assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
});

test("publication ledger must belong to the owner, be settled and name the exact current snapshot", async t => {
  const f = await collected(t), original = decode((await f.objects.get(f.ledgerKey))!.body);
  for (const row of [
    { ...original, latest: "other-revision" },
    { ...original, pending: { artifact: f.snapshot } },
    { ...original, owner: { ...f.owner, userId: "synthetic-peer" } },
    { ...original, roundId: "other-round" },
  ]) {
    await f.objects.put(f.ledgerKey, encode(row));
    assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
  }
  await f.objects.delete(f.ledgerKey);
  assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
});

test("same-round replacement heads and uncommitted snapshots cannot masquerade as the receipt", async t => {
  const f = await collected(t), changed = structuredClone(f.snapshot);
  changed.data.previousRoundId = "synthetic-change";
  changed.revisionId = changed.contentHash = await hashValue(changed.data);
  await f.vault.putArtifact(changed);
  // An orphan is not consulted, even if the publication ledger points at it.
  const ledger = decode((await f.objects.get(f.ledgerKey))!.body);
  await f.objects.put(f.ledgerKey, encode({ ...ledger, latest: changed.revisionId }));
  assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
  await f.objects.put(f.ledgerKey, encode(ledger));
  await f.vault.commitHead(changed, f.snapshot.revisionId);
  assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
});

test("course result and envelope refs cannot escape the producer's course and owner namespace", async t => {
  const f = await collected(t);
  let parent = f.snapshot.revisionId;
  for (const mutate of [
    (snapshot: Artifact<CollectionSnapshot>) => { snapshot.data.results[0]!.snapshot.artifactRefs[0]!.artifactId = `${f.namespace}/raw/other-source/notice-1`; },
    (snapshot: Artifact<CollectionSnapshot>) => { snapshot.inputRefs[0]!.tenantId = "app-peer"; },
    (snapshot: Artifact<CollectionSnapshot>) => { snapshot.data.results[0]!.target.sourceId = "other-source"; },
    (snapshot: Artifact<CollectionSnapshot>) => { snapshot.evidenceRefs[0]!.revisionId = "unlisted-revision"; },
  ]) {
    const changed = structuredClone(f.snapshot); mutate(changed);
    // Each envelope gets distinct data and therefore its own immutable revision.
    changed.data.previousRoundId = crypto.randomUUID();
    changed.revisionId = changed.contentHash = await hashValue(changed.data);
    await f.vault.putArtifact(changed); await f.vault.commitHead(changed, parent); parent = changed.revisionId;
    await f.objects.put(f.ledgerKey, encode({ owner: f.owner, roundId: changed.data.roundId, latest: changed.revisionId, pending: null }));
    assert.equal(await readCurrentCollection(f.objects, f.vault, f.owner), null);
  }
});

for (const boundary of ["runs", "ledger", "head"] as const) {
  test(`a ${boundary} change during readback discards the stale result`, async t => {
    const f = await collected(t);
    const headKey = `head/${encodeURIComponent(f.owner.tenantId)}/${encodeURIComponent(f.snapshot.artifactId)}`;
    const watched = boundary === "runs" ? f.runsKey : boundary === "ledger" ? f.ledgerKey : headKey;
    let reads = 0;
    const objects: ObjectStorePort = { ...f.objects, async get(key) {
      if (key === watched && ++reads === 2) {
        if (boundary === "head") await f.objects.put(key, new TextEncoder().encode("new-head"));
        else {
          const row = decode((await f.objects.get(key))!.body);
          await f.objects.put(key, encode({ ...row, [boundary === "runs" ? "sequence" : "latest"]: "changed" }));
        }
      }
      return f.objects.get(key);
    } };
    assert.equal(await readCurrentCollection(objects, new VaultStore(objects), f.owner), null);
  });
}

test("readback uses at most eight object reads with no listing or historical traversal", async t => {
  const f = await collected(t); let reads = 0;
  const objects: ObjectStorePort = { ...f.objects, async get(key) {
    assert.ok(++reads <= 8); return f.objects.get(key);
  }, async list() { throw new Error("listing forbidden"); }, async listPage() { throw new Error("listing forbidden"); } };
  assert.ok(await readCurrentCollection(objects, new VaultStore(objects), f.owner));
  assert.equal(reads, 8);
});

test("missing state, invalid owners and storage errors expose no private failure payload", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  assert.equal(await readCurrentCollection(f.objects, f.vault, { tenantId: "app-missing", userId: "missing" }), null);
  assert.equal(await readCurrentCollection(f.objects, f.vault, { tenantId: " ", userId: "missing" }), null);
  const objects = { ...f.objects, async get() { throw new Error("SYNTHETIC_PRIVATE_STORAGE_CANARY"); } };
  assert.equal(await readCurrentCollection(objects, new VaultStore(objects), { tenantId: "app-missing", userId: "missing" }), null);
});
