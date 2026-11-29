import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { expectOk } from "./expect.js";
import { delimiter, join } from "node:path";
import { DEFAULT_TIMEOUT_MS, dispatchCommand, MAX_TIMEOUT_MS, probeTools } from "../packages/runtime/src/dispatcher.js";
import { StageRunner, type StageStep } from "../packages/runtime/src/stages.js";
import { BrowserHandleRegistry, dispatchBrowserOpen } from "../packages/runtime/src/browser.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import type { AuthContext } from "../packages/contracts/src/gateway.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const NOW = "2026-11-29T00:00:00Z";
const now = (): string => NOW;
const TENANT = "tenant-a";
const SCRATCH = mkdtempSync(join(tmpdir(), "lms-runtime-scratch-"));
const SANDBOX = { scratchDir: SCRATCH, allowedHosts: ["media.example.test"] };
const sha256 = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");

test("dispatcher refuses unknown commands and shell-string payloads by construction", async () => {
  assert.deepEqual(await dispatchCommand({ sandbox: SANDBOX, command: "sh", args: ["-c", "id"] }),
    { ok: false, code: "unknown_command", reason: "command not in the fixed runtime bundle: sh" });
  const shelled = await dispatchCommand({ sandbox: SANDBOX, command: "ffmpeg", args: "-i x.mp4; rm -rf /" as unknown });
  assert.equal(shelled.ok, false);
  if (!shelled.ok) assert.equal(shelled.code, "invalid_arguments");
  const nul = await dispatchCommand({ sandbox: SANDBOX, command: "ffmpeg", args: ["a\0b"] });
  assert.equal(nul.ok, false);
  if (!nul.ok) assert.equal(nul.code, "invalid_arguments");
  // Names inherited from Object.prototype are not commands either.
  for (const command of ["constructor", "__proto__", "toString"])
    assert.deepEqual(await dispatchCommand({ sandbox: SANDBOX, command, args: [] }),
      { ok: false, code: "unknown_command", reason: `command not in the fixed runtime bundle: ${command}` });
});

test("dispatcher holds every command to its argument shape: allow-listed https URLs and scratch-only paths", async () => {
  const outside = mkdtempSync(join(tmpdir(), "lms-runtime-outside-"));
  symlinkSync(outside, join(SCRATCH, "escape"));
  symlinkSync("/etc/hostname", join(SCRATCH, "alias"));
  const url = "https://media.example.test/a.mp4";
  const refused: [string, string[]][] = [
    ["fetch", ["-s", "file:///proc/self/environ"]], // the reviewer's environment read
    ["fetch", ["file:///proc/self/environ"]],
    ["fetch", ["http://media.example.test/a.mp4"]],
    ["fetch", ["https://other.example.test/a.mp4"]],
    ["fetch", ["https://media.example.test:8443/a.mp4"]],
    ["fetch", ["-o", join(outside, "x.bin"), url]],
    ["fetch", ["-o", "../x.bin", url]],
    ["fetch", ["-o", join(SCRATCH, "escape", "x.bin"), url]],
    ["fetch", ["-K", join(SCRATCH, "config"), url]],
    ["fetch", ["--proto", "=file", url]],
    ["fetch", ["-A", "-K", url]],
    ["fetch", [url, url]],
    ["ffmpeg", ["-y", "-i", "/etc/hostname", join(SCRATCH, "o.mp3")]],
    ["ffmpeg", ["-y", "-i", join(SCRATCH, "in.mp4"), join(outside, "o.mp3")]],
    ["ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc", join(SCRATCH, "o.mp4")]],
    ["ffprobe", ["/etc/hostname"]],
    ["ffprobe", [join(SCRATCH, "alias")]],
    ["ffprobe", ["-version", "--", "x"]],
    ["yt-dlp", [url]],
  ];
  for (const [command, args] of refused) {
    const result = await dispatchCommand({ sandbox: SANDBOX, command, args });
    assert.deepEqual([result.ok, result.ok ? null : result.code], [false, "invalid_arguments"], `${command} ${JSON.stringify(args)}`);
  }
  assert.deepEqual(readdirSync(outside), []);
  const missing = await dispatchCommand({ sandbox: { ...SANDBOX, scratchDir: join(SCRATCH, "absent") }, command: "ffprobe", args: ["-version"] });
  assert.equal(missing.ok, false);
});

