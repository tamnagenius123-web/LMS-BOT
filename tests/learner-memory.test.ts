import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact, EvidenceRef } from "../packages/contracts/src/artifacts.js";
import {
  LEARNER_LIFECYCLE_TRANSITIONS, MEMORY_PROJECTION_MAX_CODE_POINTS,
  USER_PROJECTION_MAX_CODE_POINTS, assertLearnerEntry, assertLearnerProjection,
  assertLearnerRelation, assertLearnerSnapshot, assertNotebookSourceSet,
  assertOperationReplay, assertProposalDecision, assertSnapshotUsable,
  canTransitionLearnerLifecycle, codePointLength, deletionRecordPath,
  type LearnerDeletionRecord, type LearnerEntry, type LearnerEntryData,
  type LearnerProjection, type LearnerRelation, type LearnerSnapshot,
  type MemoryProposal, type NotebookSourceSet, type ProposalDecisionRecord,
} from "../packages/contracts/src/learner-memory.js";

const ev = (artifactId: string, tenantId = "t1"): EvidenceRef => ({
  tenantId, artifactId, revisionId: `rev-${artifactId}`, anchor: { kind: "body" },
});

const entry = (data: Partial<LearnerEntryData> = {}, top: Partial<LearnerEntry> = {}): LearnerEntry => {
  const base: LearnerEntry = {
    tenantId: "t1", artifactId: "entry-1", revisionId: "rev-1",
    schemaVersion: "1", kind: "learner-entry", observedAt: "2026-11-29T00:00:00Z",
    contentHash: "hash-1",
    provenance: { state: "user-confirmed", userId: "u1", confirmedAt: "2026-11-29T01:00:00Z" },
    state: "complete",
    producer: { pluginId: "memory-broker", version: "1", runId: "run-1", release: "test" },
    inputRefs: [], evidenceRefs: [ev("lec-13")],
    data: {
      entryKind: "preference", scope: { kind: "user" },
      statement: "Show a worked example before the definition.",
      epistemicState: "self_report", lifecycle: "confirmed",
      confirmation: { userId: "u1", revisionId: "rev-1", contentHash: "hash-1", confirmedAt: "2026-11-29T01:00:00Z" },
      validFrom: null, validUntil: null, evidenceWindow: null,
      supersedes: [], contradictedBy: [], alternatives: [], sourceStatus: "not_applicable",
      ...data,
    },
  };
  return { ...base, ...top, data: { ...base.data, ...(top.data ?? {}) } };
};

test("a confirmed preference with exact user evidence is a valid learner entry", () => {
  assert.doesNotThrow(() => assertLearnerEntry(entry()));
});

test("confirmed lifecycle requires confirmation bound to the exact revision and hash", () => {
  assert.throws(() => assertLearnerEntry(entry({ confirmation: null })), /confirmation/);
  assert.throws(
    () => assertLearnerEntry(entry({ confirmation: { userId: "u1", revisionId: "rev-0", contentHash: "hash-1", confirmedAt: "2026-11-29T01:00:00Z" } })),
    /stale/,
  );
  assert.throws(
    () => assertLearnerEntry(entry({ confirmation: { userId: "u1", revisionId: "rev-1", contentHash: "hash-0", confirmedAt: "2026-11-29T01:00:00Z" } })),
    /stale/,
  );
  // Confirmation evidence must agree with the artifact's user-confirmed provenance.
  assert.throws(
    () => assertLearnerEntry(entry({}, { provenance: { state: "derived", method: "agent-draft" } })),
    /provenance/,
  );
});

