import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { spawnChromium, stopChromium } from "./chromium-process.js";

// A stand-in for Chromium: the main process exits on SIGTERM, while a helper it started ignores SIGTERM and keeps
// writing into the profile directory, the way an orphaned NetworkService or renderer outlives the browser process.
const FAKE = `#!/bin/sh
profile="$1"
( trap '' TERM; while :; do echo x > "$profile/late"; sleep 0.02; done ) &
echo "$!" > "$profile/helper.pid"
trap 'exit 0' TERM
while :; do sleep 0.02; done
`;
// Running means present and not a zombie: an exited helper whose parent died waits for init to reap it.
const alive = (pid: number) => {
  try { const stat = readFileSync(`/proc/${pid}/stat`, "utf8"); return stat.slice(stat.lastIndexOf(")") + 2)[0] !== "Z"; }
  catch { try { process.kill(pid, 0); return existsSync("/proc") ? false : true; } catch { return false; } }
};

test("stopping the browser leaves no helper process writing into its profile", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "chromium-process-")), profile = join(dir, "profile"), binary = join(dir, "fake-chromium.sh");
  writeFileSync(binary, FAKE); chmodSync(binary, 0o755);
  mkdirSync(profile);
  const browser = spawnChromium(binary, [profile]);
  let helper = 0;
  for (let i = 0; i < 100 && !helper; i++) { try { helper = Number(readFileSync(join(profile, "helper.pid"), "utf8").trim()); } catch { await delay(20); } }
  assert.ok(helper > 0, "the fake helper started");
  try {
    await stopChromium(browser, 200);
    assert.equal(alive(helper), false, "a helper of the stopped browser is still running");
    rmSync(profile, { recursive: true });
    await delay(150);
    assert.equal(existsSync(profile), false, "the profile was written again after removal");
  } finally {
    if (alive(helper)) process.kill(helper, "SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  }
});
