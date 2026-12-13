import test from "node:test";
import assert from "node:assert/strict";
import { hashValue, revisionIdOf } from "../packages/core/src/collection.js";
import type { EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type {
  LearnerDeletionRecord, LearnerEntry, LearnerEntryData,
} from "../packages/contracts/src/learner-memory.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { LearnerMemoryProjection } from "../packages/vault/src/learner-memory/projection.js";
import { LearnerMemoryStore, type LearnerEntryDraft } from "../packages/vault/src/learner-memory/store.js";

// Synthetic fixtures only — no real tenant, user, or course identifiers.
const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";
const USER = "user-1";
const CONFIRMED_AT = "2026-11-29T02:00:00Z";

const advancingClock = (): (() => string) => {
  let at = Date.now();
  return () => new Date(at += 1000).toISOString();
};

const data = (over: Partial<LearnerEntryData> = {}): LearnerEntryData => ({
  entryKind: "preference", scope: { kind: "user" },
  statement: "Show a worked example before the definition.",
  epistemicState: "self_report", lifecycle: "proposed", confirmation: null,
  validFrom: null, validUntil: null, evidenceWindow: null,
  supersedes: [], contradictedBy: [], alternatives: [], sourceStatus: "not_applicable",
  ...over,
});

const draftOf = async (
  d: LearnerEntryData, over: Partial<LearnerEntryDraft> = {},
): Promise<LearnerEntryDraft> => ({
  tenantId: TENANT_A, artifactId: "entry-1", schemaVersion: "1", kind: "learner-entry",
  contentHash: await hashValue(d),
  provenance: { state: "derived", method: "agent-draft" }, state: "complete",
  producer: { pluginId: "memory-broker", version: "1", runId: "run-1", release: "test" },
  inputRefs: [], evidenceRefs: [], data: d, ...over,
});

// A confirmed revision binds the candidate's content hash: the confirmation
// record names the revision the publish will mint from (parent, hash).
const confirmedDraftOf = async (
  candidate: LearnerEntryData, parentRevisionId: string | null,
  over: Partial<LearnerEntryDraft> = {},
): Promise<LearnerEntryDraft> => {
  const contentHash = await hashValue(candidate);
  const revisionId = await revisionIdOf(parentRevisionId, contentHash);
  return {
    tenantId: TENANT_A, artifactId: "entry-1", schemaVersion: "1", kind: "learner-entry",
    contentHash,
    provenance: { state: "user-confirmed", userId: USER, confirmedAt: CONFIRMED_AT },
    state: "complete",
    producer: { pluginId: "memory-broker", version: "1", runId: "run-1", release: "test" },
    inputRefs: [], evidenceRefs: [],
    data: {
      ...candidate, lifecycle: "confirmed",
      confirmation: { userId: USER, revisionId, contentHash, confirmedAt: CONFIRMED_AT },
    },
    ...over,
  };
};

const failingOnce = (inner: ObjectStorePort, prefix: string, message: string): ObjectStorePort => {
  let armed = true;
  return {
    get: key => inner.get(key), put: (key, body) => inner.put(key, body), list: p => inner.list(p), delete: key => inner.delete(key),
    putIfMatch: async (key, body, expected) => {
      if (armed && key.startsWith(prefix)) { armed = false; throw new Error(message); }
      return inner.putIfMatch(key, body, expected);
    },
  };
};

const setup = (objects: ObjectStorePort = new MemoryObjectStore()) => {
  const vault = new VaultStore(objects);
  const { sql, close } = nodeSqlitePort();
  const projection = new LearnerMemoryProjection(sql);
  const store = new LearnerMemoryStore(vault, objects, projection);
  return { vault, sql, close, projection, store, now: advancingClock() };
};

test("publishing a proposed entry commits it through the head protocol and projects it", async () => {
  const { store, projection, now, close } = setup();
  const d = data();
  const published = await store.publishEntry(await draftOf(d), now);
  assert.equal(published.status, "committed");
  assert.equal(published.ref.revisionId, await revisionIdOf(null, await hashValue(d)));

  const current = await store.readCurrentEntry(TENANT_A, "entry-1");
  assert.equal(current?.revisionId, published.ref.revisionId);
  assert.deepEqual(current?.data, d);

  const row = projection.readEntry(TENANT_A, "entry-1");
  assert.equal(row?.revisionId, published.ref.revisionId);
  assert.equal(row?.lifecycle, "proposed");
  assert.equal(row?.entryKind, "preference");
  assert.equal(row?.scopeKind, "user");
  assert.equal(row?.headSequence, 0);
  const revisions = projection.listRevisions(TENANT_A, "entry-1");
  assert.equal(revisions.length, 1);
  assert.equal(revisions[0]?.parentRevisionId, null);
  close();
});

test("deletion erases every learner revision and orphan, and preserves adjacent artifacts and tenants", async t => {
  const objects = new MemoryObjectStore();
  const { vault, store, projection, now, close } = setup(objects);
  t.after(close);
  const draft = await draftOf(data());
  const first = await store.publishEntry(draft, now);
  const changed = await draftOf(data({ statement: "Revised text." }));
  const second = await store.publishEntry(changed, now);
  await vault.putArtifact({ ...draft, revisionId: "orphan", observedAt: now() });
  await store.publishEntry({ ...draft, artifactId: "entry-10" }, now);
  await store.publishEntry({ ...draft, tenantId: TENANT_B }, now);
  const source = { ...draft, artifactId: "source", kind: "lecture", revisionId: "r1", observedAt: now() };
  await vault.putArtifact(source);
  await vault.commitHead(source, null);
  const record: LearnerDeletionRecord = { tenantId: TENANT_A, operationId: "erase-1", entryId: "entry-1",
    recordedAt: now(), status: "pending", includeEpisodes: false };
  let sweeps = 0;
  const cleanup = async () => {
    assert.equal(await store.readCurrentEntry(TENANT_A, "entry-1"), null);
    assert.ok(await store.deletionFor(TENANT_A, "entry-1"));
    sweeps++;
  };
  const result = await store.eraseEntry(record, cleanup);
  assert.equal(result.status, "complete");
  assert.equal(sweeps, 1);
  assert.equal(await vault.readRevision(first.ref), null);
  assert.equal(await vault.readRevision(second.ref), null);
  assert.deepEqual(await objects.list("obj/tenant-a/entry-1/"), []);
  assert.deepEqual(await objects.list("manifest/tenant-a/entry-1/"), []);
  assert.deepEqual(projection.listRevisions(TENANT_A, "entry-1"), []);
  assert.ok(await store.readCurrentEntry(TENANT_A, "entry-10"));
  assert.ok(await store.readCurrentEntry(TENANT_B, "entry-1"));
  assert.deepEqual(await vault.readHead(TENANT_A, "source"), source);
  await assert.rejects(store.eraseEntry({ ...record, operationId: "bad", entryId: "source" }, cleanup));
  assert.equal(await store.deletionFor(TENANT_A, "source"), null);
});

test("a restored application copy is removed again even if its authoritative tombstone was already complete", async t => {
  const objects = new MemoryObjectStore();
  const { store, projection, now, close } = setup(objects);
  t.after(close);
  const first = await store.publishEntry(await draftOf(data()), now);
  const committed = (await store.readCurrentEntry(TENANT_A, "entry-1"))!;
  const record: LearnerDeletionRecord = { tenantId: TENANT_A, operationId: "erase-1", entryId: "entry-1",
    recordedAt: now(), status: "pending", includeEpisodes: false };
  const copies = new Set([first.ref.artifactId]);
  await assert.rejects(store.eraseEntry(record, async () => { throw new Error("copy unreachable"); }), /copy unreachable/);
  assert.equal((await store.deletionFor(TENANT_A, "entry-1"))?.status, "pending");
  await store.reconcileDeletions(TENANT_A, async r => { copies.delete(r.entryId); });
  assert.equal((await store.deletionFor(TENANT_A, "entry-1"))?.status, "complete");
  projection.applyHead(committed, 0, null);
  copies.add(first.ref.artifactId);
  await store.reconcileDeletions(TENANT_A, async r => { copies.delete(r.entryId); });
  assert.deepEqual([...copies], []);
  assert.equal(projection.readEntry(TENANT_A, "entry-1"), null);
  assert.equal(await store.readCurrentEntry(TENANT_A, "entry-1"), null);
});

test("a paused revision write cannot restore erased bytes after a second store completes deletion", async t => {
  const objects = new MemoryObjectStore(), a = setup(objects), b = setup(objects);
  t.after(a.close); t.after(b.close);
  await a.store.publishEntry(await draftOf(data()), a.now);
  let pause!: () => void, resume!: () => void;
  const started = new Promise<void>(resolve => { pause = resolve; });
  const gate = new Promise<void>(resolve => { resume = resolve; });
  const put = objects.putIfMatch.bind(objects);
  objects.putIfMatch = async (...args) => {
    if (args[0].startsWith("obj/")) { objects.putIfMatch = put; pause(); await gate; }
    return put(...args);
  };
  const pending = a.store.publishEntry(await draftOf(data({ statement: "Late private edit." })), a.now);
  await started;
  try {
    const result = await b.store.eraseEntry({ tenantId: TENANT_A, entryId: "entry-1", operationId: "forget",
      recordedAt: b.now(), includeEpisodes: false, status: "pending" }, async () => {});
    assert.equal(result.status, "complete");
  } finally { resume(); await pending.catch(() => {}); }
  assert.equal(await a.vault.readHead(TENANT_A, "entry-1"), null);
  assert.deepEqual(await a.vault.listHeads(TENANT_A), []);
  for (const key of await objects.list("obj/tenant-a/entry-1/"))
    assert.equal((await objects.get(key))?.body.length, 0);
});

test("legacy records replay by fields, and a corrupt restore cannot erase another tenant", async t => {
  const objects = new MemoryObjectStore(), { store, now, close } = setup(objects);
  t.after(close);
  const record: LearnerDeletionRecord = { tenantId: TENANT_A, entryId: "entry-1", operationId: "forget",
    status: "pending", recordedAt: now(), includeEpisodes: false };
  const key = "memory/tenant-a/deletions/forget.json";
  await objects.put(key, new TextEncoder().encode(JSON.stringify(record)));
  await store.recordDeletion(record);
  await objects.put(key, new TextEncoder().encode(JSON.stringify({ ...record, tenantId: TENANT_B })));
  await store.publishEntry(await draftOf(data(), { tenantId: TENANT_B }), now);
  await assert.rejects(store.reconcileDeletions(TENANT_A, async () => {}), /invalid deletion record/);
  assert.ok(await store.readCurrentEntry(TENANT_B, "entry-1"));
});

test("replaying a publication after a lost response returns the committed revision, no second revision", async () => {
  const { store, vault, projection, now, close } = setup();
  const d = data();
  const first = await store.publishEntry(await draftOf(d), now);
  const replayDraft = await draftOf(d, {
    producer: { pluginId: "memory-broker", version: "1", runId: "run-2", release: "test" },
  });
  const second = await store.publishEntry(replayDraft, now);
  assert.equal(second.status, "already-committed");
  assert.deepEqual(second.ref, first.ref);
  assert.equal((await vault.readHeadEntry(TENANT_A, "entry-1"))?.sequence, 0);
  assert.equal(projection.listRevisions(TENANT_A, "entry-1").length, 1);
  close();
});

test("an attempt stored but not committed is finished by the retry as one reachable revision", async () => {
  const objects = failingOnce(new MemoryObjectStore(), "head/", "head write lost");
  const { store, vault, now, close } = setup(objects);
  const d = data();
  const firstDraft = await draftOf(d);
  await assert.rejects(() => store.publishEntry(firstDraft, now), /head write lost/);
  // Nothing is active yet: the stored object is an orphan until the head commits.
  assert.equal(await store.readCurrentEntry(TENANT_A, "entry-1"), null);

  const retried = await store.publishEntry(await draftOf(d), now);
  assert.equal(retried.status, "committed");
  assert.equal((await vault.readHeadEntry(TENANT_A, "entry-1"))?.sequence, 0);
  assert.deepEqual((await vault.readRevision(retried.ref))?.data, d);
  assert.equal((await store.listCurrentEntries(TENANT_A)).length, 1);
  close();
});

test("confirmation commits the candidate revision: the confirmed revision validates and projects", async () => {
  const { store, projection, now, close } = setup();
  const candidate = data();
  const proposed = await store.publishEntry(await draftOf(candidate), now);
  const confirmed = await store.publishEntry(
    await confirmedDraftOf(candidate, proposed.ref.revisionId), now);
  assert.equal(confirmed.status, "committed");

  const current = await store.readCurrentEntry(TENANT_A, "entry-1");
  assert.equal(current?.data.lifecycle, "confirmed");
  assert.equal(current?.data.confirmation?.revisionId, confirmed.ref.revisionId);
  assert.equal(current?.data.confirmation?.contentHash, current?.contentHash);
  assert.equal(projection.readEntry(TENANT_A, "entry-1")?.lifecycle, "confirmed");
  const revisions = projection.listRevisions(TENANT_A, "entry-1");
  assert.equal(revisions.length, 2);
  assert.equal(revisions[1]?.parentRevisionId, proposed.ref.revisionId);
  assert.equal(revisions[1]?.sequence, 1);
  close();
});

test("a confirmation bound to another revision is stale: refused, and the head does not move", async () => {
  const { store, vault, now, close } = setup();
  const candidate = data();
  const proposed = await store.publishEntry(await draftOf(candidate), now);
  const stale = await confirmedDraftOf(candidate, proposed.ref.revisionId);
  stale.data = {
    ...stale.data,
    confirmation: { userId: USER, revisionId: "rev-bogus", contentHash: "hash-bogus", confirmedAt: CONFIRMED_AT },
  };
  await assert.rejects(() => store.publishEntry(stale, now), /stale/);
  const head = await vault.readHeadEntry(TENANT_A, "entry-1");
  assert.equal(head?.sequence, 0);
  assert.equal(head?.artifact.revisionId, proposed.ref.revisionId);
  close();
});

test("lifecycle transitions follow the MY01 table", async () => {
  const { store, now, close } = setup();
  await store.publishEntry(await draftOf(data()), now);
  // proposed -> superseded is not an allowed transition.
  const supersedeDraft = await draftOf(data({ lifecycle: "superseded" }));
  await assert.rejects(
    () => store.publishEntry(supersedeDraft, now),
    /illegal learner lifecycle transition/,
  );
  // proposed -> archived is allowed.
  const archived = await store.publishEntry(await draftOf(data({ lifecycle: "archived" })), now);
  assert.equal(archived.status, "committed");
  assert.equal((await store.readCurrentEntry(TENANT_A, "entry-1"))?.data.lifecycle, "archived");
  close();
});

test("cross-tenant references are refused, and tenants cannot read each other's entries", async () => {
  const { store, projection, now, close } = setup();
  const foreign: EvidenceRef = {
    tenantId: TENANT_B, artifactId: "lec-13", revisionId: "rev-lec-13", anchor: { kind: "body" },
  };
  const foreignDraft = await draftOf(data(), { evidenceRefs: [foreign] });
  await assert.rejects(() => store.publishEntry(foreignDraft, now), /cross-tenant/);
  assert.equal(await store.readCurrentEntry(TENANT_A, "entry-1"), null);

  await store.publishEntry(await draftOf(data()), now);
  await store.publishEntry(await draftOf(
    data({ statement: "Tenant B's own note." }), { tenantId: TENANT_B },
  ), now);
  assert.equal(
    (await store.readCurrentEntry(TENANT_A, "entry-1"))?.data.statement,
    "Show a worked example before the definition.",
  );
  assert.equal(
    (await store.readCurrentEntry(TENANT_B, "entry-1"))?.data.statement, "Tenant B's own note.",
  );
  assert.equal((await store.listCurrentEntries(TENANT_A)).length, 1);
  assert.equal((await store.listCurrentEntries(TENANT_B)).length, 1);
  assert.notEqual(
    projection.readEntry(TENANT_A, "entry-1")?.contentHash,
    projection.readEntry(TENANT_B, "entry-1")?.contentHash,
  );
  close();
});

test("an uncommitted object is never active learner state", async () => {
  const { store, vault, projection, close } = setup();
  const d = data();
  const orphan: LearnerEntry = {
    ...(await draftOf(d)), revisionId: "rev-orphan", observedAt: "2026-11-29T00:00:00Z",
  };
  await vault.putArtifact(orphan);
  assert.equal(await store.readCurrentEntry(TENANT_A, "entry-1"), null);
  assert.deepEqual(await store.listCurrentEntries(TENANT_A), []);
  await projection.rebuild(vault, TENANT_A, new Set());
  assert.equal(projection.readEntry(TENANT_A, "entry-1"), null);
  close();
});

test("a deletion record refuses retrieval, blocks resurrection, and clears the projection", async () => {
  const { store, projection, now, close } = setup();
  await store.publishEntry(await draftOf(data()), now);
  assert.ok(projection.readEntry(TENANT_A, "entry-1"));

  const record: LearnerDeletionRecord = {
    operationId: "op-del-1", tenantId: TENANT_A, entryId: "entry-1",
    recordedAt: "2026-11-29T03:00:00Z", status: "pending", includeEpisodes: false,
  };
  await store.recordDeletion(record);
  // Pending included: a crash mid-deletion still refuses retrieval.
  assert.equal(await store.readCurrentEntry(TENANT_A, "entry-1"), null);
  assert.deepEqual(await store.listCurrentEntries(TENANT_A), []);
  assert.equal(projection.readEntry(TENANT_A, "entry-1"), null);
  assert.deepEqual(projection.listRevisions(TENANT_A, "entry-1"), []);
  const resurrectDraft = await draftOf(data());
  await assert.rejects(() => store.publishEntry(resurrectDraft, now), /deleted/);

  // The same record again is an idempotent replay; a different record under
  // the same operation id fails; pending -> complete is the one update.
  await store.recordDeletion(record);
  await assert.rejects(
    () => store.recordDeletion({ ...record, entryId: "entry-2" }), /different content/,
  );
  await store.recordDeletion({ ...record, status: "complete", recordedAt: "2026-11-29T03:05:00Z" });
  const deletions = await store.listDeletions(TENANT_A);
  assert.equal(deletions.length, 1);
  assert.equal(deletions[0]?.status, "complete");
  close();
});

test("rebuild restores the projection from committed heads and excludes deleted entries", async () => {
  const objects = new MemoryObjectStore();
  const { store, vault, now, close } = setup(objects);
  await store.publishEntry(await draftOf(data(), { artifactId: "entry-1" }), now);
  await store.publishEntry(await draftOf(
    data({ statement: "Second entry." }), { artifactId: "entry-2" },
  ), now);
  await store.recordDeletion({
    operationId: "op-del-2", tenantId: TENANT_A, entryId: "entry-2",
    recordedAt: "2026-11-29T03:00:00Z", status: "complete", includeEpisodes: false,
  });

  const { sql, close: close2 } = nodeSqlitePort();
  const rebuilt = new LearnerMemoryProjection(sql);
  const deleted = new Set((await store.listDeletions(TENANT_A)).map(d => d.entryId));
  await rebuilt.rebuild(vault, TENANT_A, deleted);
  assert.equal(rebuilt.readEntry(TENANT_A, "entry-1")?.lifecycle, "proposed");
  assert.equal(rebuilt.readEntry(TENANT_A, "entry-2"), null);
  close();
  close2();
});
