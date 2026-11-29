import test from "node:test";
import assert from "node:assert/strict";
import { hashValue, revisionIdOf } from "../packages/core/src/collection.js";
import type { EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type {
  LearnerDeletionRecord, LearnerEntryData, LearnerRelation,
} from "../packages/contracts/src/learner-memory.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { LearnerMemoryProjection } from "../packages/vault/src/learner-memory/projection.js";
import { LearnerMemoryStore, type LearnerEntryDraft } from "../packages/vault/src/learner-memory/store.js";
import { LearnerGraphProjection } from "../packages/vault/src/learner-memory/graph-projection.js";
import {
  LearnerGraphRepository, type LearnerRelationDraft,
} from "../packages/vault/src/learner-memory/graph.js";

// Synthetic fixtures only — no real tenant, user, or course identifiers.
const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";
const USER = "user-1";
const CONFIRMED_AT = "2026-11-29T02:00:00Z";

const SOURCE_REF: EvidenceRef = {
  tenantId: TENANT_A, artifactId: "lec-13", revisionId: "rev-lec-13", anchor: { kind: "body" },
};
const ASSESSMENT_REF: EvidenceRef = {
  tenantId: TENANT_A, artifactId: "quiz-4", revisionId: "rev-quiz-4", anchor: { kind: "body" },
};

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

const setup = (
  objects: ObjectStorePort = new MemoryObjectStore(),
  options: { maxRelations?: number } = {},
) => {
  const vault = new VaultStore(objects);
  const { sql, close } = nodeSqlitePort();
  const entryProjection = new LearnerMemoryProjection(sql);
  const entries = new LearnerMemoryStore(vault, objects, entryProjection);
  const graphProjection = new LearnerGraphProjection(sql);
  const graph = new LearnerGraphRepository(objects, entries, graphProjection, options);
  return { vault, sql, close, entryProjection, entries, graphProjection, graph, now: advancingClock() };
};

// Publish an entry in tenant A and return its current revision id.
const publishEntry = async (
  ctx: ReturnType<typeof setup>, entryId: string, d: LearnerEntryData,
): Promise<string> => {
  const published = await ctx.entries.publishEntry(await draftOf(d, { artifactId: entryId }), ctx.now);
  return published.ref.revisionId;
};

const confirmEntry = async (
  ctx: ReturnType<typeof setup>, entryId: string, candidate: LearnerEntryData,
): Promise<void> => {
  const proposedRevision = await publishEntry(ctx, entryId, candidate);
  await ctx.entries.publishEntry(
    await confirmedDraftOf(candidate, proposedRevision, { artifactId: entryId }), ctx.now);
};

const relationDraft = (over: Partial<LearnerRelationDraft> = {}): LearnerRelationDraft => ({
  relationId: "rel-1", tenantId: TENANT_A, fromEntryId: "entry-1", toEntryId: "entry-2",
  kind: "supports", evidenceRefs: [SOURCE_REF],
  provenance: { state: "derived", method: "assessment-link" },
  validFrom: null, validUntil: null, ...over,
});

const twoConfirmed = async (ctx: ReturnType<typeof setup>): Promise<void> => {
  await confirmEntry(ctx, "entry-1", data());
  await confirmEntry(ctx, "entry-2", data({ statement: "Second confirmed entry." }));
};

test("publishing an edge between two current entries commits it and projects edge + evidence links", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  const draft = relationDraft();
  const published = await ctx.graph.publishRelation(draft);
  assert.equal(published.status, "committed");
  assert.equal(published.relation.revisionId, await revisionIdOf(null, await hashValue(draft)));

  const current = await ctx.graph.readRelation(TENANT_A, "rel-1");
  assert.deepEqual(current, published.relation);

  const edge = ctx.graphProjection.readEdge(TENANT_A, "rel-1");
  assert.equal(edge?.revisionId, published.relation.revisionId);
  assert.equal(edge?.fromEntryId, "entry-1");
  assert.equal(edge?.toEntryId, "entry-2");
  assert.equal(edge?.kind, "supports");
  assert.equal(edge?.depth, 0);
  const links = ctx.graphProjection.listByEvidence(TENANT_A, "lec-13");
  assert.equal(links.length, 1);
  assert.equal(links[0]?.relationId, "rel-1");
  assert.equal(links[0]?.evidenceRevisionId, "rev-lec-13");
  assert.equal(links[0]?.anchorKind, "body");
  ctx.close();
});

