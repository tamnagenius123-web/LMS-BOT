import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { assertClaimRevisions, buildFormalCertificates } from "../../formal/ci/formal-certificates.mjs";
import { formalRun, publishFormalReceipt } from "../../formal/ci/formal-receipt.mjs";
import { conformanceChangedPaths, runConformanceFixtures, selectConformanceClaims } from "../../formal/ci/conformance-plan.mjs";
import { buildConformanceReceipts } from "../../formal/ci/conformance-receipts.mjs";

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
const run = formalRun(root, process.env);
const previous = execFileSync("git", ["show", "HEAD^1:formal/claims.json"], { cwd: root, encoding: "utf8" });
assertClaimRevisions(JSON.parse(previous), registry);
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
    for (const [path, digest] of Object.entries(dependencies)) assert.equal(hash(path), digest, path);
    pairs.push(claim.statement, claim.proof ?? "-");
  }
}
assert.ok(pairs.length, "no formal statements were selected");
const lake = (args) => execFileSync("lake", args, { cwd: formal, stdio: "inherit" });
lake(["--wfail", "build"]);
const leanOutput = args => execFileSync("lake", ["env", "lean", ...args],
  { cwd: formal, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const auditOutput = leanOutput(["-DwarningAsError=true", "--run", "Audit.lean", ...pairs]);
const audits = auditOutput.split(/\r?\n/).filter(line => line.startsWith("FM07_AUDIT "))
  .map(line => JSON.parse(line.slice("FM07_AUDIT ".length)));

// Ask Lean for the resolved imports so comments, multiline imports, or an indirect import
// cannot silently drop a local definition from the pinned proof/model source set.
const toolchainLib = resolve(leanOutput(["--print-prefix"]).trim(), "lib/lean");
const projectLib = resolve(formal, ".lake/build/lib/lean");
function within(base, file) {
  const path = relative(base, file);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}
for (const audit of audits) {
  const claim = registry.claims.find(item => item.statement === audit.statement && item.proof === audit.proof);
  assert.ok(claim, "unexpected Lean audit declaration");
  assert.match(audit.proofModule, /^LmsBot(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/);
  const pending = [claim.model, "formal/" + audit.proofModule.replaceAll(".", "/") + ".lean"];
  const sources = new Set();
  while (pending.length) {
    const source = pending.pop();
    if (sources.has(source)) continue;
    sources.add(source);
    const deps = leanOutput(["--deps", resolve(root, source)]).trim();
    for (const entry of deps.split(/\r?\n/).filter(Boolean)) {
      const file = resolve(formal, entry);
      if (within(toolchainLib, file)) continue;
      assert.ok(within(projectLib, file) && file.endsWith(".olean"), "unregistered Lean import location");
      pending.push("formal/" + relative(projectLib, file).split(sep).join("/").replace(/\.olean$/, ".lean"));
    }
  }
  sources.delete(claim.model);
  assert.deepEqual([...sources].sort(), Object.keys(claim.modelDependencies ?? {}).sort(), "incomplete local import closure: " + claim.id);
}
const selectedIds = selectConformanceClaims(registry, conformanceChangedPaths(root, process.env));
const observations = runConformanceFixtures(registry, selectedIds, args => {
  const output = execFileSync(process.execPath, ["--import", "tsx", ...args],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  process.stdout.write(output);
  return output;
});
const generatedAt = new Date().toISOString();
const certificates = buildFormalCertificates({ registry, audits, run, generatedAt, readFile: path => readFileSync(resolve(root, path)) });
const conformanceReceipts = buildConformanceReceipts({ certificates, observations, selectedIds, run, executedAt: generatedAt });
const certificateJson = JSON.stringify(certificates);
console.log(`Formal check at checkout ${run.commit}, ${pin}`);
console.log("FM07_CERTIFICATES_SHA256 " + createHash("sha256").update(certificateJson).digest("hex"));
console.log("FM07_CERTIFICATES " + certificateJson);
console.log("FM07_CONFORMANCE " + JSON.stringify(conformanceReceipts));
if (run.kind === "github") {
  const { sha256 } = publishFormalReceipt(root, process.env, { schemaVersion: 2, job: "ci", run, generatedAt, audits, certificates, conformanceReceipts });
  console.log("FM07_RECEIPT " + JSON.stringify({ run, job: "ci", sha256, count: certificates.length }));
}
for (const claim of registry.claims) console.log(`${claim.id}: ${claim.status}; TS conformance: ${claim.conformance}`);
