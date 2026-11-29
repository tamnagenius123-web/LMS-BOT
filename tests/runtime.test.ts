import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dispatchCommand, probeTools } from "../packages/runtime/src/dispatcher.js";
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
const sha256 = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");

test("dispatcher refuses unknown commands and shell-string payloads by construction", async () => {
  assert.deepEqual(await dispatchCommand({ tenantId: TENANT, command: "sh", args: ["-c", "id"] }),
    { ok: false, code: "unknown_command", reason: "command not in the fixed runtime bundle: sh" });
  const shelled = await dispatchCommand({ tenantId: TENANT, command: "ffmpeg", args: "-i x.mp4; rm -rf /" as unknown });
  assert.equal(shelled.ok, false);
  if (!shelled.ok) assert.equal(shelled.code, "invalid_arguments");
  const nul = await dispatchCommand({ tenantId: TENANT, command: "ffmpeg", args: ["a\0b"] });
  assert.equal(nul.ok, false);
  if (!nul.ok) assert.equal(nul.code, "invalid_arguments");
});

test("dispatcher reports a missing bundled tool as capability-absent, never fakes it", async t => {
  // Every dispatchable command whose tool is absent here must report
  // capability_absent. Where all of them are installed the contract cannot be
  // observed, and the test says so as a skip instead of passing empty.
  const tools = probeTools();
  const dispatchable = [["fetch", "curl"], ["yt-dlp", "yt-dlp"], ["ffmpeg", "ffmpeg"], ["ffprobe", "ffprobe"]] as const;
  const absent = dispatchable.filter(([, tool]) => !tools.find(s => s.tool === tool)?.present);
  if (absent.length === 0) {
    t.skip("every dispatchable bundled tool is installed here: capability_absent cannot be observed");
    return;
  }
  for (const [command, tool] of absent) {
    const result = await dispatchCommand({ tenantId: TENANT, command, args: ["--version"] });
    assert.deepEqual(result, { ok: false, code: "capability_absent", tool,
      reason: `bundled tool is not installed in this runtime: ${tool}` });
  }
});

function mediaSteps(): StageStep[] {
  const via = async (command: string, args: string[]): Promise<void> => {
    const r = await dispatchCommand({ tenantId: TENANT, command, args });
    assert.ok(r.ok && r.exitCode === 0, `${command} failed: ${JSON.stringify(r)}`);
  };
  return [
    { id: "generate", run: async ctx => {
        const clip = join(ctx.workdir, "clip.mp4");
        await via("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=duration=1:size=128x96:rate=10", clip]);
        return { clip, clipSha256: sha256(clip) };
      } },
    { id: "probe", run: async ctx => {
        const r = await dispatchCommand({ tenantId: TENANT, command: "ffprobe",
          args: ["-v", "error", "-show_entries", "format=duration", "-of", "json", ctx.outputs.clip!] });
        assert.ok(r.ok && r.exitCode === 0);
        const duration = (JSON.parse(r.stdout) as { format: { duration: string } }).format.duration;
        assert.ok(Number(duration) > 0.9 && Number(duration) < 1.2, `duration ${duration}`);
        return { durationSeconds: duration };
      } },
    { id: "frame", run: async ctx => {
        const frame = join(ctx.workdir, "frame.png");
        await via("ffmpeg", ["-y", "-i", ctx.outputs.clip!, "-frames:v", "1", frame]);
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
    const absent = await dispatchCommand({ tenantId: TENANT, command: missingMedia, args: ["-version"] });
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
