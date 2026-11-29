import { execFile, spawnSync } from "node:child_process";

// Fixed command dispatcher (DESIGN §2, B02.5): the per-user Node runtime runs
// only this bundled command set. Commands are named, never shell strings —
// execution goes through execFile with shell:false and an argument array, so
// a shell payload has no interpreter to reach. Unknown names refuse; a tool
// whose binary is absent reports capability_absent instead of faking a run.
const COMMAND_TO_TOOL: Readonly<Record<string, string>> = {
  fetch: "curl", "yt-dlp": "yt-dlp", ffmpeg: "ffmpeg", ffprobe: "ffprobe",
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

export type DispatchResult =
  | { ok: true; exitCode: number; stdout: string; stderr: string }
  | { ok: false; code: "unknown_command" | "invalid_arguments" | "capability_absent"; reason: string; tool?: string };

export async function dispatchCommand(request: {
  tenantId: string; command: string; args: unknown;
}): Promise<DispatchResult> {
  const tool = COMMAND_TO_TOOL[request.command];
  if (!tool) return { ok: false, code: "unknown_command", reason: `command not in the fixed runtime bundle: ${request.command}` };
  if (!Array.isArray(request.args) || request.args.some(a => typeof a !== "string" || a.includes("\0"))) {
    return { ok: false, code: "invalid_arguments", reason: "arguments must be an array of NUL-free strings; shell strings are not accepted" };
  }
  const status = probeTools().find(t => t.tool === tool)!;
  if (!status.present || !status.binary) {
    return { ok: false, code: "capability_absent", tool, reason: `bundled tool is not installed in this runtime: ${tool}` };
  }
  const args = request.args as string[];
  return new Promise(resolve => {
    execFile(status.binary!, args, { shell: false, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const exitCode = error ? (typeof error.code === "number" ? error.code : 1) : 0;
        resolve({ ok: true, exitCode, stdout: String(stdout), stderr: String(stderr) });
      });
  });
}
