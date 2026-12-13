import { execFile, spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { CommandSandbox } from "../../contracts/src/runtime.js";

// Fixed command dispatcher (DESIGN §2, B02.5): the per-user Node runtime runs
// only this bundled command set. Commands are named, never shell strings —
// execution goes through execFile with shell:false and an argument array, so
// a shell payload has no interpreter to reach. Unknown names refuse; a tool
// whose binary is absent reports capability_absent instead of faking a run.
//
// A fixed binary is not a fixed capability (DESIGN §2.2): each command also
// has a fixed argument shape. Only the listed options are accepted; a URL
// must be https on an allow-listed host, a path must resolve inside the
// caller's scratch directory, and anything else is refused, not passed on.
type ValueKind = "word" | "text" | "in" | "out" | "url";
interface CommandShape {
  tool: string;
  prefix: readonly string[]; // fixed leading arguments the caller cannot remove
  options: Readonly<Record<string, ValueKind | "flag">>;
  positional: ValueKind | null; // at most one
  endOfOptions: boolean; // the tool honours `--`, so the positional goes behind it
}
const COMMANDS: Readonly<Record<string, CommandShape>> = {
  // Redirects stay https-only and bounded; -q keeps curl from reading a config file.
  fetch: { tool: "curl", prefix: ["-q", "--globoff", "--proto", "=https", "--proto-redir", "=https", "--max-redirs", "5"],
    options: { "--version": "flag", "-L": "flag", "--fail": "flag", "-A": "text", "-o": "out" },
    positional: "url", endOfOptions: true },
  // No caller downloads through yt-dlp yet, so nothing but the version probe is in its shape.
  "yt-dlp": { tool: "yt-dlp", prefix: ["--ignore-config"], options: { "--version": "flag" }, positional: null, endOfOptions: true },
  ffmpeg: { tool: "ffmpeg", prefix: ["-nostdin", "-protocol_whitelist", "file"],
    options: { "-version": "flag", "-y": "flag", "-vn": "flag", "-i": "in", "-ss": "word", "-t": "word",
      "-ac": "word", "-ar": "word", "-b:a": "word", "-frames:v": "word" },
    positional: "out", endOfOptions: false },
  ffprobe: { tool: "ffprobe", prefix: ["-protocol_whitelist", "file"],
    options: { "-version": "flag", "-v": "word", "-show_entries": "word", "-of": "word" },
    positional: "in", endOfOptions: false },
};
const TOOL_BINARIES: Readonly<Record<string, readonly string[]>> = {
  curl: ["curl"], "yt-dlp": ["yt-dlp"], ffmpeg: ["ffmpeg"], ffprobe: ["ffprobe"],
  browser: ["chromium", "chromium-browser", "google-chrome"],
};
const VERSION_ARG: Readonly<Record<string, string>> = {
  curl: "--version", "yt-dlp": "--version", ffmpeg: "-version", ffprobe: "-version", browser: "--version",
};

export interface ToolStatus { tool: string; binary: string | null; present: boolean }

export function probeTools(): ToolStatus[] {
  return Object.entries(TOOL_BINARIES).map(([tool, binaries]) => {
    for (const binary of binaries) {
      const probe = spawnSync(binary, [VERSION_ARG[tool]!], { shell: false, timeout: 5_000 });
      const error = probe.error as NodeJS.ErrnoException | undefined;
      if (!error || error.code !== "ENOENT") return { tool, binary, present: true };
    }
    return { tool, binary: null, present: false };
  });
}

// Every run is bounded (DESIGN §2): the default suits probes and short cuts; a
// caller with a known long job (a lecture download, a full-length extraction)
// names its own limit, and the cap keeps "longer" from meaning "unbounded".
export const DEFAULT_TIMEOUT_MS = 60_000;
export const MAX_TIMEOUT_MS = 2 * 60 * 60_000;

// `timed_out` is its own outcome: the run was killed at its limit, so there is
// no exit code to report and whatever it wrote is partial.
export type DispatchResult =
  | { ok: true; exitCode: number; stdout: string; stderr: string }
  | { ok: false; code: "timed_out"; reason: string; tool: string; timeoutMs: number }
  // The runtime is shutting down (BA04.2): the child was killed, or never started.
  | { ok: false; code: "cancelled"; reason: string; tool: string }
  | { ok: false; code: "unknown_command" | "invalid_arguments" | "capability_absent"; reason: string; tool?: string };

// The checked form of one value, or null when it is outside the sandbox. A path
// comes back absolute, so a tool can never read it as an option or a protocol.
function checkedValue(kind: ValueKind, value: string, root: string, sandbox: CommandSandbox): string | null {
  if (kind === "word") return /^[A-Za-z0-9][A-Za-z0-9_.:=,+-]*$/.test(value) ? value : null;
  if (kind === "text") return /^[^-\x00-\x1f][^\x00-\x1f]*$/.test(value) ? value : null;
  if (kind === "url") {
    if (!URL.canParse(value)) return null;
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port
      && sandbox.allowedHosts.includes(url.hostname) ? url.href : null;
  }
  try {
    // Symlinks are resolved before the containment check; a final symlink is refused outright.
    const candidate = resolve(root, value);
    const real = join(realpathSync(dirname(candidate)), basename(candidate));
    const inside = relative(root, real);
    if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return null;
    return lstatSync(real, { throwIfNoEntry: false })?.isSymbolicLink() ? null : real;
  } catch { return null; }
}

// The argument vector the tool will run with, or null when the request is outside the command's shape.
function shapedArguments(shape: CommandShape, args: readonly string[], root: string, sandbox: CommandSandbox): string[] | null {
  const head = [...shape.prefix], seen = new Set<string>();
  let positional: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const option = Object.hasOwn(shape.options, arg) ? shape.options[arg]! : null;
    if (option === "flag") { head.push(arg); continue; }
    const kind = option ?? shape.positional;
    const value = option ? args[++i] : arg;
    if (kind === null || value === undefined || seen.has(arg) || (!option && (arg.startsWith("-") || positional !== null))) return null;
    const checked = checkedValue(kind, value, root, sandbox);
    if (checked === null) return null;
    if (option) { seen.add(arg); head.push(arg, checked); }
    else if (shape.endOfOptions) positional = checked;
    else { positional = checked; head.push(checked); }
  }
  return shape.endOfOptions && positional !== null ? [...head, "--", positional] : head;
}

