import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Native JavaScript shared by the standalone formal and build runners.
import { buildConformanceReceipts, verifyConformanceReceipts } from "../formal/ci/conformance-receipts.mjs";

const run = { id: "25", commit: "a".repeat(40) };
const certificate = {
  claimId: "budget", claimRevision: 1, statementHash: "1".repeat(64), modelSha256: "2".repeat(64),
  implementationDigest: "3".repeat(64), implementationPaths: ["core.ts", "meter.ts"],
  fixturePath: "budget.json", fixtureHash: "4".repeat(64), formalCheckRunId: run.id, formalCheckCommit: run.commit,
};
const observed = {
  claimId: "budget", productionModulePaths: ["meter.ts"], observedTraceCount: 3, matchedTraceCount: 2,
  mismatchCount: 1, excludedTraceCount: 0, knownGaps: ["Repeated settlement."], status: "observed-with-gaps",
};
const evidence = { certificates: [certificate], selectedIds: ["budget"], run, executedAt: "2026-11-30T12:00:00.000Z" };

test("the build rejects stale implementation, fixture, statement, and run identities", () => {
  const receipts = buildConformanceReceipts({ ...evidence, observations: [observed] });
  verifyConformanceReceipts(receipts, evidence);
  for (const field of ["implementationDigest", "fixtureHash", "statementHash", "commitSha", "testRunId"]) {
    assert.throws(() => verifyConformanceReceipts([{ ...receipts[0], [field]: "stale" }], evidence));
  }
  assert.throws(() => verifyConformanceReceipts([], evidence));
  assert.throws(() => verifyConformanceReceipts(receipts, { ...evidence, selectedIds: [] }));
  assert.deepEqual(buildConformanceReceipts({ ...evidence, selectedIds: [], observations: [] }), []);
});

test("only measured, classified observations from the selected production fixture can be reported", () => {
  for (const change of [{ status: "failed" }, { observedTraceCount: 100 }, { excludedTraceCount: -1 },
    { knownGaps: [] }, { productionModulePaths: ["unregistered.ts"] }, { status: "fixture-passed" }]) {
    assert.throws(() => buildConformanceReceipts({ ...evidence, observations: [{ ...observed, ...change }] }));
  }
  assert.throws(() => buildConformanceReceipts({ ...evidence, observations: [observed, observed] }));
  const fixtureOnly = { ...observed, status: "fixture-passed", observedTraceCount: 0, matchedTraceCount: 0, mismatchCount: 0,
    knownGaps: ["The fixture exercises the gateway without a model comparator."] };
  const [receipt] = buildConformanceReceipts({ ...evidence, observations: [fixtureOnly] });
  assert.equal(receipt.matchedTraceCount, 0);
  assert.deepEqual(receipt.productionModulePaths, ["meter.ts"]);
});
