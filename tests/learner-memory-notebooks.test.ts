import test from "node:test";
import assert from "node:assert/strict";
import { hashValue } from "../packages/core/src/collection.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { NotebookSourceSet } from "../packages/contracts/src/learner-memory.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { ArtifactProjection } from "../packages/vault/src/sqlite-projection.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import {
  NotebookSourceSetRepository, type NotebookSourceSetDraft,
} from "../packages/vault/src/learner-memory/notebooks.js";

// Synthetic fixtures only — no real tenant, user, or course identifiers.
const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";
const NOTEBOOK = "notebook-1";
const owner = { tenantId: TENANT_A, userId: "first" };
const fixtureAccess = { async canRead() { return true; } };

const ref = (artifactId: string, revisionId: string, tenantId = TENANT_A): ArtifactRef =>
  ({ tenantId, artifactId, revisionId });

const sourceArtifact = async (
  artifactId: string, revisionSeed: string, tenantId = TENANT_A,
): Promise<Artifact<{ text: string }>> => {
  const data = { text: `source body for ${artifactId}` };
  return {
    tenantId, artifactId, revisionId: `rev-${revisionSeed}`, schemaVersion: "1",
    kind: "transcript", courseKey: "course-1", weekKey: "week-1",
    observedAt: "2026-11-29T01:00:00Z", contentHash: await hashValue(data),
    provenance: { state: "original", sourceLocator: `fixture://${artifactId}` },
    state: "complete",
    producer: { pluginId: "collector", version: "1", runId: "run-1", release: "test" },
    inputRefs: [], evidenceRefs: [], data,
  };
};

interface Setup {
  objects: ObjectStorePort; vault: VaultStore;
  index: ArtifactProjection; repo: NotebookSourceSetRepository;
}
const setup = (): Setup => {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const index = new ArtifactProjection(nodeSqlitePort().sql);
  const repo = new NotebookSourceSetRepository(objects, vault, index, owner, fixtureAccess);
  return { objects, vault, index, repo };
};

// Commit a source artifact to the vault and project its head into the
// source index, the way the collection path leaves it for MY07.1.
const commitSource = async (
  s: Setup, artifact: Artifact<{ text: string }>, parentRevisionId: string | null = null,
): Promise<void> => {
  await s.vault.putArtifact(artifact);
  const result = await s.vault.commitHead(
    { tenantId: artifact.tenantId, artifactId: artifact.artifactId, revisionId: artifact.revisionId },
    parentRevisionId);
  assert.equal(result.status, "committed");
  await s.index.projectHead(s.vault, artifact.tenantId, artifact.artifactId);
};

const draft = (sources: readonly ArtifactRef[], over: Partial<NotebookSourceSetDraft> = {}): NotebookSourceSetDraft => ({
  tenantId: TENANT_A, notebookId: NOTEBOOK, sources, ...over,
});

test("same-tenant notebook names and identical sets have independent owner-bound histories; unowned legacy keys stay invisible", async () => {
  const s = setup();
  const other = new NotebookSourceSetRepository(s.objects, s.vault, s.index, { ...owner, userId: "second" }, fixtureAccess);
  const source = ref("lec-1", "rev-lec-1");
  const legacy = { ...draft([source]), revisionId: "legacy" };
  const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  await s.objects.put(`memory/${TENANT_A}/notebooks/${NOTEBOOK}/head.json`, encode({ revisionId: "legacy" }));
  await s.objects.put(`memory/${TENANT_A}/notebooks/${NOTEBOOK}/revisions/legacy.json`, encode({ sourceSet: legacy, parentRevisionId: null }));
  assert.equal(await s.repo.readCurrentSourceSet(TENANT_A, NOTEBOOK), null);
  const a = await s.repo.publishSourceSet(draft([source]));
  assert.equal(await other.readCurrentSourceSet(TENANT_A, NOTEBOOK), null);
  const b = await other.publishSourceSet(draft([source]));
  assert.notEqual(a.sourceSet.revisionId, b.sourceSet.revisionId);
  assert.equal(await other.readSourceSetRevision(TENANT_A, NOTEBOOK, a.sourceSet.revisionId), null);
  await assert.rejects(other.retrieve(a.sourceSet));
  await assert.rejects(s.repo.publishSourceSet(draft([], { tenantId: TENANT_B })));
});

