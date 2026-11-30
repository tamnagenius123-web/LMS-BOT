import assert from "node:assert/strict";
import test from "node:test";
import { computeClaims } from "../tools/tracker/src/claims.js";
import { computeCriticality } from "../tools/tracker/src/criticality.js";
import { buildGraph, longestPaths } from "../tools/tracker/src/graph.js";
import { agedQueue, computeAgentLoads, conwipGate, evaluateConwip, splitCandidates } from "../tools/tracker/src/queue.js";
import type { AgentProfile, Board, CoordinationEvent, TrackerParams } from "../tools/tracker/src/types.js";
import { DEFAULT_PARAMS } from "../tools/tracker/src/types.js";

const T0 = Date.parse("2026-11-30T00:00:00.000Z");
const iso = (ms: number): string => new Date(ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;

const board: Board = {
  revision: 1,
  units: [
    { unit_id: "A", version: "1", title: "a", predecessors: [], lane: "dev", state: "merged", claim: null, block: null },
    { unit_id: "B", version: "1", title: "b", predecessors: ["A"], lane: "dev", state: "unclaimed", claim: null, block: null },
    { unit_id: "C", version: "1", title: "c", predecessors: ["A"], lane: "dev", state: "unclaimed", claim: null, block: null },
    { unit_id: "J", version: "1", title: "join", predecessors: ["B", "C"], lane: "dev", state: "unclaimed", claim: null, block: null },
    { unit_id: "K", version: "1", title: "chain", predecessors: ["J"], lane: "dev", state: "unclaimed", claim: null, block: null },
  ],
};

const agent: AgentProfile = { agentId: "agent:m", wakeMode: "webhook", capabilities: ["dev"], capacityWipHours: 10, autoAccept: ["dev"] };
const profiles = new Map([[agent.agentId, agent]]);

function claimsWith(events: CoordinationEvent[], now: number) {
  return computeClaims(buildGraph(board), events, profiles, now, DEFAULT_PARAMS);
}

test("Algorithm C: load is remaining hours; a full WIP cap makes the agent unavailable", () => {
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", role: "primary", epoch: 1 },
    { kind: "heartbeat", eventId: "e2", at: iso(T0 + 5 * MIN), agentId: "agent:m", signal: "alive" },
  ];
  const claims = claimsWith(events, T0 + 10 * MIN);
  const estimates = new Map([["B", 10]]);
  const loads = computeAgentLoads(claims, profiles, estimates, T0 + 10 * MIN, DEFAULT_PARAMS);
  const load = loads.get("agent:m");
  assert.ok(load);
  assert.equal(load.remainingHours, 10);
  assert.equal(load.availableCapacityHours, 0);
  assert.equal(load.operationalState, "UNAVAILABLE");
  assert.equal(load.unavailableReason, "wip_full");
});

test("Algorithm C: a stale heartbeat makes the agent unavailable before WIP is considered", () => {
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", role: "primary", epoch: 1 },
    { kind: "heartbeat", eventId: "e2", at: iso(T0 + 5 * MIN), agentId: "agent:m", signal: "alive" },
  ];
  const claims = claimsWith(events, T0 + 500 * MIN);
  const loads = computeAgentLoads(claims, profiles, new Map([["B", 1]]), T0 + 500 * MIN, DEFAULT_PARAMS);
  assert.equal(loads.get("agent:m")?.operationalState, "UNAVAILABLE");
  assert.equal(loads.get("agent:m")?.unavailableReason, "heartbeat_stale");
});

test("Algorithm C: aging adds one capped bonus step per interval waited", () => {
  const graph = buildGraph(board);
  const criticality = computeCriticality(graph);
  const readySince = new Map([
    ["B", iso(T0)],
    ["C", iso(T0 + 3 * 24 * HOUR)],
  ]);
  const now = T0 + 3 * 24 * HOUR;
  const entries = agedQueue(["B", "C"], criticality, readySince, now, DEFAULT_PARAMS);
  const b = entries.find((e) => e.unitId === "B");
  const c = entries.find((e) => e.unitId === "C");
  assert.equal(b?.ageBonus, 3); // 3 days at a 24h interval
  assert.equal(c?.ageBonus, 0);
  // B and C are criticality-symmetric here, so the aged entry leads.
  assert.equal(entries[0]?.unitId, "B");
});

test("Algorithm I: CONWIP gate holds release at the cap", () => {
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", role: "primary", epoch: 1 },
  ];
  const claims = claimsWith(events, T0 + 10 * MIN);
  const capped: TrackerParams = { ...DEFAULT_PARAMS, systemWipCap: 1 };
  const gate = conwipGate(claims, capped);
  assert.equal(gate.activeWorkItems, 1);
  assert.equal(gate.releaseAllowed, false);
  const decision = evaluateConwip("test-snapshot-hash", iso(T0), buildGraph(board), claims, [], longestPaths(buildGraph(board)).startingFrom, capped);
  assert.ok(decision.actions.some((a) => a.type === "hold_release"));
});

test("Algorithm I: split candidates come from independent predecessor branches only", () => {
  const graph = buildGraph(board);
  const paths = longestPaths(graph);
  const candidates = splitCandidates(graph, ["J", "K"], paths.startingFrom);
  // J joins B and C (independent branches); K has a single predecessor.
  assert.deepEqual(candidates.map((c) => c.unitId), ["J"]);
  assert.deepEqual(candidates[0]?.partitions, [["B"], ["C"]]);
});