test("a proposal carries no confirmation, and active_derived is reserved for saved notes and tuning", () => {
  const proposal = entry(
    { lifecycle: "proposed", confirmation: null },
    { provenance: { state: "derived", method: "agent-draft" } },
  );
  assert.doesNotThrow(() => assertLearnerEntry(proposal));
  assert.throws(() => assertLearnerEntry(entry({ lifecycle: "proposed" })), /proposed/);

  const savedNote = entry(
    { entryKind: "saved_note", lifecycle: "active_derived", confirmation: null, epistemicState: "inferred" },
    { provenance: { state: "derived", method: "note-capture" } },
  );
  assert.doesNotThrow(() => assertLearnerEntry(savedNote));
  // A personal trait may not slip in as active_derived without confirmation.
  assert.throws(
    () => assertLearnerEntry(entry(
      { entryKind: "preference", lifecycle: "active_derived", confirmation: null },
      { provenance: { state: "derived", method: "agent-draft" } },
    )),
    /active_derived/,
  );
});

test("inferred hypotheses need evidence; cross-tenant refs and self-citation are rejected", () => {
  const hypothesis = entry(
    { entryKind: "concept_hypothesis", epistemicState: "inferred", lifecycle: "proposed", confirmation: null },
    { provenance: { state: "derived", method: "assessment-read" } },
  );
  assert.doesNotThrow(() => assertLearnerEntry(hypothesis));
  assert.throws(() => assertLearnerEntry({ ...hypothesis, evidenceRefs: [] }), /evidence/);
  assert.throws(
    () => assertLearnerEntry({ ...hypothesis, evidenceRefs: [ev("lec-13", "t2")] }),
    /tenant/,
  );
  assert.throws(
    () => assertLearnerEntry({
      ...hypothesis,
      evidenceRefs: [{ tenantId: "t1", artifactId: "entry-1", revisionId: "rev-1", anchor: { kind: "body" } }],
    }),
    /itself/,
  );
  // A learner entry is not a course source: the artifact kind is fixed.
  assert.throws(
    () => assertLearnerEntry({ ...hypothesis, kind: "transcript" } as unknown as LearnerEntry),
    /learner-entry/,
  );
});

test("deleted entries hold no content, and validity windows must be ordered", () => {
  assert.throws(() => assertLearnerEntry(entry({ lifecycle: "deleted", confirmation: null })), /content/);
  assert.doesNotThrow(() => assertLearnerEntry(entry(
    { lifecycle: "deleted", confirmation: null, statement: "" }, { evidenceRefs: [] },
  )));
  assert.throws(
    () => assertLearnerEntry(entry({ validFrom: "2026-12-01", validUntil: "2026-11-01" })),
    /valid/,
  );
});

test("lifecycle transition table admits the recorded flow and refuses the rest", () => {
  assert.equal(canTransitionLearnerLifecycle("proposed", "confirmed"), true);
  assert.equal(canTransitionLearnerLifecycle("proposed", "archived"), true);
  assert.equal(canTransitionLearnerLifecycle("confirmed", "contested"), true);
  assert.equal(canTransitionLearnerLifecycle("contested", "confirmed"), true);
  assert.equal(canTransitionLearnerLifecycle("confirmed", "superseded"), true);
  assert.equal(canTransitionLearnerLifecycle("active_derived", "deleted"), true);
  assert.equal(canTransitionLearnerLifecycle("proposed", "superseded"), false);
  assert.equal(canTransitionLearnerLifecycle("superseded", "confirmed"), false);
  assert.equal(canTransitionLearnerLifecycle("deleted", "confirmed"), false);
  assert.equal(canTransitionLearnerLifecycle("archived", "confirmed"), false);
  // Deleted is terminal: the table gives it no outgoing transitions.
  assert.deepEqual(LEARNER_LIFECYCLE_TRANSITIONS.deleted, []);
});

const proposal = (): MemoryProposal => ({
  operationId: "op-1", tenantId: "t1", createdAt: "2026-11-29T00:30:00Z",
  reason: "The learner asked for examples first twice this week.",
  episodeRefs: [{ tenantId: "t1", sessionId: "s1", turnRevision: "turn-7" }],
  expiresAt: null,
  candidate: entry(
    { lifecycle: "proposed", confirmation: null },
    { provenance: { state: "derived", method: "agent-draft" } },
  ),
});