test("an exact independent grant and the published set content bind each readback, including after revocation", async () => {
  const s = setup(), source = await sourceArtifact("original", "old"), second = await sourceArtifact("other", "two");
  await commitSource(s, source); await commitSource(s, second);
  let allowed = true;
  const repo = new NotebookSourceSetRepository(s.objects, s.vault, s.index, owner, {
    async canRead(principal, r) { return allowed && principal.userId === owner.userId && r.artifactId === source.artifactId && r.revisionId === source.revisionId; },
  });
  const pin = ref(source.artifactId, source.revisionId), foreign = ref(second.artifactId, second.revisionId);
  await assert.rejects(repo.publishSourceSet(draft([foreign])));
  const { sourceSet } = await repo.publishSourceSet(draft([pin]));
  const forged = { ...sourceSet, sources: [foreign] };
  await assert.rejects(repo.retrieve(forged));
  await assert.rejects(repo.readBackEvidence(forged, { ...foreign, anchor: { kind: "body" } }));
  const read = s.vault.readRevision.bind(s.vault);
  s.vault.readRevision = async (...args) => { const artifact = await read(...args); allowed = false; return artifact; };
  await assert.rejects(repo.retrieve(sourceSet));
  assert.equal(await repo.readCurrentSourceSet(TENANT_A, NOTEBOOK), null);
  assert.deepEqual(await repo.listSourceSetRevisions(TENANT_A, NOTEBOOK), []);
  assert.equal(await repo.readSourceSetRevision(TENANT_A, NOTEBOOK, sourceSet.revisionId), null);
  await assert.rejects(repo.readBackEvidence(sourceSet, { ...pin, anchor: { kind: "body" } }));
});

test("removing a source from the notebook during a read leaves its historical reference but withholds its body", async () => {
  const s = setup(), source = await sourceArtifact("removed", "one");
  await commitSource(s, source);
  const pin = ref(source.artifactId, source.revisionId);
  const { sourceSet } = await s.repo.publishSourceSet(draft([pin]));
  const read = s.vault.readRevision.bind(s.vault);
  s.vault.readRevision = async (...args) => { const result = await read(...args); await s.repo.publishSourceSet(draft([])); return result; };
  await assert.rejects(s.repo.readBackEvidence(sourceSet, { ...pin, anchor: { kind: "body" } }));
  assert.deepEqual(await s.repo.readSourceSetRevision(TENANT_A, NOTEBOOK, sourceSet.revisionId), sourceSet);
  await assert.rejects(s.repo.retrieve(sourceSet));
});

test("publish commits a first source-set revision and reads it back", async () => {
  const { repo } = setup();
  const sources = [ref("lec-1", "rev-lec-1"), ref("lec-2", "rev-lec-2")];
  const published = await repo.publishSourceSet(draft(sources));
  assert.equal(published.status, "committed");
  assert.equal(published.sourceSet.notebookId, NOTEBOOK);
  assert.deepEqual(published.sourceSet.sources, sources);
  const current = await repo.readCurrentSourceSet(TENANT_A, NOTEBOOK);
  assert.deepEqual(current, published.sourceSet);
  const chain = await repo.listSourceSetRevisions(TENANT_A, NOTEBOOK);
  assert.deepEqual(chain, [published.sourceSet]);
});

test("republishing identical sources is a replay of the same revision", async () => {
  const { repo } = setup();
  const sources = [ref("lec-1", "rev-lec-1")];
  const first = await repo.publishSourceSet(draft(sources));
  const replay = await repo.publishSourceSet(draft(sources));
  assert.equal(replay.status, "already-committed");
  assert.equal(replay.sourceSet.revisionId, first.sourceSet.revisionId);
  assert.equal((await repo.listSourceSetRevisions(TENANT_A, NOTEBOOK)).length, 1);
});

