import assert from "node:assert/strict";
import test from "node:test";
import { computeClaims } from "../tools/tracker/src/claims.js";
import { buildGraph } from "../tools/tracker/src/graph.js";
import type { AgentProfile, Board, CoordinationEvent } from "../tools/tracker/src/types.js";

const T0 = Date.parse("2026-11-30T00:00:00.000Z");
const iso = (ms: number): string => new Date(ms).toISOString();
const MIN = 60_000;

function boardWith(): Board {
  return {
    revision: 1,
    units: [
      { unit_id: "A", version: "1", title: "a", predecessors: [], lane: "dev", state: "merged", claim: null, block: null },
      { unit_id: "B", version: "1", title: "b", predecessors: ["A"], lane: "dev", state: "unclaimed", claim: null, block: null },
      { unit_id: "C", version: "1", title: "c", predecessors: ["A"], lane: "dev", state: "unclaimed", claim: null, block: null },
    ],
  };
}

const machine: AgentProfile = { agentId: "agent:m", wakeMode: "webhook", capabilities: ["dev"], capacityWipHours: 40, autoAccept: ["dev"] };
const human: AgentProfile = { agentId: "user:h", wakeMode: "human", capabilities: ["dev"], capacityWipHours: 40, autoAccept: [] };
const profiles = new Map([
  [machine.agentId, machine],
  [human.agentId, human],
]);

test("assignment then ACK creates an Active claim; a progress heartbeat makes it Working", () => {
  const graph = buildGraph(boardWith());
  const events: CoordinationEvent[] = [
    { kind: "assignment", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", epoch: 1 },
    { kind: "ack", eventId: "e2", at: iso(T0 + 1 * MIN), unitId: "B", agentId: "agent:m", epoch: 1 },
    { kind: "heartbeat", eventId: "e3", at: iso(T0 + 2 * MIN), agentId: "agent:m", signal: "progress", unitId: "B" },
  ];
  const result = computeClaims(graph, events, profiles, T0 + 10 * MIN);
  const claim = result.claims.find((c) => c.unitId === "B");
  assert.ok(claim);
  assert.equal(claim.state, "Working");
  assert.equal(claim.claimedAt, iso(T0 + 1 * MIN));
  assert.equal(result.workItemStates.get("B"), "Working");
});

test("an unacknowledged offer expires after the wake-mode ACK TTL", () => {
  const graph = buildGraph(boardWith());
  const events: CoordinationEvent[] = [
    { kind: "assignment", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", epoch: 1 },
  ];
  const fresh = computeClaims(graph, events, profiles, T0 + 10 * MIN);
  assert.equal(fresh.claims.find((c) => c.unitId === "B")?.state, "Offered");
  assert.equal(fresh.workItemStates.get("B"), "Assigned");
  const expired = computeClaims(graph, events, profiles, T0 + 31 * MIN); // webhook TTL 30m
  assert.equal(expired.claims.find((c) => c.unitId === "B")?.state, "Expired");
});

test("a machine claim with no heartbeat past the stalled bound is Stalled; the item stays Claimed", () => {
  const graph = buildGraph(boardWith());
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", role: "primary", epoch: 1 },
  ];
  const result = computeClaims(graph, events, profiles, T0 + 200 * MIN);
  const claim = result.claims.find((c) => c.unitId === "B");
  assert.equal(claim?.state, "Stalled");
  assert.equal(result.workItemStates.get("B"), "Claimed"); // Stalled is a Claim state, never a WorkItem state
});

test("a human claim silent past the contact bound is AwaitingContact, not Stalled", () => {
  const graph = buildGraph(boardWith());
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "user:h", role: "primary", epoch: 1 },
  ];
  const result = computeClaims(graph, events, profiles, T0 + 25 * 60 * MIN);
  assert.equal(result.claims.find((c) => c.unitId === "B")?.state, "AwaitingContact");
});

