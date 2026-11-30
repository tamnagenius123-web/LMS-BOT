import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

const moduleUrl = new URL("../formal/ci/formal-certificates.mjs", import.meta.url);
const load = () => import(moduleUrl.href);
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

test("changes confined to either certificate helper select the hosted Lean check", async () => {
  const { needsLean } = await import(new URL("../ci/affected/scope.mjs", import.meta.url).href);
  for (const path of ["formal/ci/formal-certificates.mjs", "formal/ci/formal-receipt.mjs"]) {
    assert.equal(needsLean([path], {}), true, path);
  }
});

function example() {
  const files: Record<string, string> = {
    "formal/M.lean": "model\n", "formal/P.lean": "proof\n",
    "docs/source.md": "authority\n", "impl/a.ts": "a\n", "impl/b.ts": "b\n",
    "tests/traces.json": "[]\n",
  };
  const audit = { statement: "M.Safe", proof: "M.safe", proofModule: "P",
    statementBody: "Expr.const True []", transitiveAxioms: ["propext"] };
  const claim = { id: "safe", claimRevision: 2, fmUnits: ["FM07.1"], status: "model-checked",
    statement: audit.statement, proof: audit.proof, model: "formal/M.lean",
    statementHash: sha(JSON.stringify([audit.statement, audit.statementBody])),
    modelSha256: sha(files["formal/M.lean"]!), modelDependencies: { "formal/P.lean": sha(files["formal/P.lean"]!) },
    implementation: ["impl/b.ts", "impl/a.ts"], fixture: "tests/traces.json", conformance: "not-run" };
  const evidence = { registry: { version: 1, toolchain: "leanprover/lean4:v4.19.0",
    sources: { "docs/source.md": sha(files["docs/source.md"]!) }, claims: [claim, { id: "optional", status: "deferred-optional" }] },
    audits: [audit], readFile: (path: string) => Buffer.from(files[path]!),
    run: { kind: "github", repository: "owner/repo", workflow: "owner/repo/.github/workflows/ci.yml@refs/heads/main",
      id: "123", attempt: "2", tree: "b".repeat(40), commit: "a".repeat(40) },
    generatedAt: "2026-11-30T08:00:00.000Z" };
  return { evidence, files, claim, audit };
}

test("only audited model claims receive certificates bound to the exact execution and current checkout", async () => {
  const { buildFormalCertificates, verifyFormalCertificates } = await load();
  const { evidence, files, claim } = example();
  const receipts = buildFormalCertificates(evidence);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].claimId, claim.id);
  assert.equal(receipts[0].statementHash, claim.statementHash);
  assert.equal(receipts[0].formalCheckCommit, evidence.run.commit);
  assert.equal(receipts[0].fixtureHash, sha(files["tests/traces.json"]!));
  assert.deepEqual(receipts[0].implementationPaths, ["impl/a.ts", "impl/b.ts"]);
  assert.equal(receipts[0].conformanceState, "not-run");
  assert.equal(receipts[0].sorryFree, true);
  assert.equal(verifyFormalCertificates(JSON.parse(JSON.stringify(receipts)), evidence), true);
  files["impl/a.ts"] = "a\r\n";
  assert.equal(verifyFormalCertificates(receipts, evidence), true);
  for (const path of Object.keys(files)) {
    const old = files[path]!;
    files[path] += "changed";
    assert.throws(() => verifyFormalCertificates(receipts, evidence), path);
    files[path] = old;
  }
  assert.throws(() => verifyFormalCertificates(receipts, { ...evidence, run: { ...evidence.run, attempt: "3" } }));
  assert.throws(() => verifyFormalCertificates([{ ...receipts[0], conformanceState: "passed" }], evidence));
});

test("audits must match the pinned statement, proof module and allowed transitive axioms", async () => {
  const { buildFormalCertificates } = await load();
  const { evidence, audit } = example();
  for (const audits of [[], [audit, audit], [{ ...audit, proof: "M.other" }],
    [{ ...audit, statementBody: "changed" }], [{ ...audit, proofModule: "Elsewhere" }],
    [{ ...audit, transitiveAxioms: ["sorryAx"] }], [{ ...audit, transitiveAxioms: ["M.assumed"] }]]) {
    assert.throws(() => buildFormalCertificates({ ...evidence, audits }));
  }
});

test("implementation identity requires distinct canonical repository paths", async () => {
  const { buildFormalCertificates } = await load();
  const { evidence, claim } = example();
  for (const path of ["../outside", "./impl/a.ts", "impl//a.ts", "C:/outside", "impl\\a.ts", "impl/a.ts"]) {
    claim.implementation = ["impl/a.ts", path];
    assert.throws(() => buildFormalCertificates(evidence));
  }
});

test("verification binds the source registry, generation time, run identity and full bounded fixture evidence", async () => {
  const { buildFormalCertificates, verifyFormalCertificates } = await load();
  const { evidence, files, claim } = example();
  const supporting = "tests/secondary.ts";
  files[supporting] = "trace\n";
  Object.assign(claim, { conformance: "observed-budget-subset-with-gaps", actionFixture: supporting });
  const receipts = buildFormalCertificates(evidence);
  assert.equal(receipts[0].conformanceState, "observed-budget-subset-with-gaps");
  assert.equal(receipts[0].supportingFixtures.actionFixture.sha256, sha(files[supporting]));
  for (const run of [{ ...evidence.run, tree: "c".repeat(40) }, { ...evidence.run, commit: "d".repeat(40) },
    { ...evidence.run, repository: "other/repo" }, { ...evidence.run, workflow: "other/workflow" },
    { ...evidence.run, id: "456" }]) {
    assert.throws(() => verifyFormalCertificates(receipts, { ...evidence, run }));
  }
  assert.throws(() => verifyFormalCertificates(receipts, { ...evidence, generatedAt: "2027-01-01T00:00:00.000Z" }));
  const sources = { ...evidence.registry.sources, [supporting]: sha(files[supporting]) };
  assert.throws(() => verifyFormalCertificates(receipts, { ...evidence, registry: { ...evidence.registry, sources } }));
  files[supporting] += "changed";
  assert.throws(() => verifyFormalCertificates(receipts, evidence));
});

test("a stable claim ID can adopt pins once and must advance its revision whenever its proposition changes", async () => {
  const { assertClaimRevisions } = await load();
  const { claim } = example();
  const check = (previous: object, current: object) =>
    assertClaimRevisions({ claims: [previous] }, { claims: [current] });
  const edited = { ...claim, statementHash: sha("revised proposition") };
  check({ id: claim.id }, claim);
  check(claim, { ...claim });
  check(claim, { ...edited, claimRevision: claim.claimRevision + 1 });
  check({ id: "unrelated" }, claim);
  assert.throws(() => check(claim, edited), /revision/i);
  assert.throws(() => check(claim, { ...claim, claimRevision: 1 }), /revision/i);
  assert.throws(() => check({ id: claim.id, statementHash: claim.statementHash }, claim));
  assert.throws(() => check(claim, { id: claim.id }));
});
