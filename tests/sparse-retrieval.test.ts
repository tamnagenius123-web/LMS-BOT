import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact, type EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { LearnerEntry, LearnerScope } from "../packages/contracts/src/learner-memory.js";
import {
  assertSparseAnchor, assertSparseBlock, assertSparseOriginal, assertSparseRetrievalReceipt,
  type SparseAnchor, type SparseBlock, type SparseRetrievalReceipt,
} from "../packages/contracts/src/sparse-retrieval.js";

const now = "2026-11-29T00:00:00Z";
const scope = { kind: "course", courseKey: "course-a" } satisfies LearnerScope;
const entry = {
  tenantId: "tenant-a", artifactId: "learner-a", revisionId: "r2",
  schemaVersion: "1", kind: "learner-entry", observedAt: now, contentHash: "hash-r2",
  provenance: { state: "user-confirmed", userId: "user-a", confirmedAt: now },
  state: "complete",
  producer: { pluginId: "fixture", version: "1", runId: "run-a", release: "fixture" },
  inputRefs: [], evidenceRefs: [],
  data: {
    entryKind: "preference", scope, statement: "Prefer examples",
    epistemicState: "self_report", lifecycle: "confirmed",
    confirmation: { userId: "user-a", revisionId: "r2", contentHash: "hash-r2", confirmedAt: now },
    validFrom: null, validUntil: null, evidenceWindow: null, supersedes: [],
    contradictedBy: [], alternatives: [], sourceStatus: "not_applicable",
  },
} satisfies LearnerEntry;

const original = {
  ...entry, artifactId: "notice-a", revisionId: "r7", kind: "notice",
  provenance: { state: "original", sourceLocator: "fixture://notice-a" },
  data: "The meeting is not Friday.",
} satisfies Artifact<string>;
const sourceRef = { ...artifactRef(original), anchor: { kind: "body" } } satisfies EvidenceRef;
const anchor: SparseAnchor = { scope, entryRef: artifactRef(entry), contentHash: entry.contentHash };
const block: SparseBlock = {
  blockRef: { tenantId: "tenant-a", artifactId: "block-a", revisionId: "b3" },
  scope, interval: { from: now, until: now }, conceptIds: ["concept-a"], entityIds: [],
  synopsis: "Friday meeting", provenance: { state: "derived", method: "fixture-summary" },
  lifecycle: "current", deletionGeneration: 2, estimatedTokens: 20,
  leaves: [
    { kind: "source", ref: sourceRef },
    { kind: "episode", ref: { tenantId: "tenant-a", sessionId: "session-a", turnRevision: "t3" } },
  ],
};
const receipt: SparseRetrievalReceipt = {
  tenantId: "tenant-a", scope, query: "  같은 방식으로 정리해 줘  ", intentEstimate: "example-led",
  anchorRefs: [anchor.entryRef],
  blockRefs: [block.blockRef, { ...block.blockRef, artifactId: "block-b" }],
  leaves: block.leaves,
  exclusions: [{ ref: { ...anchor.entryRef, revisionId: "r1" }, reason: "superseded" }],
  routingPreset: "lexical-first", modelRoute: null,
  snapshotId: "snapshot-2", indexRevision: "index-4", deletionGeneration: 2,
  tokenUse: { kind: "estimated", count: 20 },
};

