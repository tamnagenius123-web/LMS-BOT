// Opt-in Linux Docker check. Run from the repo root: node --import tsx scripts/verify-python-kernel.mjs
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PYTHON_MAX_CAPTURED_OUTPUT_BYTES, PYTHON_MAX_SUMMARY_CHARS } from "../packages/contracts/src/python.ts";

const shim = registerHooks({ resolve(id, ctx, next) {
  return id === "cloudflare:workers"
    ? { url: "data:text/javascript,export class DurableObject {}", shortCircuit: true }
    : next(id, ctx);
} });
const { PythonKernelDO } = await import("../workers/gateway/src/durable/python-kernel-object.ts");
shim.deregister();

const docker = (...args) => execFileSync("docker", args, {
  encoding: "utf8", timeout: 120_000, stdio: ["pipe", "pipe", "pipe"],
}).trim();
assert.equal(docker("info", "--format", "{{.OSType}}"), "linux");
const context = fileURLToPath(new URL("../packages/python-runtime/", import.meta.url));
const imageId = docker("build", "--quiet", "--network=none", context);
assert.match(imageId, /^sha256:[a-f0-9]{64}$/);

// Reach the real HTTP listener from inside its private network namespace.
const httpClient = [
  "import http.client, sys",
  "conn = http.client.HTTPConnection('127.0.0.1', 8080, timeout=10)",
  "conn.request(sys.argv[1], sys.argv[2], sys.stdin.buffer.read(), {'Content-Type': 'application/json'})",
  "resp = conn.getresponse()",
  "print(resp.status, flush=True)",
  "sys.stdout.buffer.write(resp.read())",
].join("\n");
const created = [];
let id;
let dispatches = 0;
let readinessError;
const container = {
  images: { base: "local/kernel@" + imageId },
  get running() { return !!id && docker("inspect", "-f", "{{.State.Running}}", id) === "true"; },
  start({ image, enableInternet }) {
    assert.equal(image, this.images.base);
    assert.equal(enableInternet, false);
    id = docker("run", "--detach", "--pull=never", "--network=none", "--read-only",
      "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=32",
      "--memory=128m", "--tmpfs", "/tmp:rw,noexec,nosuid,size=8m", imageId);
    created.push(id);
  },
  monitor() {
    return promisify(execFile)("docker", ["wait", id]).then(() => {});
  },
  async destroy() {
    docker("kill", id);
    assert.equal(this.running, false);
  },
  getTcpPort(port) {
    assert.equal(port, 8080);
    return { async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/cells") dispatches++;
      let raw;
      try {
        raw = execFileSync("docker", ["exec", "-i", id, "python", "-c", httpClient,
        request.method, path], { input: await request.text(), encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"], timeout: 15_000, maxBuffer: 2_000_000 });
      } catch (err) {
        if (path === "/ready") readinessError = err;
        throw err;
      }
      const newline = raw.indexOf("\n");
      const status = Number(raw.slice(0, newline));
      return new Response(status === 204 ? null : raw.slice(newline + 1), { status });
    } };
  },
};

const scope = { tenantId: "demo", userId: "u", taskId: "t", sessionId: "s", kernelId: "k" };
const name = JSON.stringify(Object.values(scope));
const kv = new Map();
const makeObject = () => new PythonKernelDO({ id: name, container, waitUntil() {},
  storage: { kv: { get: key => kv.get(key), put: (key, value) => kv.set(key, value) } },
}, { PYTHON_KERNEL: { idFromName: value => value } });

try {
  const obj = makeObject();
  const epoch = await obj.open(scope);
  const cell = (key, source) => obj.cell(key, { expectedKernelEpoch: epoch, cell: source });
  await cell("set", "answer = 41");
  assert.equal((await cell("raise", "raise ValueError('fixture')")).outcome, "raised");
  assert.equal((await cell("read", "print(answer + 1)")).summary.trim(), "42");
  const large = await cell("unicode", "print('한🐍' * 200000)");
  assert.equal(large.truncated, true);
  assert.ok(large.capturedBytes > 0 && large.capturedBytes <= PYTHON_MAX_CAPTURED_OUTPUT_BYTES);
  assert.ok(large.summary.includes("한🐍") && !large.summary.includes("\uFFFD"));
  assert.ok(large.summary.length <= PYTHON_MAX_SUMMARY_CHARS && large.summary.isWellFormed());

  const marker = "pk02-child-alive";
  const child = "import signal,time; signal.signal(signal.SIGTERM,signal.SIG_IGN); print('" +
    marker + "',flush=True); time.sleep(120)";
  const launched = await cell("child", "import subprocess,sys\n" +
    "child = subprocess.Popen([sys.executable, '-c', " + JSON.stringify(child) + "], stdout=subprocess.PIPE)\n" +
    "print(child.stdout.readline().decode().strip())");
  assert.equal(launched.summary.trim(), marker);
  const oldId = id;
  assert.ok(docker("top", oldId, "-eo", "pid,args").includes(marker));
  await obj.stop(epoch);
  assert.equal(docker("inspect", "-f", "{{.State.Pid}}", oldId), "0");
  assert.throws(() => docker("top", oldId), /not running/i);

  const next = makeObject();
  const fresh = await next.open(scope);
  assert.notEqual(id, oldId);
  assert.ok(fresh > epoch);
  const before = dispatches;
  await assert.rejects(next.cell("stale", { expectedKernelEpoch: epoch, cell: "print(0)" }), /stale/);
  assert.equal(dispatches, before);
  const reset = await next.cell("read", { expectedKernelEpoch: fresh, cell: "print(answer)" });
  assert.equal(reset.outcome, "raised");
  assert.match(reset.summary, /NameError/);
  await next.stop(fresh);
  console.log("PASS: private Linux HTTP, persistent cells, UTF-8 bounds, whole-container stop and epoch reset");
} catch (err) {
  if (err.message === "kernel is not ready" && readinessError) throw readinessError;
  throw err;
} finally {
  for (const ownedId of created) docker("rm", "--force", ownedId);
}