test("a changed source set mints a new revision on the parent chain", async () => {
  const { repo } = setup();
  const first = await repo.publishSourceSet(draft([ref("lec-1", "rev-lec-1")]));
  const second = await repo.publishSourceSet(
    draft([ref("lec-1", "rev-lec-1"), ref("lec-2", "rev-lec-2")]));
  assert.equal(second.status, "committed");
  assert.notEqual(second.sourceSet.revisionId, first.sourceSet.revisionId);
  const chain = await repo.listSourceSetRevisions(TENANT_A, NOTEBOOK);
  assert.deepEqual(chain, [first.sourceSet, second.sourceSet]);
  // History stays readable at the exact pinned revision.
  assert.deepEqual(
    await repo.readSourceSetRevision(TENANT_A, NOTEBOOK, first.sourceSet.revisionId),
    first.sourceSet);
  assert.equal(await repo.readSourceSetRevision(TENANT_A, NOTEBOOK, "rev-never"), null);
  assert.deepEqual(await repo.readCurrentSourceSet(TENANT_A, NOTEBOOK), second.sourceSet);
});

test("publish refuses a cross-tenant source and a duplicate source", async () => {
  const { repo } = setup();
  await assert.rejects(
    repo.publishSourceSet(draft([ref("lec-1", "rev-lec-1", TENANT_B)])),
    /tenant mismatch/);
  await assert.rejects(
    repo.publishSourceSet(draft([ref("lec-1", "rev-lec-1"), ref("lec-1", "rev-lec-1")])),
    /duplicate source/);
  assert.equal(await repo.readCurrentSourceSet(TENANT_A, NOTEBOOK), null);
});

test("source sets are tenant-private", async () => {
  const { repo } = setup();
  await repo.publishSourceSet(draft([ref("lec-1", "rev-lec-1")]));
  assert.equal(await repo.readCurrentSourceSet(TENANT_B, NOTEBOOK), null);
  assert.deepEqual(await repo.listSourceSetRevisions(TENANT_B, NOTEBOOK), []);
});

test("retrieval reads back every member at its exact pinned revision", async () => {
  const s = setup();
  const lec1 = await sourceArtifact("lec-1", "lec-1");
  const lec2 = await sourceArtifact("lec-2", "lec-2");
  await commitSource(s, lec1);
  await commitSource(s, lec2);
  const { sourceSet } = await s.repo.publishSourceSet(
    draft([ref("lec-1", lec1.revisionId), ref("lec-2", lec2.revisionId)]));
  const retrieval = await s.repo.retrieve(sourceSet);
  assert.equal(retrieval.complete, true);
  assert.equal(retrieval.sourceSetRevisionId, sourceSet.revisionId);
  assert.deepEqual(retrieval.members.map(m => m.status), ["available", "available"]);
  assert.deepEqual(retrieval.members[0]!.artifact, lec1);
  assert.deepEqual(retrieval.members[1]!.artifact, lec2);
  assert.equal(retrieval.members[0]!.indexedRevisionId, lec1.revisionId);
});

test("a missing member is reported unavailable and never substituted", async () => {
  const s = setup();
  const lec1 = await sourceArtifact("lec-1", "lec-1");
  await commitSource(s, lec1);
  const { sourceSet } = await s.repo.publishSourceSet(
    draft([ref("lec-1", lec1.revisionId), ref("ghost", "rev-ghost")]));
  const retrieval = await s.repo.retrieve(sourceSet);
  assert.equal(retrieval.complete, false);
  assert.equal(retrieval.members[0]!.status, "available");
  const ghost = retrieval.members[1]!;
  assert.equal(ghost.status, "unavailable");
  assert.equal(ghost.artifact, null);
  assert.match(ghost.reason ?? "", /source index/);
});

test("an orphan revision (stored, never committed) is unavailable at retrieval", async () => {
  const s = setup();
  const orphan = await sourceArtifact("lec-9", "lec-9");
  await s.vault.putArtifact(orphan); // stored only: no head ever names it
  await s.index.projectHead(s.vault, TENANT_A, "lec-9"); // orphans never enter the index
  const { sourceSet } = await s.repo.publishSourceSet(draft([ref("lec-9", orphan.revisionId)]));
  const retrieval = await s.repo.retrieve(sourceSet);
  assert.equal(retrieval.complete, false);
  assert.equal(retrieval.members[0]!.status, "unavailable");
  assert.equal(retrieval.members[0]!.artifact, null);
});

