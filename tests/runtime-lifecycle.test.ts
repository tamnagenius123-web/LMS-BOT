import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { probeTools } from "../packages/runtime/src/dispatcher.js";
import { startRuntimeService } from "../packages/runtime/src/lifecycle.js";

// BA04.2: the runtime entrypoint runs the admitted HTTP computer service instead of probe-and-exit.
// Startup failure is visible (logged, non-zero exit); shutdown stops child work and closes the listener.

function startProcess(env: Record<string, string>) {
  const child = spawn(process.execPath, ["--import", "tsx", "packages/runtime/src/main.ts"], {
    env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "", stderr = "";
  child.stdout.on("data", chunk => { stdout += chunk; });
  child.stderr.on("data", chunk => { stderr += chunk; });
  const exited = once(child, "exit") as Promise<[number | null, NodeJS.Signals | null]>;
  const listening = async () => {
    for (let i = 0; i < 300; i++) {
      const url = /runtime listening on (http:\/\/\S+)/.exec(stdout)?.[1];
      if (url) return url;
      if (child.exitCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`runtime did not start: ${stdout} ${stderr}`);
  };
  return { child, exited, listening, output: () => ({ stdout, stderr }) };
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  test(`the runtime process serves health and stops cleanly on ${signal}`, { timeout: 30_000 }, async () => {
    const run = startProcess({ RUNTIME_PORT: "0", RUNTIME_HOST: "127.0.0.1" });
    const url = await run.listening();
    const health = await fetch(url + "/health");
    // No slice verifier is composed yet, so the service is up but honestly not ready for admission.
    assert.equal(health.status, 503);
    assert.deepEqual(await health.json(), { service: "runtime", protocolVersion: 1, ready: false });
    const slices = await fetch(url + "/runtime/slices");
    assert.equal(slices.status, 405, "the admitted protocol answers while running");
    run.child.kill(signal);
    const [code] = await run.exited;
    assert.equal(code, 0);
    assert.match(run.output().stdout, new RegExp(`runtime stopping \\(${signal}\\)[\\s\\S]*runtime stopped`));
    await assert.rejects(fetch(url + "/health"), "the listener is closed after shutdown");
  });
}

test("a startup failure is reported with a non-zero exit, not swallowed", { timeout: 30_000 }, async () => {
  const blocker = createServer().listen(0, "127.0.0.1");
  await once(blocker, "listening");
  const address = blocker.address();
  assert.ok(address && typeof address !== "string");
  try {
    const busy = startProcess({ RUNTIME_PORT: String(address.port), RUNTIME_HOST: "127.0.0.1" });
    const [code] = await busy.exited;
    assert.equal(code, 1);
    assert.match(busy.output().stderr, /runtime failed to start: .*EADDRINUSE/);
    assert.doesNotMatch(busy.output().stdout, /runtime listening on/);
  } finally { blocker.close(); }
  for (const port of ["not-a-port", "70000", "-1"]) {
    const invalid = startProcess({ RUNTIME_PORT: port });
    const [code] = await invalid.exited;
    assert.equal(code, 1, port);
    assert.match(invalid.output().stderr, /runtime failed to start: invalid RUNTIME_PORT/);
  }
});

test("shutdown aborts running child work and refuses new work", { timeout: 30_000 }, async t => {
  const service = await startRuntimeService({ host: "127.0.0.1", port: 0 });
  const health = await fetch(service.url + "/health");
  assert.equal(health.status, 503);
  if (!probeTools().find(tool => tool.tool === "ffmpeg")?.present) {
    await service.close();
    t.skip("ffmpeg is not installed here: no child process could be started to observe the abort");
    return;
  }
  const scratchDir = mkdtempSync(join(tmpdir(), "runtime-lifecycle-"));
  t.after(() => rmSync(scratchDir, { recursive: true, force: true }));
  const sandbox = { scratchDir, allowedHosts: [] };
  // One synthetic operation completes normally while the service runs.
  const version = await service.dispatch({ command: "ffmpeg", args: ["-version"], sandbox });
  assert.equal(version.ok && version.exitCode, 0);
  // A child blocked on a FIFO nobody writes runs until something stops it.
  const fifo = join(scratchDir, "never-written.wav");
  execFileSync("mkfifo", [fifo]);
  const started = Date.now();
  const running = service.dispatch({ command: "ffmpeg", args: ["-y", "-i", fifo, "out.wav"], sandbox, timeoutMs: 60_000 });
  await new Promise(resolve => setTimeout(resolve, 300));
  await service.close();
  const result = await running;
  assert.deepEqual(result, { ok: false, code: "cancelled", tool: "ffmpeg", reason: "ffmpeg was stopped because the runtime is shutting down" });
  assert.ok(Date.now() - started < 10_000, "the child was killed, not waited out to its time limit");
  // Observable on the host: no process is left reading the FIFO (ffmpeg traps SIGTERM, so only SIGKILL stops it).
  const survivors = spawnSync("pgrep", ["-f", fifo], { encoding: "utf8" });
  assert.equal(survivors.stdout.trim(), "", "the child process is gone after close()");
  assert.deepEqual(await service.dispatch({ command: "ffmpeg", args: ["-version"], sandbox }),
    { ok: false, code: "cancelled", tool: "ffmpeg", reason: "ffmpeg was stopped because the runtime is shutting down" });
  await assert.rejects(fetch(service.url + "/health"));
});