test("replaying the same relation draft returns the committed revision, no second revision", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  const first = await ctx.graph.publishRelation(relationDraft());
  const second = await ctx.graph.publishRelation(relationDraft());
  assert.equal(second.status, "already-committed");
  assert.deepEqual(second.relation, first.relation);
  assert.equal((await ctx.graph.listRelationRevisions(TENANT_A, "rel-1")).length, 1);
  ctx.close();
});

test("revising a hypothesis edge mints a new revision on the head; history keeps both", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  const first = await ctx.graph.publishRelation(relationDraft());
  const revised = await ctx.graph.publishRelation(relationDraft({
    evidenceRefs: [SOURCE_REF, ASSESSMENT_REF], validUntil: "2027-01-01T00:00:00Z",
  }));
  assert.equal(revised.status, "committed");
  assert.notEqual(revised.relation.revisionId, first.relation.revisionId);
  assert.equal(
    revised.relation.revisionId,
    await revisionIdOf(first.relation.revisionId, await hashValue(relationDraft({
      evidenceRefs: [SOURCE_REF, ASSESSMENT_REF], validUntil: "2027-01-01T00:00:00Z",
    }))),
  );

  const history = await ctx.graph.listRelationRevisions(TENANT_A, "rel-1");
  assert.equal(history.length, 2);
  assert.deepEqual(history[0], first.relation);
  assert.deepEqual(history[1], revised.relation);
  assert.deepEqual(await ctx.graph.readRelation(TENANT_A, "rel-1"), revised.relation);
  const exact = await ctx.graph.readRelationRevision(TENANT_A, "rel-1", first.relation.revisionId);
  assert.deepEqual(exact, first.relation);

  const edge = ctx.graphProjection.readEdge(TENANT_A, "rel-1");
  assert.equal(edge?.revisionId, revised.relation.revisionId);
  assert.equal(edge?.depth, 1);
  assert.equal(ctx.graphProjection.listByEvidence(TENANT_A, "quiz-4").length, 1);
  assert.equal(ctx.graphProjection.listEdgeRevisions(TENANT_A, "rel-1").length, 2);
  ctx.close();
});

test("an edge to a missing or deleted entry is refused; a self-edge and foreign evidence are refused", async () => {
  const ctx = setup();
  await confirmEntry(ctx, "entry-1", data());
  // entry-2 does not exist yet.
  await assert.rejects(() => ctx.graph.publishRelation(relationDraft()), /not a current learner entry/);
  await publishEntry(ctx, "entry-2", data({ statement: "Second entry." }));

  await assert.rejects(
    () => ctx.graph.publishRelation(relationDraft({ toEntryId: "entry-1" })),
    /links an entry to itself/,
  );
  const foreign: EvidenceRef = { ...SOURCE_REF, tenantId: TENANT_B };
  await assert.rejects(
    () => ctx.graph.publishRelation(relationDraft({ evidenceRefs: [foreign] })),
    /tenant mismatch/,
  );

  await ctx.entries.recordDeletion({
    operationId: "op-del-1", tenantId: TENANT_A, entryId: "entry-2",
    recordedAt: "2026-11-29T03:00:00Z", status: "pending", includeEpisodes: false,
  } satisfies LearnerDeletionRecord);
  await assert.rejects(() => ctx.graph.publishRelation(relationDraft()), /not a current learner entry/);
  ctx.close();
});

