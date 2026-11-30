import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { proposeAssignments } from "../tools/tracker/src/assign.js";
import type { BoardDocument } from "../tools/tracker/src/board-write.js";
import { computeClaims } from "../tools/tracker/src/claims.js";
import { runCli } from "../tools/tracker/src/cli.js";
import { computeCriticality } from "../tools/tracker/src/criticality.js";
import { planExecution, readSwitches } from "../tools/tracker/src/execute.js";
import { buildGraph } from "../tools/tracker/src/graph.js";
import { buildHealthReport } from "../tools/tracker/src/report.js";
import type { AgentProfile, Board, CoordinationEvent } from "../tools/tracker/src/types.js";
import { DEFAULT_PARAMS } from "../tools/tracker/src/types.js";

// Live-input contract for issue #810: the committed profiles and
// coordination-event export under tools/orchestration/state/ must keep
// Algorithm D and the claim machine fed with real data. These tests
// pin the invariants, evaluated at the export's own asOf so they are
// deterministic for a given snapshot.

const readJson = (rel: string): unknown =>
  JSON.parse(readFileSync(new URL("../" + rel, import.meta.url), "utf8"));

const BOARD_REL = "docs/design/demo-snippets/roadmap/units.json";
const boardDoc = readJson(BOARD_REL) as BoardDocument;
const board = boardDoc as unknown as Board;
const profilesDoc = readJson("tools/orchestration/state/profiles.json") as { agents: AgentProfile[] };
const eventsDoc = readJson("tools/orchestration/state/events.json") as {
  events: CoordinationEvent[];
  asOf: string;
  boardRevision: number;
};
const profiles = new Map(profilesDoc.agents.map((p) => [p.agentId, p] as const));
const asOfMs = Date.parse(eventsDoc.asOf);

test("live profiles: well-formed, one supervisor, auto-accept inside capabilities", () => {
  const ids = profilesDoc.agents.map((p) => p.agentId);
  assert.equal(new Set(ids).size, ids.length, "agent ids are unique");
  assert.equal(profilesDoc.agents.filter((p) => p.roles?.includes("supervisor")).length, 1, "exactly one supervisor");
  for (const p of profilesDoc.agents) {
    assert.ok(["webhook", "polling", "always-on", "human"].includes(p.wakeMode), `${p.agentId} wake mode`);
    if (p.wakeMode === "polling") assert.ok((p.pollIntervalMinutes ?? 0) > 0, `${p.agentId} polling interval`);
    assert.ok(p.capacityWipHours >= 0, `${p.agentId} capacity`);
    for (const lane of p.autoAccept) {
      assert.ok(p.capabilities.includes(lane), `${p.agentId} auto-accepts ${lane} without the capability`);
    }
  }
});

test("live events: unique ids, parseable timestamps, known kinds", () => {
  const kinds = new Set(["assignment", "ack", "claim", "heartbeat", "release", "transfer", "complete", "help", "help-close", "estimate", "review", "negotiation"]);
  const ids = eventsDoc.events.map((e) => e.eventId);
  assert.equal(new Set(ids).size, ids.length, "event ids are unique");
  for (const e of eventsDoc.events) {
    assert.ok(kinds.has(e.kind), `known kind ${e.kind}`);
    assert.ok(!Number.isNaN(Date.parse(e.at)), `parseable timestamp ${e.at}`);
    assert.ok(Date.parse(e.at) <= asOfMs, `event ${e.eventId} is not after the export asOf`);
  }
});

test("every board claim has heartbeat evidence — stalled verdicts are determinate", () => {
  const graph = buildGraph(board);
  const claims = computeClaims(graph, eventsDoc.events, profiles, asOfMs, DEFAULT_PARAMS);
  const boardClaims = claims.claims.filter((c) => c.source === "board");
  assert.ok(boardClaims.length > 0, "the board carries claims");
  for (const c of boardClaims) {
    assert.equal(c.heartbeatEvidence, "present", `${c.unitId} (${c.agentId}) has heartbeat evidence`);
  }
  const { report } = buildHealthReport(board, eventsDoc.events, profiles, asOfMs, DEFAULT_PARAMS);
  assert.deepEqual(report.noHeartbeatClaims, [], "health report has no indeterminate claims");
});

