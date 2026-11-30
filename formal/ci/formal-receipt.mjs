import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { needsLean } from "../../ci/affected/scope.mjs";
import { conformanceChangedPaths, selectConformanceClaims } from "./conformance-plan.mjs";
import { verifyConformanceReceipts } from "./conformance-receipts.mjs";
import { verifyFormalCertificates } from "./formal-certificates.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

export function formalRun(root, env) {
  const [commit, tree] = execFileSync("git", ["rev-parse", "HEAD", "HEAD^{tree}"],
    { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/);
  if (env.GITHUB_ACTIONS !== "true") return { kind: "local", id: null, attempt: null, commit, tree, repository: null, workflow: null };
  assert.equal(commit, env.GITHUB_SHA, "formal run checkout differs from GitHub SHA");
  assert.match(env.GITHUB_REPOSITORY ?? "", /^[\w.-]+\/[\w.-]+$/);
  assert.ok(env.GITHUB_WORKFLOW_REF?.startsWith(env.GITHUB_REPOSITORY + "/.github/workflows/ci.yml@refs/"), "unexpected formal workflow");
  assert.equal(env.GITHUB_JOB, "ci");
  assert.match(env.GITHUB_RUN_ID ?? "", /^[1-9]\d*$/);
  assert.match(env.GITHUB_RUN_ATTEMPT ?? "", /^[1-9]\d*$/);
  return { kind: "github", id: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, commit, tree,
    repository: env.GITHUB_REPOSITORY, workflow: env.GITHUB_WORKFLOW_REF };
}

function receiptPath(root, env, run) {
  assert.ok(isAbsolute(env.RUNNER_TEMP ?? ""), "missing runner temp directory");
  const temp = realpathSync(env.RUNNER_TEMP);
  const location = relative(realpathSync(root), temp);
  assert.ok(isAbsolute(location) || location === ".." || location.startsWith(".." + sep), "runner temp must be outside checkout");
  return join(temp, `lms-formal-${run.id}-${run.attempt}-${run.commit}.json`);
}

export function publishFormalReceipt(root, env, receipt) {
  assert.equal(receipt.run.kind, "github", "local diagnostics cannot publish a formal CI receipt");
  const path = receiptPath(root, env, receipt.run);
  const bytes = Buffer.from(JSON.stringify(receipt) + "\n");
  writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
  const sha256 = digest(bytes);
  appendFileSync(env.GITHUB_ENV, `LMS_FORMAL_RECEIPT_SHA256=${sha256}\n`);
  return { path, sha256 };
}

export function readFormalReceipt(root, env, run, required) {
  if (run.kind !== "github") return null;
  const path = receiptPath(root, env, run);
  if (!existsSync(path)) {
    assert.ok(!required && !env.LMS_FORMAL_RECEIPT_SHA256, "missing formal receipt for this run");
    return null;
  }
  const bytes = readFileSync(path);
  assert.equal(digest(bytes), env.LMS_FORMAL_RECEIPT_SHA256, "formal receipt digest mismatch");
  const receipt = JSON.parse(bytes);
  assert.equal(receipt.schemaVersion, 2);
  assert.equal(receipt.job, "ci");
  assert.deepEqual(receipt.run, run, "formal receipt identity mismatch");
  return receipt;
}

export function verifyFormalBuild(root, env) {
  // Local/standalone builds have no formal CI handoff. In the ci job use the
  // same scoped-check decision as its producer, independent of any receipt path.
  if (env.GITHUB_ACTIONS !== "true" || env.GITHUB_JOB !== "ci"
    || !env.GITHUB_WORKFLOW_REF?.startsWith(env.GITHUB_REPOSITORY + "/.github/workflows/ci.yml@")) return;
  const run = formalRun(root, env);
  const readFile = path => readFileSync(join(root, path));
  const registry = JSON.parse(readFile("formal/claims.json"));
  const files = conformanceChangedPaths(root, env);
  const receipt = readFormalReceipt(root, env, run, needsLean(files, registry));
  if (!receipt) return;
  verifyFormalCertificates(receipt.certificates, { registry, readFile, run, generatedAt: receipt.generatedAt, audits: receipt.audits });
  const selectedIds = selectConformanceClaims(registry, files);
  verifyConformanceReceipts(receipt.conformanceReceipts, {
    certificates: receipt.certificates, selectedIds, run, executedAt: receipt.generatedAt,
  });
  console.log("FM07_CONFORMANCE_VERIFIED " + JSON.stringify({ run, selectedIds, sha256: env.LMS_FORMAL_RECEIPT_SHA256 }));
  console.log("FM07_BUILD_VERIFIED " + JSON.stringify({ run, sha256: env.LMS_FORMAL_RECEIPT_SHA256, count: receipt.certificates.length }));
}
