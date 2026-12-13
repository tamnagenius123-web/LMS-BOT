import assert from "node:assert/strict";
import test from "node:test";
import { diagnoseWeakness } from "../packages/core/src/weakness-diagnosis.js";
import { responseEntry, validatedItemsFor } from "./exam-items-fixture.js";

const input = {
  tenantId: "tenant-a",
  courseKey: "calc",
  createdAt: "2026-11-30T00:00:00Z",
  responses: [
    responseEntry({ itemId: "a", outcome: "incorrect" as const, answeredAt: "2026-11-29T01:00:00Z", topic: "derivatives", kind: "quiz" as const }),
    responseEntry({ itemId: "b", outcome: "correct" as const, answeredAt: "2026-11-29T01:00:00Z", topic: "limits", kind: "quiz" as const }),
    responseEntry({ itemId: "c", outcome: "skipped" as const, answeredAt: "2026-11-29T01:05:00Z", topic: "derivatives", kind: "quiz" as const }),
  ],
};
const withItems = { ...input, items: validatedItemsFor(input.responses) };

test("a missed topic becomes a proposed memory entry and a question, and a correct topic does not", async () => {
  const found = await diagnoseWeakness(withItems);
  assert.equal(found.length, 1);
  const diagnosis = found[0];
  assert.equal(diagnosis?.topic, "derivatives");
  assert.equal(diagnosis?.missed, 2);
  assert.equal(diagnosis?.attempts, 2);
  assert.match(diagnosis?.feedback ?? "", /\?$/);
  assert.equal(diagnosis?.proposal.candidate.data.lifecycle, "proposed");
  assert.equal(diagnosis?.proposal.candidate.data.confirmation, null);
  assert.equal(diagnosis?.proposal.candidate.data.statement.includes("limits"), false);
});

test("the same log proposes the same operation and hash again", async () => {
  const [first] = await diagnoseWeakness(withItems);
  const [second] = await diagnoseWeakness(withItems);
  assert.equal(first?.proposal.operationId, second?.proposal.operationId);
  assert.equal(first?.proposal.candidate.contentHash, second?.proposal.candidate.contentHash);
  assert.equal((await diagnoseWeakness({ ...withItems, responses: [] })).length, 0);
});