test("a pinned revision superseded in the index reads back stale, not current", async () => {
  const s = setup();
  const v1 = await sourceArtifact("lec-1", "lec-1-v1");
  await commitSource(s, v1);
  const { sourceSet } = await s.repo.publishSourceSet(draft([ref("lec-1", v1.revisionId)]));
  // The source moves on: a new head revision is committed and indexed.
  const v2 = await sourceArtifact("lec-1", "lec-1-v2");
  await commitSource(s, v2, v1.revisionId);
  const retrieval = await s.repo.retrieve(sourceSet);
  const member = retrieval.members[0]!;
  assert.equal(member.status, "available");
  assert.equal(member.artifact?.revisionId, v1.revisionId); // exact pin, never the new head
  assert.equal(member.indexedRevisionId, v2.revisionId); // staleness is visible, not hidden
  assert.equal(member.stale, true);
});

test("evidence readback returns the member artifact and its anchor", async () => {
  const s = setup();
  const lec1 = await sourceArtifact("lec-1", "lec-1");
  await commitSource(s, lec1);
  const { sourceSet } = await s.repo.publishSourceSet(draft([ref("lec-1", lec1.revisionId)]));
  const cited: EvidenceRef = {
    tenantId: TENANT_A, artifactId: "lec-1", revisionId: lec1.revisionId, anchor: { kind: "page", page: 3 },
  };
  const readback = await s.repo.readBackEvidence(sourceSet, cited);
  assert.deepEqual(readback.artifact, lec1);
  assert.deepEqual(readback.anchor, { kind: "page", page: 3 });
  assert.deepEqual(readback.ref, ref("lec-1", lec1.revisionId));
});

test("evidence readback refuses non-members, wrong revisions and bad anchors", async () => {
  const s = setup();
  const lec1 = await sourceArtifact("lec-1", "lec-1");
  await commitSource(s, lec1);
  const { sourceSet } = await s.repo.publishSourceSet(draft([ref("lec-1", lec1.revisionId)]));
  const base: EvidenceRef = {
    tenantId: TENANT_A, artifactId: "lec-1", revisionId: lec1.revisionId, anchor: { kind: "body" },
  };
  await assert.rejects(
    s.repo.readBackEvidence(sourceSet, { ...base, artifactId: "other" }),
    /not a member/);
  await assert.rejects(
    s.repo.readBackEvidence(sourceSet, { ...base, revisionId: "rev-other" }),
    /not a member/);
  await assert.rejects(
    s.repo.readBackEvidence(sourceSet, { ...base, tenantId: TENANT_B }),
    /tenant mismatch/);
  await assert.rejects(
    s.repo.readBackEvidence(sourceSet, { ...base, anchor: { kind: "page", page: 0 } }),
    /invalid evidence anchor/);
});

test("evidence readback refuses a member whose pinned revision is gone", async () => {
  const s = setup();
  const { sourceSet } = await s.repo.publishSourceSet(draft([ref("ghost", "rev-ghost")]));
  await assert.rejects(
    s.repo.readBackEvidence(sourceSet, {
      tenantId: TENANT_A, artifactId: "ghost", revisionId: "rev-ghost", anchor: { kind: "body" },
    }),
    /unavailable/);
});

test("retrieval without a source index falls back to committed revisions only", async () => {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const repo = new NotebookSourceSetRepository(objects, vault, null, owner, fixtureAccess);
  const lec1 = await sourceArtifact("lec-1", "lec-1");
  await vault.putArtifact(lec1);
  await vault.commitHead(ref("lec-1", lec1.revisionId), null);
  const { sourceSet } = await repo.publishSourceSet(draft([ref("lec-1", lec1.revisionId)]));
  const retrieval = await repo.retrieve(sourceSet);
  assert.equal(retrieval.complete, true);
  assert.equal(retrieval.members[0]!.indexedRevisionId, null);
  assert.equal(retrieval.members[0]!.stale, false);
});

test("a hand-built source set is validated before any retrieval read", async () => {
  const s = setup();
  const foreign: NotebookSourceSet = {
    notebookId: NOTEBOOK, tenantId: TENANT_A, revisionId: "rev-x",
    sources: [ref("lec-1", "rev-lec-1", TENANT_B)],
  };
  await assert.rejects(s.repo.retrieve(foreign), /tenant mismatch/);
});
