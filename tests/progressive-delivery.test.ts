import assert from "node:assert/strict";
import test from "node:test";
import { addRefinement, applyGates, deliveryStatus, openDelivery, type QualityGateResult } from "../packages/core/src/progressive-delivery.js";

const hash = (n: number): string => n.toString(16).padStart(64, "0");
const gates = (failed: string | null): QualityGateResult[] => [
  "required-source", "source-attribution", "formula-correctness", "notation",
  "citation-integrity", "assignment-requirements", "draft-only", "human-approval",
].map(gate => ({ gate: gate as QualityGateResult["gate"], passed: gate !== failed }));

test("the first draft stays after a refinement and a failed gate blocks acceptance", () => {
  const opened = openDelivery({ revisionId: "r1", kind: "first-usable-draft", bodyHash: hash(1) });
  const refined = addRefinement(opened, { revisionId: "r2", kind: "refinement", bodyHash: hash(2) });
  const checked = applyGates(refined, gates("citation-integrity"));
  const status = deliveryStatus(checked);
  assert.equal(status.firstDraft.revisionId, "r1");
  assert.equal(status.latest.bodyHash, hash(2));
  assert.equal(status.accepted, false);
  assert.deepEqual(status.failedGates, ["citation-integrity"]);
  assert.equal(deliveryStatus(applyGates(refined, gates(null))).accepted, true);
});

test("a missing gate is not acceptance, and the first draft cannot be dropped", () => {
  const opened = openDelivery({ revisionId: "r1", kind: "first-usable-draft", bodyHash: hash(1) });
  assert.equal(deliveryStatus(opened).accepted, false);
  assert.equal(deliveryStatus(opened).firstDraft.bodyHash, hash(1));
  assert.throws(() => openDelivery({ revisionId: "r1", kind: "refinement", bodyHash: hash(1) }), /sha256|kind/);
});
