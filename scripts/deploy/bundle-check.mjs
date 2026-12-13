#!/usr/bin/env node
// DEP02: bundle each Worker the way `wrangler deploy` will, before the owner's redeploy, and smoke the bundle locally.
//   node scripts/deploy/bundle-check.mjs [--workers gateway,collector] [--root workers] [--no-smoke] [--gzip-limit-kib 3072]
//
// For each Worker directory (<root>/<name>/wrangler.toml):
//   1. `wrangler deploy --dry-run --outdir <tmp>` with the pinned wrangler. A dry run makes no Cloudflare call; the
//      environment is scrubbed of Cloudflare credentials so nothing could authenticate. A bundling error fails the
//      Worker and names the modules esbuild could not resolve.
//   2. The bundle's gzip size against the Workers script size limit (3 MiB compressed on the Free plan, the stricter
//      of the two published limits; the Paid plan allows 10 MiB).
//   3. `wrangler dev <bundle> --no-bundle --local`: the dry-run output itself starts under the pinned workerd with the
//      Worker's declared bindings simulated locally, and GET /health must answer 200 {"worker": <name>, "status": "ok"}.
// Never runs `wrangler deploy` without --dry-run, `wrangler login`, or anything that needs an account.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : fallback; };
const repo = resolve(new URL("../..", import.meta.url).pathname);
const root = resolve(flag("root", join(repo, "workers")));
const names = flag("workers", "") ? flag("workers").split(",") : readdirSync(root).filter(n => existsSync(join(root, n, "wrangler.toml"))).sort();
const gzipLimit = Number(flag("gzip-limit-kib", "3072")) * 1024;
const smoke = !args.includes("--no-smoke");
const wranglerBin = join(createRequire(join(repo, "package.json")).resolve("wrangler/package.json"), "..", "bin", "wrangler.js");

// No credentials, no telemetry, no update notice: nothing here may reach an account.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLOUDFLARE_|CF_)/.test(k)));
Object.assign(env, { WRANGLER_SEND_METRICS: "false", NO_UPDATE_NOTIFIER: "1", FORCE_COLOR: "0" });

function run(argv, cwd, { timeoutMs = 300_000 } = {}) {
  return new Promise(done => {
    const child = spawn(process.execPath, [wranglerBin, ...argv], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", d => { out += d; });
    child.stderr.on("data", d => { out += d; });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", code => { clearTimeout(timer); done({ code, out: plain(out) }); });
  });
}
const freePort = () => new Promise((ok, fail) => {
  const server = createServer().listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => ok(port)); }).on("error", fail);
});
// wrangler colours its output even off a TTY; reports here are plain text.
const plain = text => text.replace(/\x1b\[[0-9;]*m/g, "");
const kib = bytes => (bytes / 1024).toFixed(2) + " KiB";
// esbuild names each missing module: `Could not resolve "x"`; workerd names one it cannot load: `No such module "x"`.
const missing = text => [...new Set([...text.matchAll(/(?:Could not resolve|No such module) "([^"]+)"/g)].map(m => m[1]))];

async function smokeHealth(name, dir, main) {
  const port = await freePort();
  const child = spawn(process.execPath, [wranglerBin, "dev", main, "--no-bundle", "--local", "--ip", "127.0.0.1", "--port", String(port),
    "--inspector-port", "0", "--log-level", "warn"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let out = "";
  child.stdout.on("data", d => { out += d; });
  child.stderr.on("data", d => { out += d; });
  let exited = false;
  child.on("close", () => { exited = true; });
  try {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && !exited) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3_000) });
        const body = await response.json().catch(() => null);
        if (response.status === 200 && body?.status === "ok") return { ok: true, body };
        return { ok: false, reason: `GET /health answered ${response.status} ${JSON.stringify(body)}` };
      } catch { await new Promise(r => setTimeout(r, 500)); }
    }
    out = plain(out);
    return { ok: false, reason: (exited ? "workerd exited before /health answered" : "no /health answer within 60 s")
      + (missing(out).length ? `; unresolved module(s): ${missing(out).join(", ")}` : "") + "\n" + out.trim().split("\n").slice(-8).join("\n") };
  } finally {
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
  }
}

const outRoot = mkdtempSync(join(tmpdir(), "lms-bot-bundle-"));
const rows = [];
try {
  for (const name of names) {
    const dir = join(root, name), outdir = join(outRoot, name), started = Date.now();
    const dry = await run(["deploy", "--dry-run", "--outdir", outdir], dir);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (dry.code !== 0) {
      const modules = missing(dry.out);
      rows.push({ name, ok: false, line: `FAIL ${name}: wrangler deploy --dry-run exited ${dry.code}`
        + (modules.length ? `; unresolved module(s): ${modules.join(", ")}` : "") + "\n" + dry.out.trim().split("\n").filter(l => /ERROR|Could not resolve|No such module/.test(l)).slice(0, 8).join("\n") });
      continue;
    }
    const files = readdirSync(outdir).filter(f => /\.(m?js|wasm|bin|txt|html)$/.test(f) && f !== "README.md");
    const raw = files.reduce((n, f) => n + statSync(join(outdir, f)).size, 0);
    const gzip = gzipSync(Buffer.concat(files.map(f => readFileSync(join(outdir, f))))).length;
    const main = files.find(f => /\.m?js$/.test(f));
    const size = `${kib(raw)} raw, ${kib(gzip)} gzip (limit ${kib(gzipLimit)} gzip), bundled in ${seconds} s`;
    if (gzip > gzipLimit) { rows.push({ name, ok: false, line: `FAIL ${name}: bundle ${kib(gzip)} gzip is over the ${kib(gzipLimit)} limit · ${size}` }); continue; }
    if (!smoke) { rows.push({ name, ok: true, line: `ok   ${name}: ${size}` }); continue; }
    const health = await smokeHealth(name, dir, join(outdir, main));
    rows.push(health.ok ? { name, ok: true, line: `ok   ${name}: ${size}; workerd GET /health 200 ${JSON.stringify(health.body)}` }
      : { name, ok: false, line: `FAIL ${name}: ${size}; ${health.reason}` });
  }
} finally { rmSync(outRoot, { recursive: true, force: true }); }

for (const row of rows) console.log(row.line);
const failed = rows.filter(r => !r.ok).length;
console.log(`${rows.length - failed}/${rows.length} Workers bundle${smoke ? " and answer /health" : ""}; ${failed} failed`);
process.exitCode = failed ? 1 : 0;
