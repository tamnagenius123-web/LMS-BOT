import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { applyBoardPatch, renderBoardEdit } from "./board-write.js";
import type { BoardDocument } from "./board-write.js";
import { readJson, runConsult } from "./consult.js";
import { planExecution, readSwitches } from "./execute.js";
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

// Canonical live inputs (issue #810): when --events or --profiles is
// not named, the committed state under tools/orchestration/state/ is
// used when present — the same defaulting idiom as --params and
// --spend-dir below. An explicitly named file is still read strictly.
const DEFAULT_EVENTS_PATH = "tools/orchestration/state/events.json";
const DEFAULT_PROFILES_PATH = "tools/orchestration/state/profiles.json";

async function readJsonIfPresent(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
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
  if (argv[0] === "apply") return runApplyCli(argv.slice(1));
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
  const eventsParsed = eventsPath ? JSON.parse(await readFile(eventsPath, "utf8")) : await readJsonIfPresent(DEFAULT_EVENTS_PATH);
  if (eventsParsed !== undefined) {
    events = asArray<CoordinationEvent>(eventsParsed, "events");
  }
  const profiles = new Map<string, AgentProfile>();
  const profilesPath = argValue(argv, "--profiles");
  const profilesParsed = profilesPath ? JSON.parse(await readFile(profilesPath, "utf8")) : await readJsonIfPresent(DEFAULT_PROFILES_PATH);
  if (profilesParsed !== undefined) {
    for (const profile of asArray<AgentProfile>(profilesParsed, "agents")) {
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

// apply --board <units.json> [--events e.json] [--profiles p.json] [--now iso]
//       [--params tools/orchestration/parameters.json] [--write]
// Plans the owner-enabled execution paths (live assignment, split
// execution) as one typed board patch. Without --write it only prints the
// patch; with --write it re-reads the board, refuses a changed revision,
// and rewrites only the touched units. Landing is a normal PR.
async function runApplyCli(argv: readonly string[]): Promise<CliResult> {
  const boardPath = argValue(argv, "--board");
  if (!boardPath) return { code: 2, stdout: "", stderr: "usage: apply --board <units.json> [--events e.json] [--profiles p.json] [--now iso] [--params p.json] [--write]\n" };
  const text = await readFile(boardPath, "utf8");
  const doc = JSON.parse(text) as BoardDocument;
  const eventsParsed = argValue(argv, "--events") ? await readJson(argValue(argv, "--events") as string) : await readJsonIfPresent(DEFAULT_EVENTS_PATH);
  const events = eventsParsed === undefined ? [] : asArray<CoordinationEvent>(eventsParsed, "events");
  const profiles = new Map<string, AgentProfile>();
  const profilesParsed = argValue(argv, "--profiles") ? await readJson(argValue(argv, "--profiles") as string) : await readJsonIfPresent(DEFAULT_PROFILES_PATH);
  if (profilesParsed !== undefined) {
    for (const p of asArray<AgentProfile>(profilesParsed, "agents")) profiles.set(p.agentId, p);
  }
  const nowArg = argValue(argv, "--now");
  const nowMs = nowArg ? Date.parse(nowArg) : Date.now();
  if (Number.isNaN(nowMs)) return { code: 2, stdout: "", stderr: `--now is not a valid timestamp: ${nowArg}\n` };
  const switches = readSwitches(await readJson(argValue(argv, "--params") ?? "tools/orchestration/parameters.json"));
  const plan = planExecution(doc, events, profiles, nowMs, switches);
  if (plan.patch === null) return { code: 0, stdout: canonicalJson({ patch: null, notes: plan.notes, switches }) + "\n", stderr: "" };
  const result = applyBoardPatch(doc, plan.patch);
  if (!result.ok) return { code: 1, stdout: canonicalJson({ patch: plan.patch, refused: result }) + "\n", stderr: "" };
  let written = false;
  if (argv.includes("--write")) {
    const nowText = await readFile(boardPath, "utf8");
    const current = JSON.parse(nowText) as BoardDocument;
    if (current.revision !== doc.revision) return { code: 1, stdout: "", stderr: `REVISION_CONFLICT: board moved from ${doc.revision} to ${current.revision}\n` };
    await writeFile(boardPath + ".tmp", renderBoardEdit(nowText, current, result.doc), "utf8");
    await rename(boardPath + ".tmp", boardPath);
    written = true;
  }
  return { code: 0, stdout: canonicalJson({ patch: plan.patch, revision: result.doc.revision, digest: result.digest, written, notes: plan.notes }) + "\n", stderr: "" };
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
