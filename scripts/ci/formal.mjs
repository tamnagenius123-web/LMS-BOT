import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url));
const formal = resolve(root, "formal");
const read = (path) => readFileSync(resolve(root, path), "utf8").replaceAll("\r\n", "\n");
const hash = (path) => createHash("sha256").update(read(path)).digest("hex");
const registry = JSON.parse(read("formal/claims.json"));
const pin = read("formal/lean-toolchain").trim();
assert.equal(registry.version, 1);
assert.equal(registry.toolchain, pin);
const version = /^leanprover\/lean4:v(\d+\.\d+\.\d+)$/.exec(pin)?.[1];
assert.ok(version, "expected a pinned Lean release");
const installed = execFileSync("lean", ["--version"], { cwd: formal, encoding: "utf8" });
assert.ok(installed.includes(`(version ${version},`), `expected ${pin}, got ${installed}`);
const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
for (const [path, expected] of Object.entries(registry.sources)) assert.equal(hash(path), expected, path);

const pairs = [];
// Bind public claim IDs to reviewer-selected propositions independently of submitted proofs.
const challenges = {
  canonical_memory_consumption_safe: "LmsBot.Memory.CanonicalMemoryConsumptionSafe",
  promotion_preserves_boundary: "LmsBot.Promotion.PromotionPreservesBoundary",
  governed_execution_preserves_exposure: "LmsBot.Budget.GovernedExecutionPreservesExposure",
  indexed_retrieval_refines_reference: "LmsBot.Retrieval.IndexedRetrievalRefinesReference",
};
assert.deepEqual(registry.claims.map((claim) => claim.id), Object.keys(challenges));
for (const claim of registry.claims) {
  assert.ok(["proposed", "deferred-optional", "statement-only", "model-checked"].includes(claim.status), claim.id);
  if (claim.id === "governed_execution_preserves_exposure") {
    assert.equal(claim.status, "model-checked", claim.id);
    assert.equal(claim.conformance, "observed-budget-subset-with-gaps", claim.id);
    assert.equal(claim.fixture, "tests/formal-conformance/budget-traces.json", claim.id);
    assert.equal(claim.actionFixture, "tests/formal-conformance/action-traces.json", claim.id);
  } else {
    assert.equal(claim.conformance, "not-run", "a TypeScript conformance claim requires its own replay runner");
  }
  for (const path of claim.implementation) assert.ok(existsSync(resolve(root, path)), path);
  const formalized = ["statement-only", "model-checked"].includes(claim.status);
  assert.equal(typeof claim.statement === "string", formalized, claim.id);
  assert.equal(typeof claim.proof === "string", claim.status === "model-checked", claim.id);
  if (formalized) {
    assert.equal(claim.statement, challenges[claim.id], claim.id);
    const module = claim.statement.split(".").slice(0, -1).join("/");
    assert.equal(claim.model, `formal/${module}.lean`, claim.id);
    if (claim.status === "model-checked") {
      assert.match(claim.proof, /^LmsBot(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/);
      assert.ok(claim.proof.endsWith("." + claim.id), "unexpected proof name: " + claim.id);
    }
    assert.ok(claim.assumptions.length > 0, claim.id);
    assert.equal(hash(claim.model), claim.modelSha256, "pinned model/statement changed: " + claim.id);
    const dependencies = claim.modelDependencies ?? {};
    const required = claim.id === "governed_execution_preserves_exposure" ? ["formal/LmsBot/ActionTrace.lean"] : [];
    assert.deepEqual(Object.keys(dependencies), required, "expected model dependencies for " + claim.id);
    for (const [path, digest] of Object.entries(dependencies)) assert.equal(hash(path), digest, path);
    pairs.push(claim.statement, claim.proof ?? "-");
  }
}
assert.ok(pairs.length, "no formal statements were selected");
const lake = (args) => execFileSync("lake", args, { cwd: formal, stdio: "inherit" });
lake(["--wfail", "build"]);
lake(["env", "lean", "-DwarningAsError=true", "--run", "Audit.lean", ...pairs]);
execFileSync(process.execPath, ["--import", "tsx", "tests/formal-conformance/budget.ts"], { cwd: root, stdio: "inherit" });
execFileSync(process.execPath, ["--import", "tsx", "tests/formal-conformance/budget-boundaries.ts"], { cwd: root, stdio: "inherit" });
execFileSync(process.execPath, ["--import", "tsx", "tests/formal-conformance/actions.ts"], { cwd: root, stdio: "inherit" });
console.log(`Formal check at checkout ${sha}, ${pin}`);
for (const claim of registry.claims) console.log(`${claim.id}: ${claim.status}; TS conformance: ${claim.conformance}`);
