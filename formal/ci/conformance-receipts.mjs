import assert from "node:assert/strict";

// The producer supplies observations only after the named fixture exits successfully.
// The build independently supplies the verified certificates and the affected claim IDs.
export function buildConformanceReceipts({ certificates, observations, selectedIds, run, executedAt }) {
  assert.equal(new Date(executedAt).toISOString(), executedAt);
  const byClaim = new Map(observations.map(row => [row.claimId, row]));
  assert.equal(byClaim.size, observations.length, "duplicate conformance observation");
  assert.deepEqual([...byClaim.keys()].sort(), [...selectedIds].sort(), "missing or unexpected fixture execution");
  return selectedIds.map(claimId => {
    const certificate = certificates.find(cert => cert.claimId === claimId);
    assert.ok(certificate, "no verified certificate for " + claimId);
    assert.equal(certificate.formalCheckRunId, run.id);
    assert.equal(certificate.formalCheckCommit, run.commit);
    assert.ok(certificate.fixturePath && certificate.fixtureHash, "missing named fixture");
    const { productionModulePaths, observedTraceCount, matchedTraceCount, mismatchCount,
      excludedTraceCount, knownGaps, status } = byClaim.get(claimId);
    assert.ok(Array.isArray(productionModulePaths) && productionModulePaths.length > 0);
    assert.equal(new Set(productionModulePaths).size, productionModulePaths.length);
    assert.ok(productionModulePaths.every(path => certificate.implementationPaths.includes(path)), "unregistered production module");
    for (const count of [observedTraceCount, matchedTraceCount, mismatchCount, excludedTraceCount]) {
      assert.ok(Number.isSafeInteger(count) && count >= 0, "invalid trace count");
    }
    assert.equal(observedTraceCount, matchedTraceCount + mismatchCount, "unclassified observations");
    assert.ok(Array.isArray(knownGaps) && knownGaps.length > 0 && knownGaps.every(gap => typeof gap === "string" && gap.trim()),
      "bounded fixture results must describe their gaps");
    // The current registry has no approved fully conformant claim.
    assert.equal(status, observedTraceCount > 0 ? "observed-with-gaps" : "fixture-passed", "invalid fixture outcome");
    return {
      claimId, claimRevision: certificate.claimRevision, statementHash: certificate.statementHash,
      modelSha256: certificate.modelSha256, implementationDigest: certificate.implementationDigest,
      fixturePath: certificate.fixturePath, fixtureHash: certificate.fixtureHash, productionModulePaths: [...productionModulePaths].sort(),
      testRunId: run.id, commitSha: run.commit, observedTraceCount, matchedTraceCount, mismatchCount,
      excludedTraceCount, knownGaps, status, executedAt,
    };
  });
}

export function verifyConformanceReceipts(receipts, evidence) {
  const expected = buildConformanceReceipts({ ...evidence, observations: receipts });
  assert.deepEqual(receipts, expected, "fixture receipt differs from the current checkout or execution");
}
