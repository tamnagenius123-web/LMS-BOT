import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const digest = (data) => hash(JSON.stringify(data));
const allowedAxioms = new Set(["Classical.choice", "Quot.sound", "propext"]);

function fileDigest(readFile, path) {
  assert.match(path, /^(?:[\w.-]+\/)*[\w.-]+$/u, "expected a repository-relative path");
  assert.ok(!path.split("/").some((part) => part === "." || part === ".."), path);
  return hash(readFile(path).toString("utf8").replaceAll("\r\n", "\n"));
}

function checkedManifest(readFile, pins) {
  return Object.fromEntries(Object.keys(pins).sort().map((path) => {
    const actual = fileDigest(readFile, path);
    assert.equal(actual, pins[path], path);
    return [path, actual];
  }));
}

// Evidence comes from the trusted runner: audited kernel output, checked-out files,
// verified execution identity, and the timestamp chosen by that same invocation.
export function buildFormalCertificates({ registry, audits, readFile, run, generatedAt }) {
  assert.match(registry.toolchain, /^leanprover\/lean4:v\d+\.\d+\.\d+$/u);
  assert.ok(Object.keys(registry.sources).length > 0, "no registered formal sources");
  const sourceManifestHash = digest(checkedManifest(readFile, registry.sources));
  assert.match(run.commit, /^[0-9a-f]{40}$/u);
  assert.match(run.tree, /^[0-9a-f]{40}$/u);
  assert.ok(["local", "github"].includes(run.kind), "unknown execution kind");
  if (run.kind === "github") {
    assert.match(run.id, /^[1-9]\d*$/u);
    assert.match(String(run.attempt), /^[1-9]\d*$/u);
    assert.ok(run.repository && run.workflow, "missing workflow provenance");
  }
  assert.equal(new Date(generatedAt).toISOString(), generatedAt, "expected a UTC generation timestamp");
  const proved = registry.claims.filter((claim) => claim.status === "model-checked");
  assert.equal(new Set(registry.claims.map((c) => c.id)).size, registry.claims.length, "duplicate claim");
  const auditByStatement = new Map(audits.map((row) => [row.statement, row]));
  assert.equal(auditByStatement.size, audits.length, "duplicate audited statement");
  assert.equal(proved.length, audits.length, "audits must match all proved claims");
  assert.equal(new Set(proved.map((claim) => claim.statement)).size, proved.length, "duplicate proved statement");

  return proved.map((claim) => {
    const audit = auditByStatement.get(claim.statement);
    assert.ok(audit, "missing audit for " + claim.id);
    assert.equal(audit.proof, claim.proof);
    assert.ok(typeof audit.statementBody === "string" && audit.statementBody.length > 0, "missing Lean proposition");
    const statementHash = digest([audit.statement, audit.statementBody]);
    assert.equal(statementHash, claim.statementHash, "Lean statement digest for " + claim.id);
    assert.ok(Number.isSafeInteger(claim.claimRevision) && claim.claimRevision > 0, "invalid claim revision");
    assert.ok(Array.isArray(claim.fmUnits) && claim.fmUnits.length > 0, "missing FM mapping");

    const modelSha256 = fileDigest(readFile, claim.model);
    assert.equal(modelSha256, claim.modelSha256, claim.model);
    const modelDependencies = checkedManifest(readFile, claim.modelDependencies ?? {});
    const proofPath = "formal/" + audit.proofModule.replaceAll(".", "/") + ".lean";
    assert.ok(proofPath === claim.model || Object.hasOwn(modelDependencies, proofPath), "unpinned proof module");
    assert.ok(Array.isArray(audit.transitiveAxioms), "missing transitive axiom audit");
    for (const axiom of audit.transitiveAxioms) assert.ok(allowedAxioms.has(axiom), "unapproved axiom: " + axiom);
    const transitiveAxioms = [...new Set(audit.transitiveAxioms)].sort();

    const implementationPaths = [...claim.implementation].sort();
    assert.ok(implementationPaths.length > 0 && new Set(implementationPaths).size === implementationPaths.length,
      "expected distinct implementation paths");
    const implementationDigest = digest(implementationPaths.map((path) => [path, fileDigest(readFile, path)]));
    assert.ok(["not-run", "observed-budget-subset-with-gaps"].includes(claim.conformance), "unsupported conformance state");
    const fixturePath = claim.fixture ?? null;
    assert.ok(fixturePath !== null || claim.conformance === "not-run", "observed conformance requires a fixture");
    const fixtureHash = fixturePath === null ? null : fileDigest(readFile, fixturePath);
    const supportingFixtures = Object.fromEntries(Object.keys(claim).filter((key) => key.endsWith("Fixture")).sort()
      .map((key) => [key, { path: claim[key], sha256: fileDigest(readFile, claim[key]) }]));
    return {
      certificateVersion: 1, claimId: claim.id, claimRevision: claim.claimRevision, fmUnits: [...claim.fmUnits],
      statementHash, proofName: audit.proof, modelPath: claim.model, modelSha256, modelDependencies,
      sourceManifestHash, leanToolchain: registry.toolchain, transitiveAxioms, sorryFree: true,
      formalCheckRunId: run.id, formalCheckCommit: run.commit, formalCheckRun: { ...run },
      implementationPaths, implementationDigest, fixturePath, fixtureHash, supportingFixtures,
      conformanceState: claim.conformance, generatedAt,
    };
  });
}

export function verifyFormalCertificates(certificates, evidence) {
  assert.deepEqual(certificates, buildFormalCertificates(evidence), "certificate does not match the audited checkout and execution");
  return true;
}

export function assertClaimRevisions(previousRegistry, currentRegistry) {
  const previousById = new Map(previousRegistry.claims.map((claim) => [claim.id, claim]));
  for (const current of currentRegistry.claims) {
    const previous = previousById.get(current.id);
    if (!previous || (!Object.hasOwn(previous, "statementHash") && !Object.hasOwn(previous, "claimRevision"))) continue;
    for (const entry of [previous, current]) {
      assert.match(entry.statementHash, /^[0-9a-f]{64}$/u, "missing or invalid statement hash for " + current.id);
      assert.ok(Number.isSafeInteger(entry.claimRevision) && entry.claimRevision > 0, "invalid claim revision for " + current.id);
    }
    const changed = current.statementHash !== previous.statementHash;
    assert.ok(changed ? current.claimRevision > previous.claimRevision : current.claimRevision >= previous.claimRevision,
      "claim revision must advance for a changed statement and must never decrease: " + current.id);
  }
}