test("a stale ACK from an older epoch is fenced and creates nothing (H14)", () => {
  const graph = buildGraph(boardWith());
  const events: CoordinationEvent[] = [
    { kind: "assignment", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", epoch: 2 },
    { kind: "ack", eventId: "e2", at: iso(T0 + 1 * MIN), unitId: "B", agentId: "agent:m", epoch: 1 },
  ];
  const result = computeClaims(graph, events, profiles, T0 + 10 * MIN);
  assert.equal(result.staleAcksIgnored, 1);
  const claim = result.claims.find((c) => c.unitId === "B");
  assert.equal(claim?.state, "Offered"); // the epoch-2 offer is still open
  assert.equal(claim?.claimedAt, null);
});

test("a second primary claim is demoted to collaborator and the conflict is surfaced (H1)", () => {
  const graph = buildGraph(boardWith());
  const other: AgentProfile = { agentId: "agent:n", wakeMode: "webhook", capabilities: ["dev"], capacityWipHours: 40, autoAccept: ["dev"] };
  const all = new Map(profiles);
  all.set(other.agentId, other);
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", role: "primary", epoch: 1 },
    { kind: "claim", eventId: "e2", at: iso(T0 + 1 * MIN), unitId: "B", agentId: "agent:n", role: "primary", epoch: 1 },
  ];
  const result = computeClaims(graph, events, all, T0 + 10 * MIN);
  assert.deepEqual(result.doubleClaims, [{ unitId: "B", keptAgentId: "agent:m", demotedAgentId: "agent:n" }]);
  assert.equal(result.claims.find((c) => c.agentId === "agent:n")?.role, "collaborator");
});

test("release closes the claim and opens the pair re-assignment cooldown (H4)", () => {
  const graph = buildGraph(boardWith());
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", role: "primary", epoch: 1 },
    { kind: "release", eventId: "e2", at: iso(T0 + 30 * MIN), unitId: "B", agentId: "agent:m" },
  ];
  const result = computeClaims(graph, events, profiles, T0 + 40 * MIN);
  assert.equal(result.claims.find((c) => c.unitId === "B")?.state, "Released");
  assert.deepEqual(result.bans, [{ unitId: "B", agentId: "agent:m", until: iso(T0 + 30 * MIN + 120 * MIN) }]);
});

test("a working collaborator carries the item to Working even when the primary is silent", () => {
  const graph = buildGraph(boardWith());
  const other: AgentProfile = { agentId: "agent:n", wakeMode: "webhook", capabilities: ["dev"], capacityWipHours: 40, autoAccept: ["dev"] };
  const all = new Map(profiles);
  all.set(other.agentId, other);
  const events: CoordinationEvent[] = [
    { kind: "claim", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", role: "primary", epoch: 1 },
    { kind: "claim", eventId: "e2", at: iso(T0), unitId: "B", agentId: "agent:n", role: "collaborator", epoch: 1 },
    { kind: "heartbeat", eventId: "e3", at: iso(T0 + 5 * MIN), agentId: "agent:n", signal: "progress", unitId: "B" },
  ];
  const result = computeClaims(graph, events, all, T0 + 30 * MIN);
  assert.equal(result.workItemStates.get("B"), "Working");
});

test("a board claim without events: Active, age unknown, stalled verdict indeterminate", () => {
  const board: Board = {
    revision: 1,
    units: [
      { unit_id: "B2", version: "1", title: "b2", predecessors: [], lane: "dev", state: "claimed", claim: { owner: "someone" }, block: null },
    ],
  };
  const graph = buildGraph(board);
  const result = computeClaims(graph, [], profiles, T0 + 500 * MIN);
  const claim = result.claims.find((c) => c.unitId === "B2");
  assert.ok(claim);
  assert.equal(claim.source, "board");
  assert.equal(claim.state, "Active");
  assert.equal(claim.ageMinutes, null);
  assert.equal(claim.heartbeatEvidence, "absent");
});

test("an open external-blocker help request composes the item state Blocked; other help is NeedsHelp", () => {
  const graph = buildGraph(boardWith());
  const blocked: CoordinationEvent[] = [
    { kind: "help", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", reason: "blocked-external" },
  ];
  assert.equal(computeClaims(graph, blocked, profiles, T0).workItemStates.get("B"), "Blocked");
  const stuck: CoordinationEvent[] = [
    { kind: "help", eventId: "e1", at: iso(T0), unitId: "B", agentId: "agent:m", reason: "stuck" },
  ];
  assert.equal(computeClaims(graph, stuck, profiles, T0).workItemStates.get("B"), "NeedsHelp");
});