test("dispatcher runs the child with a minimal environment and a fixed, option-safe argument prefix", async () => {
  // Stand-in binaries on PATH that print their argv and environment: what the
  // child actually receives is the observable, not what the dispatcher intends.
  const bin = mkdtempSync(join(tmpdir(), "lms-runtime-bin-"));
  for (const name of ["curl", "ffmpeg"]) {
    writeFileSync(join(bin, name), "#!/bin/sh\nprintf 'arg:%s\\n' \"$@\"\nenv\n");
    chmodSync(join(bin, name), 0o755);
  }
  const savedPath = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${savedPath ?? ""}`;
  process.env.SYNTHETIC_MASTER_KEY = "synthetic-value-not-a-key";
  try {
    const dest = join(SCRATCH, "out.bin");
    const fetched = await dispatchCommand({ sandbox: SANDBOX, command: "fetch",
      args: ["-L", "--fail", "-A", "Synthetic UA/1.0 (test)", "-o", dest, "https://media.example.test/a.mp4"] });
    assert.ok(fetched.ok && fetched.exitCode === 0, JSON.stringify(fetched));
    const lines = fetched.stdout.trim().split("\n");
    assert.deepEqual(lines.filter(l => l.startsWith("arg:")).map(l => l.slice(4)),
      ["-q", "--globoff", "--proto", "=https", "--proto-redir", "=https", "--max-redirs", "5",
        "-L", "--fail", "-A", "Synthetic UA/1.0 (test)", "-o", dest, "--", "https://media.example.test/a.mp4"]);
    const envNames = lines.filter(l => !l.startsWith("arg:")).map(l => l.split("=")[0]).filter(n => n !== "PWD" && n !== "SHLVL" && n !== "_");
    assert.deepEqual(envNames.sort(), ["HOME", "LANG", "PATH"]);
    assert.ok(!fetched.stdout.includes("SYNTHETIC_MASTER_KEY"));
    // A relative path is resolved inside the scratch directory before the tool sees it.
    const cut = await dispatchCommand({ sandbox: SANDBOX, command: "ffmpeg", args: ["-y", "-i", "in.mp4", "-vn", "out.mp3"] });
    assert.ok(cut.ok && !cut.stdout.includes("SYNTHETIC_MASTER_KEY"));
    assert.deepEqual(cut.stdout.split("\n").filter(l => l.startsWith("arg:")).map(l => l.slice(4)),
      ["-nostdin", "-protocol_whitelist", "file", "-y", "-i", join(SCRATCH, "in.mp4"), "-vn", join(SCRATCH, "out.mp3")]);
  } finally { process.env.PATH = savedPath; delete process.env.SYNTHETIC_MASTER_KEY; }
});

test("dispatcher reports a missing bundled tool as capability-absent, never fakes it", async t => {
  // Every dispatchable command whose tool is absent here must report
  // capability_absent. Where all of them are installed the contract cannot be
  // observed, and the test says so as a skip instead of passing empty.
  const tools = probeTools();
  // Each command is asked for its own version flag: arguments are shape-checked before the tool is probed.
  const dispatchable = [["fetch", "curl", "--version"], ["yt-dlp", "yt-dlp", "--version"],
    ["ffmpeg", "ffmpeg", "-version"], ["ffprobe", "ffprobe", "-version"]] as const;
  const absent = dispatchable.filter(([, tool]) => !tools.find(s => s.tool === tool)?.present);
  if (absent.length === 0) {
    t.skip("every dispatchable bundled tool is installed here: capability_absent cannot be observed");
    return;
  }
  for (const [command, tool, versionFlag] of absent) {
    const result = await dispatchCommand({ sandbox: SANDBOX, command, args: [versionFlag] });
    assert.deepEqual(result, { ok: false, code: "capability_absent", tool,
      reason: `bundled tool is not installed in this runtime: ${tool}` });
  }
});

test("dispatcher: the time limit is per call and bounded, and a run killed at it is timed_out, not an exit code", async t => {
  assert.equal(DEFAULT_TIMEOUT_MS, 60_000);
  for (const timeoutMs of [0, -1, 1.5, Number.NaN, MAX_TIMEOUT_MS + 1]) {
    const refused = await dispatchCommand({ sandbox: SANDBOX, command: "ffmpeg", args: ["-version"], timeoutMs });
    assert.equal(refused.ok, false);
    assert.equal(refused.ok || refused.code, "invalid_arguments", `timeoutMs ${timeoutMs}`);
  }
  if (!probeTools().find(s => s.tool === "ffmpeg")?.present) {
    assert.equal((await dispatchCommand({ sandbox: SANDBOX, command: "ffmpeg", args: ["-version"], timeoutMs: 100 })).ok, false);
    t.skip("ffmpeg is not installed here: the timed-out run did not run");
    return;
  }
  // A FIFO nobody writes to: ffmpeg blocks opening its input until it is killed.
  const fifo = join(SCRATCH, "never.fifo");
  execFileSync("mkfifo", [fifo]);
  const started = Date.now();
  const killed = await dispatchCommand({ sandbox: SANDBOX, command: "ffmpeg", timeoutMs: 300,
    args: ["-y", "-i", fifo, "-vn", "timeout-out.mp3"] });
  assert.deepEqual(killed, { ok: false, code: "timed_out", tool: "ffmpeg", timeoutMs: 300,
    reason: "ffmpeg was killed at its 300 ms time limit" });
  assert.ok(Date.now() - started < 10_000, "the run ended at its own limit, not the 60 s default");
  // A caller-chosen longer limit lets a normal run finish with its exit code.
  const finished = await dispatchCommand({ sandbox: SANDBOX, command: "ffmpeg", args: ["-version"], timeoutMs: 120_000 });
  expectOk(finished);
  assert.equal(finished.exitCode, 0);
});

function mediaSteps(): StageStep[] {
  return [
    { id: "generate", run: async ctx => {
        // Fixture generation is not a runtime command: the synthetic source (lavfi)
        // is outside the dispatcher's ffmpeg shape, so the test makes its clip directly.
        const clip = join(ctx.workdir, "clip.mp4");
        execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=duration=1:size=128x96:rate=10", clip], { stdio: "ignore" });
        return { clip, clipSha256: sha256(clip) };
      } },
    { id: "probe", run: async ctx => {
        const r = await dispatchCommand({ sandbox: { ...SANDBOX, scratchDir: ctx.workdir }, command: "ffprobe",
          args: ["-v", "error", "-show_entries", "format=duration", "-of", "json", ctx.outputs.clip!] });
        assert.ok(r.ok && r.exitCode === 0);
        const duration = (JSON.parse(r.stdout) as { format: { duration: string } }).format.duration;
        assert.ok(Number(duration) > 0.9 && Number(duration) < 1.2, `duration ${duration}`);
        return { durationSeconds: duration };
      } },
    { id: "frame", run: async ctx => {
        const frame = join(ctx.workdir, "frame.png");
        const r = await dispatchCommand({ sandbox: { ...SANDBOX, scratchDir: ctx.workdir }, command: "ffmpeg",
          args: ["-y", "-i", ctx.outputs.clip!, "-frames:v", "1", frame] });
        assert.ok(r.ok && r.exitCode === 0, `ffmpeg failed: ${JSON.stringify(r)}`);
        return { frame };
      } },
  ];
}

test("stage: synthetic media round-trip, stopped mid-way and resumed from its vault reference", async t => {
  // The round-trip needs the bundled media tools. Where they are absent the
  // honest assertion is the capability-absent contract (same rule as the
  // dispatcher test above); the round-trip itself runs where the tools exist,
  // including the runtime image that bundles them.
  const missingMedia = ["ffmpeg", "ffprobe"].find(name => !probeTools().find(t => t.tool === name)?.present);
  if (missingMedia) {
    const absent = await dispatchCommand({ sandbox: SANDBOX, command: missingMedia, args: ["-version"] });
    assert.deepEqual(absent, { ok: false, code: "capability_absent", tool: missingMedia,
      reason: `bundled tool is not installed in this runtime: ${missingMedia}` });
    t.skip(`${missingMedia} is not installed here: the media round-trip did not run`);
    return;
  }
  const vault = new VaultStore(new MemoryObjectStore());
  const workdir = mkdtempSync(join(tmpdir(), "lms-runtime-"));
  const def = { stageId: "media-demo", steps: mediaSteps() };

  const first = new StageRunner(vault, now);
  const stopped = await first.run(def, TENANT, workdir, { stopAfter: 1 });
  assert.equal(stopped.status, "stopped");
  assert.equal(stopped.cursor, 1);
  assert.deepEqual(first.executionLog, ["generate"]);
  assert.ok(existsSync(stopped.outputs.clip!));

  // A fresh runner (the container restarted) resumes from the persisted head
  // reference alone: completed steps are not re-executed.
  const second = new StageRunner(vault, now);
  const done = await second.run(def, TENANT, workdir);
  assert.equal(done.status, "complete");
  assert.equal(done.cursor, 3);
  assert.deepEqual(second.executionLog, ["probe", "frame"]);
  assert.deepEqual([...first.executionLog, ...second.executionLog], ["generate", "probe", "frame"]);
  assert.equal(done.outputs.clipSha256, sha256(done.outputs.clip!));
  assert.ok(statSync(done.outputs.frame!).size > 0);

  const persisted = await second.state(TENANT, "media-demo");
  assert.equal(persisted?.status, "complete");
  assert.deepEqual(persisted?.log.map(e => e.stepId), ["generate", "probe", "frame"]);
});

test("browser handles stay scoped to their (tenant, user); misuse is refused and audit-recorded", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    const registry = new BrowserHandleRegistry();
    const handle = registry.issue(TENANT, "user-a");
    const authB: AuthContext = { tenantId: TENANT, userId: "user-b", enabledCapabilities: ["read-source"] };

    const misuse = await dispatchBrowserOpen({ registry, audit, now }, authB,
      { requestId: "req-b1", handleId: handle.handleId, url: "https://example.invalid/" });
    assert.deepEqual(misuse, { ok: false, code: "permission_denied", reason: "browser handle not scoped to caller" });
    const denied = sql.rows("SELECT outcome, reason, user_id FROM action_audit WHERE request_id = 'req-b1'");
    assert.equal(denied.length, 1);
    assert.equal(denied[0]!.outcome, "denied");
    assert.equal(denied[0]!.user_id, "user-b");

    const authA: AuthContext = { tenantId: TENANT, userId: "user-a", enabledCapabilities: ["read-source"] };
    const own = await dispatchBrowserOpen({ registry, audit, now }, authA,
      { requestId: "req-a1", handleId: handle.handleId, url: "https://example.invalid/" });
    assert.equal(own.ok, true);
    if (own.ok) {
      // The reported status must match this environment's actual browser
      // presence — accepted with the binary where one exists, capability_absent
      // where none does. Neither is faked.
      const browser = probeTools().find(t => t.tool === "browser")!;
      if (browser.present) {
        assert.equal(own.value.status, "accepted");
        assert.equal(own.value.browserBinary, browser.binary);
      } else {
        assert.equal(own.value.status, "capability_absent");
        assert.equal(own.value.browserBinary, null);
      }
    }
    const allowed = sql.rows("SELECT outcome FROM action_audit WHERE request_id = 'req-a1'");
    assert.equal(allowed[0]!.outcome, "allowed");
  } finally { close(); }
});
