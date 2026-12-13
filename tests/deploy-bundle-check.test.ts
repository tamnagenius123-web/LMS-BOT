import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// DEP02: the bundle check fails a Worker by name when wrangler cannot bundle it (naming the unresolved module) or when
// its bundle is over the size limit, and passes one that bundles and answers /health under workerd.
const script = new URL("../scripts/deploy/bundle-check.mjs", import.meta.url).pathname;
function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "bundle-check-fixture-"));
  const worker = (name: string, source: string) => {
    mkdirSync(join(root, name, "src"), { recursive: true });
    writeFileSync(join(root, name, "wrangler.toml"), `name = "${name}"\nmain = "src/index.ts"\ncompatibility_date = "2026-11-29"\n`);
    writeFileSync(join(root, name, "src", "index.ts"), source);
  };
  const health = (name: string) => `export default { fetch: (r: Request) => new URL(r.url).pathname === "/health"
  ? Response.json({ worker: "${name}", status: "ok" }) : new Response(null, { status: 404 }) };\n`;
  worker("fixture-good", health("fixture-good"));
  worker("fixture-planted", `import "lms-bot-planted-missing-module";\n` + health("fixture-planted"));
  return root;
}
const check = (root: string, ...extra: string[]) =>
  spawnSync(process.execPath, [script, "--root", root, ...extra], { encoding: "utf8", timeout: 240_000 });

test("a planted unresolvable import fails the check by Worker and module name; a sound Worker answers /health", t => {
  const root = fixtureRoot(); t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = check(root, "--workers", "fixture-good,fixture-planted");
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /^FAIL fixture-planted: wrangler deploy --dry-run exited 1; unresolved module\(s\): lms-bot-planted-missing-module$/m);
  assert.match(run.stdout, /^ok {3}fixture-good: [\d.]+ KiB raw, [\d.]+ KiB gzip \(limit 3072\.00 KiB gzip\), bundled in [\d.]+ s; workerd GET \/health 200 \{"worker":"fixture-good","status":"ok"\}$/m);
  assert.match(run.stdout, /^1\/2 Workers bundle and answer \/health; 1 failed$/m);
});

test("a bundle over the gzip limit fails by Worker name", t => {
  const root = fixtureRoot(); t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = check(root, "--workers", "fixture-good", "--no-smoke", "--gzip-limit-kib", "0.1");
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /^FAIL fixture-good: bundle [\d.]+ KiB gzip is over the 0\.10 KiB limit/m);
});