test("Algorithm D proposes the ready units to the lanes that observably take them", () => {
  const switches = readSwitches(readJson("tools/orchestration/parameters.json"));
  const plan = planExecution(boardDoc, eventsDoc.events, profiles, asOfMs, switches, DEFAULT_PARAMS);
  const proposed = new Map((plan.patch?.ops ?? []).flatMap((op) => (op.op === "claim" ? [[op.unit_id, op.owner] as const] : [])));
  const merged = new Set(board.units.filter((u) => u.state === "merged").map((u) => u.unit_id));
  const readyNow = (id: string): boolean => {
    const unit = board.units.find((u) => u.unit_id === id);
    return unit !== undefined && unit.state === "unclaimed" && unit.claim === null && unit.predecessors.every((p) => merged.has(p));
  };
  if (readyNow("SK03")) assert.equal(proposed.get("SK03"), "agent:dots", "SK03 is proposed to dots");
  if (readyNow("MR06")) assert.equal(proposed.get("MR06"), "agent:claude-build", "MR06 is proposed to the Muse build lane");
});

test("the CLI loads the canonical live inputs when no flags are named", async () => {
  const boardPath = new URL("../" + BOARD_REL, import.meta.url).pathname;
  const result = await runCli(["--board", boardPath, "--now", eventsDoc.asOf]);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(!result.stdout.includes("stalled verdict indeterminate"), "no indeterminate verdicts in the default report");
});

test("guard refusals name the refusing data (per-guard reasons)", () => {
  const T0 = Date.parse("2026-11-30T00:00:00.000Z");
  const MIN = 60_000;
  const mini = {
    revision: 1,
    units: [
      { unit_id: "P", version: "1.0.0", title: "P", predecessors: [], lane: "core", state: "merged", claim: null, block: null },
      { unit_id: "R", version: "1.0.0", title: "R", predecessors: ["P"], lane: "core", state: "unclaimed", claim: null, block: null },
    ],
  } as unknown as Board;
  const graph = buildGraph(mini);
  const criticality = computeCriticality(graph);
  const shy: AgentProfile = { agentId: "agent:shy", wakeMode: "webhook", capabilities: ["core"], capacityWipHours: 8, autoAccept: [] };
  const stale: AgentProfile = { agentId: "agent:stale", wakeMode: "webhook", capabilities: ["core"], capacityWipHours: 8, autoAccept: ["core"] };
  const beats: CoordinationEvent[] = [
    { kind: "heartbeat", eventId: "h-shy", at: new Date(T0).toISOString(), agentId: "agent:shy", signal: "alive" },
    { kind: "heartbeat", eventId: "h-stale", at: new Date(T0 - 500 * MIN).toISOString(), agentId: "agent:stale", signal: "alive" },
  ];
  const claims = computeClaims(graph, beats, new Map([[shy.agentId, shy], [stale.agentId, stale]]), T0 + 10 * MIN, DEFAULT_PARAMS);
  const result = proposeAssignments(graph, ["R"], criticality, claims, new Map([[shy.agentId, shy], [stale.agentId, stale]]), new Map(), new Set(), T0 + 10 * MIN, DEFAULT_PARAMS);
  assert.deepEqual(result.proposals, []);
  const reason = result.unassigned[0]?.reason ?? "";
  assert.ok(reason.includes('agent:shy: auto-accept does not include lane "core"'), reason);
  assert.ok(reason.includes(`agent:stale: no fresh heartbeat (last ${new Date(T0 - 500 * MIN).toISOString()})`), reason);
});
