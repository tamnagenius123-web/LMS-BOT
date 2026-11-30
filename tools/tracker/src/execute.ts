import { proposeAssignments, pairKey } from "./assign.js";
import type { BoardDocument, BoardOp, BoardPatch } from "./board-write.js";
import { computeClaims } from "./claims.js";
import { computeCriticality } from "./criticality.js";
import { buildGraph, computeFrontier } from "./graph.js";
import { projectNegotiations } from "./negotiation.js";
import { pertExpected } from "./overrun.js";
import { conwipGate } from "./queue.js";
import type { AgentProfile, Board, CoordinationEvent, TrackerParams } from "./types.js";
import { DEFAULT_PARAMS } from "./types.js";

// Execution paths the owner switched on (2026-11-30): live assignment and
// split execution, both landing as typed board patches through the board
// writer. Each path runs only when its switch in the parameter manifest is
// "live", and both still pass every guard the proposal mode had:
//
// - assignment: Algorithm D's proposals as before — fresh heartbeat,
//   capability, the agent's own auto-accept opt-in for the lane, WIP
//   headroom, no repeated pair, CONWIP release — then a claim operation
//   that the writer re-checks against the board (unclaimed, unblocked,
//   every predecessor merged). The agent's opt-in is its consent; the owner
//   switch removes the observation gate, not the agent's choice.
// - split: only a split negotiation that was approved *and committed*
//   through the kernel (holder or supervisor consent, fenced generation)
//   registers its children; a proposal or a split candidate never does.

export interface ExecutionSwitches {
  readonly boardWrites: boolean;
  readonly liveAssignment: boolean;
  readonly splitExecution: boolean;
}

export function readSwitches(parameters: unknown): ExecutionSwitches {
  const ex = (parameters as { execution?: Record<string, { value?: unknown }> }).execution ?? {};
  const live = (k: string): boolean => ex[k]?.value === "live";
  return { boardWrites: live("boardWrites"), liveAssignment: live("liveAssignment"), splitExecution: live("splitExecution") };
}

export interface ExecutionPlan {
  readonly patch: BoardPatch | null;
  readonly notes: readonly string[];
}

export function planExecution(
  doc: BoardDocument,
  events: readonly CoordinationEvent[],
  profiles: ReadonlyMap<string, AgentProfile>,
  nowMs: number,
  switches: ExecutionSwitches,
  params: TrackerParams = DEFAULT_PARAMS,
): ExecutionPlan {
  const notes: string[] = [];
  if (!switches.boardWrites) return { patch: null, notes: ["board writes are off"] };
  const board = doc as unknown as Board;
  const graph = buildGraph(board);
  const negotiation = projectNegotiations(graph, events, profiles, nowMs, params);
  const ops: BoardOp[] = [];

  if (switches.splitExecution) {
    for (const n of negotiation.negotiations) {
      if (n.kind !== "split" || n.commit !== "committed:COMMITTED") continue;
      if (n.children.some((c) => graph.units.has(c.unitId))) {
        notes.push(`split ${n.id}: children already on the board`);
        continue;
      }
      const parentTitle = graph.units.get(n.unitId)?.title ?? n.unitId;
      ops.push({
        op: "add_split_children", parent: n.unitId, negotiationId: n.id,
        children: n.children.map((c) => ({ unit_id: c.unitId, title: `${parentTitle} — part ${c.unitId}`, predecessors: c.predecessors })),
      });
    }
  } else notes.push("split execution is off");

  if (switches.liveAssignment) {
    const all = [...events, ...negotiation.derivedEvents];
    const claims = computeClaims(graph, all, profiles, nowMs, params);
    const gate = conwipGate(claims, params);
    if (!gate.releaseAllowed) notes.push(`assignment held by CONWIP (${gate.activeWorkItems}/${gate.cap})`);
    else {
      const estimates = new Map<string, number>();
      const assigned = new Set<string>();
      for (const ev of all) {
        if (ev.kind === "estimate") estimates.set(ev.unitId, pertExpected(ev.estimate));
        if (ev.kind === "assignment") assigned.add(pairKey(ev.unitId, ev.agentId));
      }
      const ready = computeFrontier(graph).ready;
      const result = proposeAssignments(graph, ready, computeCriticality(graph), claims, profiles, estimates, assigned, nowMs, params);
      for (const p of result.proposals) ops.push({ op: "claim", unit_id: p.workItemId, owner: p.agentId });
      for (const u of result.unassigned) notes.push(`unassigned ${u.workItemId}: ${u.reason}`);
    }
  } else notes.push("live assignment is off");

  if (ops.length === 0) return { patch: null, notes: [...notes, "nothing to execute"] };
  return { patch: { expectedRevision: doc.revision, reason: "tracker execute (owner-enabled live paths)", ops }, notes };
}