const decision = (extra: Partial<ProposalDecisionRecord> = {}): ProposalDecisionRecord => ({
  operationId: "op-1", decision: "keep", decidedByUserId: "u1",
  candidateRevisionId: "rev-1", candidateContentHash: "hash-1",
  decidedAt: "2026-11-29T01:00:00Z", ...extra,
});

test("proposal decisions bind the exact candidate revision and hash", () => {
  assert.doesNotThrow(() => assertProposalDecision(proposal(), decision()));
  assert.throws(() => assertProposalDecision(proposal(), decision({ operationId: "op-2" })), /operation/);
  assert.throws(() => assertProposalDecision(proposal(), decision({ candidateContentHash: "hash-0" })), /stale/);
  assert.throws(() => assertProposalDecision(proposal(), decision({ candidateRevisionId: "rev-0" })), /stale/);
  // A decision on a candidate that is not in the proposed lifecycle is not a decision.
  assert.throws(
    () => assertProposalDecision({ ...proposal(), candidate: entry() }, decision()),
    /proposed/,
  );
});

test("don't-remember requires a suppression key; edit-and-keep binds the edited revision", () => {
  assert.throws(() => assertProposalDecision(proposal(), decision({ decision: "dont-remember" })), /suppression/);
  assert.doesNotThrow(() => assertProposalDecision(
    proposal(), decision({ decision: "dont-remember", suppressionKey: "supp-1" }),
  ));
  assert.throws(() => assertProposalDecision(
    proposal(), decision({ decision: "not-now", suppressionKey: "supp-1" }),
  ), /suppression/);

  const edited = entry(
    {
      statement: "Show a worked example first, but keep it short.",
      confirmation: { userId: "u1", revisionId: "rev-2", contentHash: "hash-2", confirmedAt: "2026-11-29T01:00:00Z" },
    },
    { revisionId: "rev-2", contentHash: "hash-2" },
  );
  assert.doesNotThrow(() => assertProposalDecision(
    proposal(), decision({ decision: "edit-and-keep", editedCandidate: edited }),
  ));
  assert.throws(() => assertProposalDecision(
    proposal(), decision({ decision: "edit-and-keep" }),
  ), /edited/);
  assert.throws(() => assertProposalDecision(
    proposal(),
    decision({ decision: "edit-and-keep", editedCandidate: { ...edited, artifactId: "entry-9" } }),
  ), /same entry/);
});

test("operation replay: same id and content is the same result; different content fails", () => {
  assert.doesNotThrow(() => assertOperationReplay(
    { operationId: "op-1", contentHash: "hash-1" }, { operationId: "op-1", contentHash: "hash-1" },
  ));
  assert.throws(() => assertOperationReplay(
    { operationId: "op-1", contentHash: "hash-1" }, { operationId: "op-1", contentHash: "hash-2" },
  ), /different content/);
});

const deletion = (extra: Partial<LearnerDeletionRecord> = {}): LearnerDeletionRecord => ({
  operationId: "op-del-1", tenantId: "t1", entryId: "entry-1",
  recordedAt: "2026-11-29T02:00:00Z", status: "pending", includeEpisodes: false, ...extra,
});

test("deletion records are non-content and live at the recorded path", () => {
  assert.equal(deletionRecordPath("op-del-1"), "memory/deletions/op-del-1.json");
  const record = deletion() as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    assert.ok(!/statement|content|text|hash/i.test(key), `deletion record carries content field ${key}`);
  }
});

const snapshot = (extra: Partial<LearnerSnapshot> = {}): LearnerSnapshot => ({
  snapshotId: "snap-1", tenantId: "t1",
  soulHash: "soul-1", userProjectionHash: "up-1", memoryProjectionHash: "mp-1",
  entryRevisions: [{ tenantId: "t1", artifactId: "entry-1", revisionId: "rev-1" }],
  notebookSourceSet: { notebookId: "nb-1", revisionId: "set-3" },
  overlay: null, contextLimits: { maxEntries: 500, maxRelations: 2000 },
  createdAt: "2026-11-29T03:00:00Z", ...extra,
});