test("proposed hypotheses stay out of the active view until both endpoints are confirmed", async () => {
  const ctx = setup();
  // entry-1: confirmed preference. entry-2: proposed misconception hypothesis
  // (inferred, derived, evidence-bound) — the graph records the edge, but a
  // curriculum relation never implies learner understanding.
  await confirmEntry(ctx, "entry-1", data());
  const hypothesis = data({
    entryKind: "misconception_hypothesis", statement: "May confuse the two curve shifts.",
    epistemicState: "inferred", lifecycle: "proposed",
  });
  await ctx.entries.publishEntry(await draftOf(hypothesis, {
    artifactId: "entry-2", evidenceRefs: [ASSESSMENT_REF],
  }), ctx.now);
  const edge = await ctx.graph.publishRelation(relationDraft({ kind: "challenges" }));
  assert.equal(edge.status, "committed");
  assert.deepEqual(await ctx.graph.listActiveEdges(TENANT_A, "2026-11-29T04:00:00Z"), []);

  // Confirming the hypothesis promotes the edge into the active view. The
  // confirmed candidate is the hypothesis as the user's own statement:
  // MY01 binds inferred entries to derived provenance, so acceptance is
  // recorded as a self_report with user-confirmed provenance.
  const accepted = { ...hypothesis, epistemicState: "self_report" as const };
  const current = await ctx.entries.readCurrentEntry(TENANT_A, "entry-2");
  await ctx.entries.publishEntry(
    await confirmedDraftOf(accepted, current!.revisionId, {
      artifactId: "entry-2", evidenceRefs: [ASSESSMENT_REF],
    }), ctx.now);
  const active = await ctx.graph.listActiveEdges(TENANT_A, "2026-11-29T04:00:00Z");
  assert.equal(active.length, 1);
  assert.equal(active[0]?.relationId, "rel-1");

  // Contesting an endpoint removes the edge from the active view again.
  await ctx.entries.publishEntry(await draftOf(
    data({ statement: "Second confirmed entry.", lifecycle: "contested" }),
    { artifactId: "entry-2" },
  ), ctx.now);
  assert.deepEqual(await ctx.graph.listActiveEdges(TENANT_A, "2026-11-29T04:00:00Z"), []);
  ctx.close();
});

test("the active view honours the relation validity window", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  await ctx.graph.publishRelation(relationDraft({
    validFrom: "2026-01-01T00:00:00Z", validUntil: "2026-06-01T00:00:00Z",
  }));
  assert.equal((await ctx.graph.listActiveEdges(TENANT_A, "2026-03-01T00:00:00Z")).length, 1);
  assert.deepEqual(await ctx.graph.listActiveEdges(TENANT_A, "2026-09-01T00:00:00Z"), []);
  assert.deepEqual(await ctx.graph.listActiveEdges(TENANT_A, "2025-09-01T00:00:00Z"), []);
  ctx.close();
});

test("tenants cannot read or extend each other's learner graph", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  await ctx.graph.publishRelation(relationDraft());
  assert.equal(await ctx.graph.readRelation(TENANT_B, "rel-1"), null);
  assert.deepEqual(await ctx.graph.listRelations(TENANT_B), []);
  // The same entry ids under tenant B do not resolve: B has no such entries.
  await assert.rejects(
    () => ctx.graph.publishRelation(relationDraft({ tenantId: TENANT_B })),
    /not a current learner entry/,
  );
  assert.equal((await ctx.graph.listRelations(TENANT_A)).length, 1);
  ctx.close();
});

test("source and assessment links resolve from the evidence side, tenant-scoped", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  await publishEntry(ctx, "entry-3", data({ statement: "Third entry." }));
  await ctx.graph.publishRelation(relationDraft());
  await ctx.graph.publishRelation(relationDraft({
    relationId: "rel-2", fromEntryId: "entry-2", toEntryId: "entry-3",
    kind: "confuses_with", evidenceRefs: [ASSESSMENT_REF],
  }));
  const fromSource = await ctx.graph.listEvidenceLinks(TENANT_A, "lec-13");
  assert.deepEqual(fromSource.map(r => r.relationId), ["rel-1"]);
  const fromAssessment = await ctx.graph.listEvidenceLinks(TENANT_A, "quiz-4");
  assert.deepEqual(fromAssessment.map(r => r.relationId), ["rel-2"]);
  assert.deepEqual(await ctx.graph.listEvidenceLinks(TENANT_B, "lec-13"), []);
  assert.deepEqual(
    (await ctx.graph.listEdgesFrom(TENANT_A, "entry-2")).map(r => r.relationId), ["rel-2"]);
  assert.deepEqual(
    (await ctx.graph.listEdgesTo(TENANT_A, "entry-2")).map(r => r.relationId), ["rel-1"]);
  ctx.close();
});

