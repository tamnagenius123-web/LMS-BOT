import assert from "node:assert/strict";
import test from "node:test";
import { minCostMatching, pairKey, proposeAssignments } from "../tools/tracker/src/assign.js";
import { computeClaims } from "../tools/tracker/src/claims.js";
import { computeCriticality } from "../tools/tracker/src/criticality.js";
import { buildGraph } from "../tools/tracker/src/graph.js";
import { rankStations, stationStats } from "../tools/tracker/src/stations.js";
import type { StationStats } from "../tools/tracker/src/stations.js";
import type { AgentProfile, Board, CoordinationEvent } from "../tools/tracker/src/types.js";
import { DEFAULT_PARAMS } from "../tools/tracker/src/types.js";

const T0 = Date.parse("2026-11-30T00:00:00.000Z");
const iso = (ms: number): string => new Date(ms).toISOString();
const MIN = 60_000;

const board: Board = {
  revision: 1,
  units: [
    { unit_id: "R1", version: "1", title: "dev work", predecessors: [], lane: "dev", state: "unclaimed", claim: null, block: null },
    { unit_id: "R2", version: "1", title: "design work", predecessors: [], lane: "design", state: "unclaimed", claim: null, block: null },
  ],
};

const devAgent: AgentProfile = { agentId: "agent:dev", wakeMode: "webhook", capabilities: ["dev"], capacityWipHours: 40, autoAccept: ["dev"] };
const designAgent: AgentProfile = { agentId: "agent:design", wakeMode: "webhook", capabilities: ["design"], capacityWipHours: 40, autoAccept: ["design"] };
const profiles = new Map([
  [devAgent.agentId, devAgent],
  [designAgent.agentId, designAgent],
]);

function freshClaims(heartbeatAt: number) {
  const events: CoordinationEvent[] = [
    { kind: "heartbeat", eventId: "h1", at: iso(heartbeatAt), agentId: "agent:dev", signal: "alive" },
    { kind: "heartbeat", eventId: "h2", at: iso(heartbeatAt), agentId: "agent:design", signal: "alive" },
  ];
  return computeClaims(buildGraph(board), events, profiles, T0 + 10 * MIN, DEFAULT_PARAMS);
}

test("Algorithm D: capability-matched proposals for both ready units, deterministic across runs", () => {
  const graph = buildGraph(board);
  const criticality = computeCriticality(graph);
  const claims = freshClaims(T0 + 5 * MIN);
  const estimates = new Map([
    ["R1", 5],
    ["R2", 5],
  ]);
  const first = proposeAssignments(graph, ["R1", "R2"], criticality, claims, profiles, estimates, new Set(), T0 + 10 * MIN, DEFAULT_PARAMS);
  const second = proposeAssignments(graph, ["R1", "R2"], criticality, claims, profiles, estimates, new Set(), T0 + 10 * MIN, DEFAULT_PARAMS);
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.proposals.map((p) => [p.workItemId, p.agentId]),
    [
      ["R1", "agent:dev"],
      ["R2", "agent:design"],
    ],
  );
  assert.deepEqual(first.unassigned, []);
});

test("Algorithm D: a stale heartbeat removes the agent from eligibility (capacity gap escalates)", () => {
  const graph = buildGraph(board);
  const criticality = computeCriticality(graph);
  const claims = freshClaims(T0 - 500 * MIN); // heartbeats 500m old at evaluation time base
  const estimates = new Map([
    ["R1", 5],
    ["R2", 5],
  ]);
  // Evaluate at the heartbeat time + 500m so both agents are stale.
  const result = proposeAssignments(graph, ["R1"], criticality, claims, profiles, estimates, new Set(), T0 + 500 * MIN, DEFAULT_PARAMS);
  assert.deepEqual(result.proposals, []);
  assert.equal(result.unassigned[0]?.workItemId, "R1");
});

test("Algorithm D: a previously auto-assigned pair is never proposed again", () => {
  const graph = buildGraph(board);
  const criticality = computeCriticality(graph);
  const claims = freshClaims(T0 + 5 * MIN);
  const banned = new Set([pairKey("R1", "agent:dev")]);
  const result = proposeAssignments(graph, ["R1"], criticality, claims, profiles, new Map([["R1", 5]]), banned, T0 + 10 * MIN, DEFAULT_PARAMS);
  assert.deepEqual(result.proposals, []);
  assert.equal(result.unassigned.length, 1);
});

test("Algorithm D: min-cost matching reassigns through an augmenting path instead of failing", () => {
  // Task 0 can take agents 0 or 1; task 1 can take only agent 0.
  // Greedy by task order would strand task 1; the augmenting path
  // moves task 0 to agent 1.
  const matching = minCostMatching(2, 2, [
    { task: 0, agent: 0, cost: 1 },
    { task: 0, agent: 1, cost: 5 },
    { task: 1, agent: 0, cost: 1 },
  ]);
  assert.equal(matching.get(0), 1);
  assert.equal(matching.get(1), 0);
});

test("Algorithm B: with no completion history the station is insufficient and rho is UNKNOWN", () => {
  const graph = buildGraph(board);
  const criticality = computeCriticality(graph);
  const stats = stationStats(graph, criticality, [], 14, T0);
  const dev = stats.get("dev");
  assert.ok(dev);
  assert.equal(dev.confidence, "insufficient");
  assert.equal(dev.rho, null);
  assert.equal(dev.queueDepth, 1);
});

test("Algorithm B: bottleneck ranking is lexicographic — blocked exposure before utilization", () => {
  const mk = (station: string, blockedExposure: number, rho: number | null): StationStats => ({
    station,
    arrivals: 0,
    completions: 0,
    lambdaPerDay: null,
    muPerDay: null,
    rho,
    queueDepth: 0,
    backlogAgeP80Hours: null,
    blockedExposure,
    confidence: "stable",
  });
  const ranked = rankStations(
    new Map([
      ["low-exposure-high-rho", mk("low-exposure-high-rho", 1, 0.99)],
      ["high-exposure", mk("high-exposure", 10, 0.1)],
      ["mid-exposure-unknown-rho", mk("mid-exposure-unknown-rho", 5, null)],
    ]),
  );
  assert.deepEqual(
    ranked.map((s) => s.station),
    ["high-exposure", "mid-exposure-unknown-rho", "low-exposure-high-rho"],
  );
});
