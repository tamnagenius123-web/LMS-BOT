import assert from "node:assert/strict";
import test from "node:test";
import { validateLearnerSnapshot } from "../packages/core/src/learner-snapshot.js";
const snapshot = { snapshotId: "s1", tenantId: "t", soulHash: "soul", userProjectionHash: "u", memoryProjectionHash: "m",
  entryRevisions: [{ tenantId: "t", artifactId: "entry", revisionId: "r1" }], notebookSourceSet: null, overlay: null,
  contextLimits: { maxEntries: 10, maxRelations: 20 }, createdAt: "2026-11-30T00:00:00Z" };
test("snapshot pins immutable confirmed references and remains usable without deletions", () => {
  assert.equal(validateLearnerSnapshot(snapshot, [], "bounded context", 100).status, "valid");
});
test("deleted inputs and oversized context stop reuse", () => {
  assert.deepEqual(validateLearnerSnapshot(snapshot, [{ operationId: "d1", tenantId: "t", entryId: "entry",
    recordedAt: "2026-11-30T00:00:00Z", status: "pending", includeEpisodes: false }], "x", 100),
    { status: "refused", reason: "deleted_input" });
  assert.deepEqual(validateLearnerSnapshot(snapshot, [], "long context", 1),
    { status: "refused", reason: "context_overflow" });
});
