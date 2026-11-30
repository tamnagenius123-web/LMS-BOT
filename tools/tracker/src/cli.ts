import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readJson, runConsult } from "./consult.js";
import type { ResidualPacket } from "./decider.js";
import { renderViews } from "./regenerate.js";
import { buildHealthReport, renderReport } from "./report.js";
import type { AgentProfile, Board, CoordinationEvent } from "./types.js";
import { canonicalJson } from "./util.js";

// Read-only tracker CLI. It reads a board snapshot (and optionally a
// coordination-event log and agent profiles), prints the board
// health report, and — only when --out names a directory — writes
// the regenerated derived views there. It never writes the board,
// the decisions ledger, or any repository file: the derived views
// are a projection, not a source of truth.
//
// Usage:
//   node --import tsx tools/tracker/src/cli.ts \
//     --board docs/design/demo-snippets/roadmap/units.json \
//     [--events events.json] [--profiles profiles.json] \
//     [--now 2026-11-30T00:00:00Z] [--out /tmp/tracker-views]

export interface CliResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function argValue(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index < 0) return undefined;
  return argv[index + 1];
}

function asArray<T>(parsed: unknown, key: string): T[] {
  if (Array.isArray(parsed)) return parsed as T[];
  if (parsed !== null && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>)[key])) {
    return (parsed as Record<string, unknown>)[key] as T[];
  }
  return [];
}

export async function runCli(argv: readonly string[]): Promise<CliResult> {
  if (argv[0] === "consult") return runConsultCli(argv.slice(1));
  const boardPath = argValue(argv, "--board");
  if (!boardPath) {
    return { code: 2, stdout: "", stderr: "usage: --board <units.json> [--events <events.json>] [--profiles <profiles.json>] [--now <iso>] [--out <dir>]\n" };
  }
  let board: Board;
  try {
    board = JSON.parse(await readFile(boardPath, "utf8")) as Board;
  } catch (err) {
    return { code: 2, stdout: "", stderr: `cannot read board at ${boardPath}: ${err instanceof Error ? err.message : String(err)}\n` };
  }
  let events: CoordinationEvent[] = [];
  const eventsPath = argValue(argv, "--events");
  if (eventsPath) {
    events = asArray<CoordinationEvent>(JSON.parse(await readFile(eventsPath, "utf8")), "events");
  }
  const profiles = new Map<string, AgentProfile>();
  const profilesPath = argValue(argv, "--profiles");
  if (profilesPath) {
    for (const profile of asArray<AgentProfile>(JSON.parse(await readFile(profilesPath, "utf8")), "agents")) {
      profiles.set(profile.agentId, profile);
    }
  }
  const nowArg = argValue(argv, "--now");
  const nowMs = nowArg ? Date.parse(nowArg) : Date.now();
  if (Number.isNaN(nowMs)) {
    return { code: 2, stdout: "", stderr: `--now is not a valid timestamp: ${nowArg}\n` };
  }
  const { report, views } = buildHealthReport(board, events, profiles, nowMs);
  const outDir = argValue(argv, "--out");
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, "tracker-views.json"), renderViews(views), "utf8");
    await writeFile(join(outDir, "board-health.json"), canonicalJson(report) + "\n", "utf8");
  }
  return { code: report.graphCycle ? 1 : 0, stdout: renderReport(report), stderr: "" };
}

// consult --board <units.json> --packet <packet.json> [--live]
//         [--params tools/orchestration/parameters.json] [--spend-dir tools/orchestration/state/spend]
async function runConsultCli(argv: readonly string[]): Promise<CliResult> {
  const boardPath = argValue(argv, "--board");
  const packetPath = argValue(argv, "--packet");
  if (!boardPath || !packetPath) {
    return { code: 2, stdout: "", stderr: "usage: consult --board <units.json> --packet <packet.json> [--live] [--params <parameters.json>] [--spend-dir <dir>]\n" };
  }
  const board = (await readJson(boardPath)) as Board;
  const packet = (await readJson(packetPath)) as ResidualPacket;
  const parameters = await readJson(argValue(argv, "--params") ?? "tools/orchestration/parameters.json");
  const result = await runConsult(board, packet, parameters, {
    live: argv.includes("--live"),
    env: process.env,
    spendDir: argValue(argv, "--spend-dir") ?? "tools/orchestration/state/spend",
    now: () => new Date(),
  });
  return { code: result.status === "advised" ? 0 : 3, stdout: canonicalJson(result) + "\n", stderr: "" };
}

const invokedAsMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsMain) {
  runCli(process.argv.slice(2)).then(
    (result) => {
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      process.exitCode = result.code;
    },
    (err: unknown) => {
      process.stderr.write(`tracker cli failed: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 2;
    },
  );
}
