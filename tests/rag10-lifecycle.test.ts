import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef } from "../packages/contracts/src/artifacts.js";
import type { LearnerEntry, LearnerLifecycle } from "../packages/contracts/src/learner-memory.js";
import { admitRetrieval, retrievableLifecycle, type EmbeddingProfile, type RetrievalContext } from "../packages/contracts/src/retrieval.js";
import { loadEvalCorpus } from "../evals/rag07/corpus.js";
import { runEvaluation } from "../evals/rag07/harness.js";

// RAG-10: a superseded, contested or proposed learner entry never outranks or replaces its confirmed successor in
// retrieval. Production eligibility already admits only an owner-confirmed entry (or active_derived when allowed); this
// pins that and makes the RAG-07/08/09 evaluation apply the same rule through the same shared predicate.
const at = "2026-01-01T00:00:00Z";
const entry = (artifactId: string, lifecycle: LearnerLifecycle, statement: string): LearnerEntry => ({
  tenantId: "fixture-tenant", artifactId, revisionId: "r1", schemaVersion: "1", kind: "learner-entry", state: "complete",
  observedAt: at, contentHash: artifactId + "-hash", inputRefs: [], evidenceRefs: [],
  producer: { pluginId: "fixture", version: "1", release: "1", runId: "one" },
  provenance: lifecycle === "confirmed" ? { state: "user-confirmed", userId: "reader", confirmedAt: at } : { state: "derived", method: "fixture" },
  data: { entryKind: "preference", scope: { kind: "user" }, statement, epistemicState: "self_report", lifecycle,
    confirmation: lifecycle === "confirmed" ? { userId: "reader", revisionId: "r1", contentHash: artifactId + "-hash", confirmedAt: at } : null,
    validFrom: null, validUntil: null, evidenceWindow: null, alternatives: [], supersedes: lifecycle === "confirmed" ? [{ tenantId: "fixture-tenant", artifactId: "old", revisionId: "r1" }] : [],
    contradictedBy: [], sourceStatus: "current" },
} as LearnerEntry);
const profile: EmbeddingProfile = { id: "p", revision: "1", compatibilityGroup: "g", modelRevision: "m", adapterRevision: "1", dimensions: 8,
  tokenizerRevision: "1", pooling: "mean", queryTemplate: "q", documentTemplate: "d", normalization: "l2", encoding: "float32",
  truncationPolicy: "reject", priceSnapshot: "f", payerRef: "f" };

test("production admits only the confirmed successor; superseded, contested and proposed entries are never learner context", () => {
  const entries = [entry("old", "superseded", "한국어 용어만 사용."), entry("doubt", "contested", "밤 11시 이후."),
    entry("guess", "proposed", "문제 풀이 위주."), entry("new", "confirmed", "용어는 영어 원어를 함께 표기.")];
  const ctx: RetrievalContext = { tenantId: "fixture-tenant", userId: "reader", scope: { kind: "user" },
    snapshot: { snapshotId: "s1", tenantId: "fixture-tenant", soulHash: "so", userProjectionHash: "u", memoryProjectionHash: "m",
      entryRevisions: entries.map(e => artifactRef(e)), notebookSourceSet: { notebookId: "book", revisionId: "ss1" }, overlay: null,
      contextLimits: { maxEntries: 5, maxRelations: 2 }, createdAt: at },
    sourceSet: { tenantId: "fixture-tenant", notebookId: "book", revisionId: "ss1", sources: [] }, profile, indexRevision: "idx",
    chunkerRevision: "ch", analyzerRevision: "an", deletionGeneration: 0, now: "2026-02-01T00:00:00Z", allowDerivedLearnerContext: true };
  const byId = new Map(entries.map(e => [e.artifactId, e]));
  // The superseded entry is ranked first, as a lexical index would rank it for a query sharing its words.
  const hits = entries.map(e => ({ corpus: "wiki" as const, ref: artifactRef(e), contentHash: e.contentHash }));
  const receipt = admitRetrieval(ctx, "learner-context", hits, (_o, ref) =>
    ({ tenantId: "fixture-tenant", userId: "reader", visibility: "published", corpus: "wiki", entry: byId.get((ref as { artifactId: string }).artifactId)! }));
  assert.deepEqual(receipt.accepted.map(a => (a.ref as { artifactId: string }).artifactId), ["new"]);
});

test("the shared lifecycle predicate is the production rule", () => {
  assert.equal(retrievableLifecycle("confirmed", { confirmedByOwner: true, allowDerived: false }), true);
  assert.equal(retrievableLifecycle("confirmed", { confirmedByOwner: false, allowDerived: true }), false);
  assert.equal(retrievableLifecycle("active_derived", { confirmedByOwner: false, allowDerived: true }), true);
  assert.equal(retrievableLifecycle("active_derived", { confirmedByOwner: false, allowDerived: false }), false);
  for (const lifecycle of ["proposed", "contested", "superseded", "archived", "deleted"] as const)
    assert.equal(retrievableLifecycle(lifecycle, { confirmedByOwner: true, allowDerived: true }), false, lifecycle);
});

test("the evaluation never ranks a learner entry production would not admit", async () => {
  const corpus = loadEvalCorpus();
  const ineligible = new Set(corpus.sources.filter(s => s.corpus === "wiki" && s.status !== "confirmed").map(s => s.id));
  assert.deepEqual([...ineligible].sort(), ["w10", "w2", "w3", "w5", "w8"]);
  const run = await runEvaluation(corpus);
  for (const arm of run.arms) {
    if (arm.status !== "run") continue;
    for (const q of arm.queries) assert.ok(!q.ranking.some(id => ineligible.has(id)), `${arm.id} ${q.id}`);
  }
});

test("design-excluded cases are adjudicated in the report, not relabelled in the corpus", async () => {
  const { DESIGN_EXCLUDED } = await import("../evals/rag07/report.js");
  assert.deepEqual(DESIGN_EXCLUDED.map(d => d.id), ["W16", "W17", "W24"]);
  const corpus = loadEvalCorpus();
  // The labels stay as written (rag07-synthetic-1): each still expects its non-confirmed support.
  for (const id of ["W16", "W17", "W24"]) {
    const q = corpus.queries.find(x => x.id === id)!;
    assert.ok(q.supports.flat().some(([source]) => corpus.sources.find(s => s.id === source)!.status !== "confirmed"), id);
  }
  assert.equal(corpus.revision, "rag07-synthetic-1");
});
