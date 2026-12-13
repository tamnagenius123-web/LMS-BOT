import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(new URL("../scripts/run-student-browser-acceptance.mjs", import.meta.url));
const version = "00000000-0000-4000-8000-000000000001";
const run = (...args: string[]) => spawnSync(process.execPath, [runner, "--no-open", ...args], { encoding: "utf8" });

test("the offline operator dashboard pins the selected Worker and preserves an existing file", t => {
  const dir = mkdtempSync(join(tmpdir(), "student-acceptance-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "dashboard.html");
  const result = run("--version", version, "--dashboard", path);
  assert.equal(result.status, 0, result.stderr);
  const html = readFileSync(path, "utf8");
  assert.ok(html.includes(version));
  assert.ok(html.includes('href="https://lms-bot-gateway.tamnagenius123.workers.dev/"'));
  assert.notEqual(run("--version", version, "--gateway", "http://127.0.0.1", "--dashboard", path).status, 0);
  assert.equal(readFileSync(path, "utf8"), html);
});

test("invalid arguments fail without echoing their contents", () => {
  const marker = "synthetic-private-marker";
  for (const args of [
    ["--version", marker],
    ["--version", version, "--gateway", "https://example.invalid/" + marker],
    ["--version", version, "--gateway", "http://localhost/?" + marker],
    ["--version", version, "--gateway", "http://" + marker + "@localhost/"],
    ["--unknown-" + marker],
  ]) {
    const result = run(...args);
    assert.notEqual(result.status, 0);
    assert.ok(!(result.stderr + result.stdout).includes(marker));
  }
});