test("a sparse anchor pins an exact confirmed learner revision, hash and scope", () => {
  const before = structuredClone({ anchor, entry });
  assertSparseAnchor(anchor, entry);
  assert.deepEqual({ anchor, entry }, before);
  assert.throws(() => assertSparseAnchor({ ...anchor, contentHash: "wrong" }, entry), /exact learner/);
  assert.throws(() => assertSparseAnchor({ ...anchor, scope: { kind: "user" } }, entry), /exact learner/);
  assert.throws(() => assertSparseAnchor({
    ...anchor, entryRef: { ...anchor.entryRef, revisionId: "r1" },
  }, entry), /exact learner/);
  assert.throws(() => assertSparseAnchor(anchor, {
    ...entry, data: { ...entry.data, confirmation: { ...entry.data.confirmation, contentHash: "old" } },
  }), /stale confirmation/);
  assert.throws(() => assertSparseAnchor(anchor, {
    ...entry, data: { ...entry.data, confirmation: { ...entry.data.confirmation, revisionId: "r1" } },
  }), /stale confirmation/);
  const sourceAsEntry = { ...entry, ...artifactRef(original), kind: original.kind };
  assert.throws(() => assertSparseAnchor({ ...anchor, entryRef: sourceRef }, sourceAsEntry), /not a learner-entry/);
});

test("a derived synopsis preserves the exact original citation target", () => {
  const roundTrip = JSON.parse(JSON.stringify(block)) as SparseBlock;
  const before = structuredClone(roundTrip);
  assertSparseBlock(roundTrip);
  assert.deepEqual(roundTrip, before);
  assertSparseOriginal(sourceRef, original);
  assert.equal(original.data, "The meeting is not Friday.");
  assert.throws(() => assertSparseOriginal(sourceRef, {
    ...original, provenance: { state: "derived", method: "fixture-summary" },
  }), /untransformed original/);
  assert.throws(() => assertSparseOriginal(sourceRef, { ...original, revisionId: "r8" }), /wrong original/);
  const mislabeled = { ...block, provenance: entry.provenance };
  assert.throws(() => assertSparseBlock(mislabeled as unknown as SparseBlock), /derived provenance/);
});

test("a sparse block rejects malformed, noncanonical and foreign references", () => {
  for (const [ref, error] of [
    [{ ...sourceRef, revisionId: " r7" }, /normalized identifier/],
    [{ ...sourceRef, revisionId: "e\u0301" }, /normalized identifier/],
    [{ ...sourceRef, tenantId: "tenant-b" }, /cross-tenant/],
    [{ ...sourceRef, anchor: { kind: "span", start: 4, end: 2 } }, /invalid evidence anchor/],
  ] satisfies [EvidenceRef, RegExp][]) {
    assert.throws(() => assertSparseBlock({ ...block, leaves: [{ kind: "source", ref }] }), error);
  }
});

test("a receipt preserves original query bytes, selection order and revision pins", () => {
  const roundTrip = JSON.parse(JSON.stringify(receipt)) as SparseRetrievalReceipt;
  assertSparseRetrievalReceipt(roundTrip);
  assert.deepEqual(roundTrip, receipt);
  assertSparseRetrievalReceipt({ ...receipt, tokenUse: { kind: "measured", count: 17 } });
  assertSparseRetrievalReceipt({ ...receipt, anchorRefs: [], blockRefs: [], leaves: [], tokenUse: null });
});

test("a receipt rejects missing pins, foreign scope and invalid token counts", () => {
  assert.throws(() => assertSparseRetrievalReceipt({ ...receipt, snapshotId: "" }), /normalized identifier/);
  const { indexRevision: _omitted, ...missingIndex } = receipt;
  assert.throws(() => assertSparseRetrievalReceipt(missingIndex as SparseRetrievalReceipt), /normalized identifier/);
  assert.throws(() => assertSparseRetrievalReceipt({ ...receipt, deletionGeneration: -1 }), /nonnegative integer/);
  assert.throws(() => assertSparseRetrievalReceipt({
    ...receipt, leaves: [{ kind: "episode", ref: { tenantId: "tenant-b", sessionId: "s", turnRevision: "t" } }],
  }), /cross-tenant/);
  assert.throws(() => assertSparseRetrievalReceipt({
    ...receipt, blockRefs: [block.blockRef, block.blockRef],
  }), /duplicate sparse revision/);
  assert.throws(() => assertSparseRetrievalReceipt({
    ...receipt, tokenUse: { kind: "measured", count: 1.5 },
  }), /nonnegative integer/);
});
