import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
// @ts-expect-error The standalone CI receipt module is native JavaScript without declarations.
import * as api from "../formal/ci/formal-receipt.mjs";

test("the build reads only the receipt published for its checkout and formal run", t => {
  const temp = mkdtempSync(join(tmpdir(), "formal-receipt-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const env = { GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: "example/lms", GITHUB_JOB: "ci",
    GITHUB_WORKFLOW_REF: "example/lms/.github/workflows/ci.yml@refs/heads/main",
    GITHUB_EVENT_NAME: "push", GITHUB_RUN_ID: "17", GITHUB_RUN_ATTEMPT: "2", GITHUB_SHA: sha,
    RUNNER_TEMP: temp, GITHUB_ENV: join(temp, "next-step") };
  const run = api.formalRun(root, env);
  const receipt = { schemaVersion: 2, job: "ci", run, generatedAt: "2026-11-30T11:00:00Z", audits: [], certificates: [], conformanceReceipts: [] };
  assert.throws(() => api.readFormalReceipt(root, env, run, true), /missing/);
  const eventPath = join(temp, "event.json");
  writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: "0".repeat(40) } } }));
  assert.throws(() => api.verifyFormalBuild(root, {
    ...env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath,
  }), /missing formal receipt/, "an unavailable shallow base requires the same full check as the producer");
  const { path } = api.publishFormalReceipt(root, env, receipt);
  const digest = readFileSync(env.GITHUB_ENV, "utf8").trim().split("=")[1];
  const buildEnv = { ...env, LMS_FORMAL_RECEIPT_SHA256: digest };
  assert.deepEqual(api.readFormalReceipt(root, buildEnv, run, true), receipt);
  const next = api.formalRun(root, { ...env, GITHUB_RUN_ATTEMPT: "3" });
  assert.throws(() => api.readFormalReceipt(root, buildEnv, next, true), /missing/);
  writeFileSync(path, JSON.stringify({ ...receipt, job: "other" }));
  assert.throws(() => api.readFormalReceipt(root, buildEnv, run, true), /digest/);
  assert.throws(() => api.formalRun(root, { ...env, GITHUB_SHA: "0".repeat(40) }), /checkout/);
  assert.equal(api.readFormalReceipt(root, {}, api.formalRun(root, {}), false), null);
});
