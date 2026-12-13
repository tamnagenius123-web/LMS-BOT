import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

// Chromium's helpers (zygote, GPU, NetworkService, StorageService, renderers) share the browser's process group and
// can outlive the browser process after SIGTERM, still writing into --user-data-dir. Removing the profile when only the
// browser pid has exited races those writes (ENOTEMPTY, issue #860). The browser therefore leads its own group, and
// stopping it waits until no member of that group is left, so the profile is removed with no open handle.

/** Starts Chromium as the leader of a new process group (pgid = pid). */
export function spawnChromium(binary: string, args: readonly string[]): ChildProcess {
  return spawn(binary, [...args], { stdio: "ignore", detached: true });
}

/** Live (non-zombie) members of a process group. Linux reads /proc; elsewhere a signal-0 probe of the group. */
function groupAlive(pgid: number): boolean {
  let entries: string[];
  try { entries = readdirSync("/proc").filter(name => /^\d+$/.test(name)); } catch {
    try { process.kill(-pgid, 0); return true; } catch { return false; }
  }
  return entries.some(pid => {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8"), fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      return Number(fields[2]) === pgid && fields[0] !== "Z";
    } catch { return false; }
  });
}
async function settled(pgid: number, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await delay(25)) if (!groupAlive(pgid)) return true;
  return !groupAlive(pgid);
}
const signal = (pgid: number, name: NodeJS.Signals) => { try { process.kill(-pgid, name); } catch {} };

/** Stops the browser and every helper in its group: SIGTERM, then SIGKILL after `graceMs`. Resolves only when the
 *  group is empty, and throws rather than let a caller remove a profile that a process still holds. */
export async function stopChromium(browser: ChildProcess | undefined, graceMs = 3_000): Promise<void> {
  const pgid = browser?.pid;
  if (!pgid || !groupAlive(pgid)) return;
  signal(pgid, "SIGTERM");
  if (await settled(pgid, graceMs)) return;
  signal(pgid, "SIGKILL");
  if (!await settled(pgid, 5_000)) throw new Error(`Chromium process group ${pgid} is still running after SIGKILL`);
}