test("deleting an endpoint refuses the edge everywhere, projection copies included", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  await ctx.graph.publishRelation(relationDraft());
  assert.ok(ctx.graphProjection.readEdge(TENANT_A, "rel-1"));

  await ctx.entries.recordDeletion({
    operationId: "op-del-9", tenantId: TENANT_A, entryId: "entry-2",
    recordedAt: "2026-11-29T03:00:00Z", status: "pending", includeEpisodes: false,
  } satisfies LearnerDeletionRecord);
  assert.equal(await ctx.graph.readRelation(TENANT_A, "rel-1"), null);
  assert.deepEqual(await ctx.graph.listRelations(TENANT_A), []);
  assert.deepEqual(await ctx.graph.listRelationRevisions(TENANT_A, "rel-1"), []);
  assert.deepEqual(await ctx.graph.listActiveEdges(TENANT_A, "2026-11-29T04:00:00Z"), []);

  ctx.graphProjection.removeEdgesForEntry(TENANT_A, "entry-2");
  assert.equal(ctx.graphProjection.readEdge(TENANT_A, "rel-1"), null);
  assert.deepEqual(ctx.graphProjection.listByEvidence(TENANT_A, "lec-13"), []);
  ctx.close();
});

test("the active-relation cap refuses new relations but not revisions of existing ones", async () => {
  const ctx = setup(new MemoryObjectStore(), { maxRelations: 1 });
  await twoConfirmed(ctx);
  await publishEntry(ctx, "entry-3", data({ statement: "Third entry." }));
  await ctx.graph.publishRelation(relationDraft());
  await assert.rejects(
    () => ctx.graph.publishRelation(relationDraft({
      relationId: "rel-2", fromEntryId: "entry-2", toEntryId: "entry-3",
    })),
    /relation cap/,
  );
  const revised = await ctx.graph.publishRelation(relationDraft({ validUntil: "2027-01-01T00:00:00Z" }));
  assert.equal(revised.status, "committed");
  ctx.close();
});

test("rebuild restores edges and evidence links from committed heads and excludes deleted endpoints", async () => {
  const objects = new MemoryObjectStore();
  const ctx = setup(objects);
  await twoConfirmed(ctx);
  await publishEntry(ctx, "entry-3", data({ statement: "Third entry." }));
  await ctx.graph.publishRelation(relationDraft());
  await ctx.graph.publishRelation(relationDraft({
    relationId: "rel-2", fromEntryId: "entry-2", toEntryId: "entry-3",
    kind: "confuses_with", evidenceRefs: [ASSESSMENT_REF],
  }));
  await ctx.entries.recordDeletion({
    operationId: "op-del-3", tenantId: TENANT_A, entryId: "entry-3",
    recordedAt: "2026-11-29T03:00:00Z", status: "complete", includeEpisodes: false,
  } satisfies LearnerDeletionRecord);

  const { sql, close: close2 } = nodeSqlitePort();
  const rebuilt = new LearnerGraphProjection(sql);
  const deleted = new Set((await ctx.entries.listDeletions(TENANT_A)).map(d => d.entryId));
  await rebuilt.rebuild(ctx.graph, TENANT_A, deleted);
  assert.equal(rebuilt.readEdge(TENANT_A, "rel-1")?.kind, "supports");
  assert.equal(rebuilt.readEdge(TENANT_A, "rel-2"), null);
  assert.equal(rebuilt.listByEvidence(TENANT_A, "lec-13").length, 1);
  assert.deepEqual(rebuilt.listByEvidence(TENANT_A, "quiz-4"), []);
  ctx.close();
  close2();
});

test("a relation carries no strength or mastery field, by construction", async () => {
  const ctx = setup();
  await twoConfirmed(ctx);
  const published = await ctx.graph.publishRelation(relationDraft());
  const keys = Object.keys(published.relation).sort();
  assert.deepEqual(keys, [
    "evidenceRefs", "fromEntryId", "kind", "provenance", "relationId",
    "revisionId", "tenantId", "toEntryId", "validFrom", "validUntil",
  ]);
  const relation: LearnerRelation = published.relation;
  assert.equal(relation.kind, "supports");
  ctx.close();
});