test("snapshots pin tenant-checked revisions and cannot resurrect deleted entries", () => {
  assert.doesNotThrow(() => assertLearnerSnapshot(snapshot()));
  assert.throws(() => assertLearnerSnapshot(snapshot({
    entryRevisions: [{ tenantId: "t2", artifactId: "entry-1", revisionId: "rev-1" }],
  })), /tenant/);
  assert.doesNotThrow(() => assertSnapshotUsable(snapshot(), []));
  assert.throws(() => assertSnapshotUsable(snapshot(), [deletion()]), /deleted/);
  // A deletion in another tenant does not block this snapshot.
  assert.doesNotThrow(() => assertSnapshotUsable(snapshot(), [deletion({ tenantId: "t2" })]));
});

test("projections respect the code-point caps and are built from confirmed entries only", () => {
  assert.equal(codePointLength("a😀b"), 3);
  const proj = (kind: "user" | "memory", points: number): LearnerProjection => ({
    kind, tenantId: "t1", bodyCodePoints: points,
    entryRevisions: [{ tenantId: "t1", artifactId: "entry-1", revisionId: "rev-1" }],
    contentHash: "ph-1", generatedAt: "2026-11-29T03:00:00Z",
  });
  assert.doesNotThrow(() => assertLearnerProjection(proj("user", USER_PROJECTION_MAX_CODE_POINTS), [entry()]));
  assert.throws(() => assertLearnerProjection(proj("user", USER_PROJECTION_MAX_CODE_POINTS + 1), [entry()]), /cap/);
  assert.doesNotThrow(() => assertLearnerProjection(proj("memory", MEMORY_PROJECTION_MAX_CODE_POINTS), [entry()]));
  assert.throws(() => assertLearnerProjection(proj("memory", MEMORY_PROJECTION_MAX_CODE_POINTS + 1), [entry()]), /cap/);
  const proposedOnly = entry(
    { lifecycle: "proposed", confirmation: null },
    { provenance: { state: "derived", method: "agent-draft" } },
  );
  assert.throws(() => assertLearnerProjection(proj("user", 10), [proposedOnly]), /confirmed/);
});

test("notebook source sets pin exact revisions with no duplicates or cross-tenant members", () => {
  const set = (extra: Partial<NotebookSourceSet> = {}): NotebookSourceSet => ({
    notebookId: "nb-1", tenantId: "t1", revisionId: "set-3",
    sources: [
      { tenantId: "t1", artifactId: "lec-13", revisionId: "rev-lec-13" },
      { tenantId: "t1", artifactId: "lec-14", revisionId: "rev-lec-14" },
    ],
    ...extra,
  });
  assert.doesNotThrow(() => assertNotebookSourceSet(set()));
  assert.throws(() => assertNotebookSourceSet(set({
    sources: [
      { tenantId: "t1", artifactId: "lec-13", revisionId: "rev-lec-13" },
      { tenantId: "t1", artifactId: "lec-13", revisionId: "rev-lec-13" },
    ],
  })), /duplicate/);
  assert.throws(() => assertNotebookSourceSet(set({
    sources: [{ tenantId: "t2", artifactId: "lec-13", revisionId: "rev-lec-13" }],
  })), /tenant/);
});

test("learner relations link entries in one tenant and carry evidence, never a score", () => {
  const relation: LearnerRelation = {
    relationId: "rel-1", revisionId: "rev-1", tenantId: "t1",
    fromEntryId: "entry-1", toEntryId: "entry-2", kind: "confuses_with",
    evidenceRefs: [ev("quiz-3")],
    provenance: { state: "derived", method: "assessment-read" },
    validFrom: null, validUntil: null,
  };
  assert.doesNotThrow(() => assertLearnerRelation(relation));
  assert.throws(() => assertLearnerRelation({ ...relation, toEntryId: "entry-1" }), /itself/);
  assert.throws(
    () => assertLearnerRelation({ ...relation, evidenceRefs: [ev("quiz-3", "t2")] }),
    /tenant/,
  );
  assert.ok(!("strength" in relation) && !("score" in relation));
});
