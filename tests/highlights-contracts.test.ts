import assert from "node:assert/strict";
import test from "node:test";
import { selectHighlights, type HighlightCandidate } from "../packages/contracts/src/highlights.js";
const ref = { tenantId: "t-demo", artifactId: "transcript-demo", revisionId: "r1",
  anchor: { kind: "time" as const, startSeconds: 10, endSeconds: 20 } };
const candidate: HighlightCandidate = { id: "h1", startSeconds: 10, endSeconds: 20,
  transcriptRef: ref, signals: [] };
test("selected spans cite transcript time and fit media", () => {
  const result = selectHighlights({ candidates: [candidate], media: { durationSeconds: 30 },
    policy: { select: xs => xs } });
  assert.equal(result.status, "selected");
});
test("rejects spans beyond media and spans without transcript time evidence", () => {
  assert.equal(selectHighlights({ candidates: [{ ...candidate, endSeconds: 31 }],
    media: { durationSeconds: 30 }, policy: { select: xs => xs } }).status, "refused");
  assert.equal(selectHighlights({ candidates: [{ ...candidate, transcriptRef: {
    ...ref, anchor: { kind: "body" } } }], media: { durationSeconds: 30 },
    policy: { select: xs => xs } }).status, "refused");
});