export function cancelledResult(tool: string): DispatchResult {
  return { ok: false, code: "cancelled", tool, reason: `${tool} was stopped because the runtime is shutting down` };
}

export async function dispatchCommand(request: {
  command: string; args: unknown; sandbox: CommandSandbox; timeoutMs?: number;
  /** Aborted by the runtime lifecycle on shutdown: a running child is killed (SIGKILL). */
  signal?: AbortSignal;
}): Promise<DispatchResult> {
  const shape = Object.hasOwn(COMMANDS, request.command) ? COMMANDS[request.command]! : null;
  if (!shape) return { ok: false, code: "unknown_command", reason: `command not in the fixed runtime bundle: ${request.command}` };
  if (!Array.isArray(request.args) || request.args.some(a => typeof a !== "string" || a.includes("\0"))) {
    return { ok: false, code: "invalid_arguments", reason: "arguments must be an array of NUL-free strings; shell strings are not accepted" };
  }
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) return { ok: false, code: "invalid_arguments",
    reason: `timeoutMs must be a whole number of milliseconds between 1 and ${MAX_TIMEOUT_MS}` };
  let scratch: string | null = null;
  try { scratch = realpathSync(request.sandbox.scratchDir); } catch { /* no scratch directory: nothing can be shaped */ }
  const args = scratch === null ? null : shapedArguments(shape, request.args as string[], scratch, request.sandbox);
  // The reason never echoes an argument: a refused URL or path may itself be sensitive.
  if (scratch === null || !args) return { ok: false, code: "invalid_arguments",
    reason: `arguments are outside the fixed ${request.command} shape (listed options, allow-listed https URL, scratch-directory paths)` };
  if (request.signal?.aborted) return cancelledResult(shape.tool);
  const status = probeTools().find(t => t.tool === shape.tool)!;
  if (!status.present || !status.binary) {
    return { ok: false, code: "capability_absent", tool: shape.tool, reason: `bundled tool is not installed in this runtime: ${shape.tool}` };
  }
  return new Promise(resolvePromise => {
    // Minimal environment: the child sees no deployment secret, only what the tool needs to start.
    // SIGKILL at the limit: ffmpeg traps SIGTERM and would exit 255 on its own schedule.
    // Shutdown kills with SIGKILL itself: execFile's own `signal` option sends SIGTERM, which ffmpeg traps.
    const onAbort = () => { child.kill("SIGKILL"); };
    const child = execFile(status.binary!, args, { shell: false, timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024, cwd: scratch,
      env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: scratch, LANG: "C" } },
      (error, stdout, stderr) => {
        request.signal?.removeEventListener("abort", onAbort);
        if (request.signal?.aborted) return resolvePromise(cancelledResult(shape.tool));
        // `killed` is set by the timeout kill (and by the output-buffer kill, which carries its own code).
        if (error?.killed && error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolvePromise({ ok: false,
          code: "timed_out", tool: shape.tool, timeoutMs, reason: `${shape.tool} was killed at its ${timeoutMs} ms time limit` });
        const exitCode = error ? (typeof error.code === "number" ? error.code : 1) : 0;
        resolvePromise({ ok: true, exitCode, stdout: String(stdout), stderr: String(stderr) });
      });
    request.signal?.addEventListener("abort", onAbort, { once: true });
  });
}
