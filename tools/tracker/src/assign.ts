import type { ClaimComputation } from "./claims.js";
import { heartbeatFresh } from "./claims.js";
import type { Criticality } from "./criticality.js";
import { compareCriticality } from "./criticality.js";
import type { BoardGraph } from "./graph.js";
import type { AgentProfile, OMDecision, TrackerParams } from "./types.js";
import { omContext } from "./types.js";
import { compareIds } from "./util.js";

// Algorithm D — minimum-cost bipartite assignment, proposal mode
// only (D2: assignments are proposals until the observation gate and
// explicit opt-in land; this module never executes an assignment).
// Hard eligibility is checked before cost is ever computed: fresh
// heartbeat, capability match, auto-accept for the work class, WIP
// headroom in remaining hours, and no previously auto-assigned pair.
// Cost minimisation runs inside those constraints, lexicographically
// after match cardinality and criticality coverage (D15).

export const ASSIGNMENT_WEIGHTS_VERSION = "tracker-assign-weights-v1";
export const ASSIGNMENT_WEIGHTS = {
  capabilityMismatch: 4,
  loadRatio: 3,
  timeToStartHours: 0.1,
  waitPenalty: 1,
  reassignmentRisk: 8,
} as const;

export interface AssignmentProposal {
  readonly workItemId: string;
  readonly agentId: string;
  readonly cost: number;
  readonly basis: "capability" | "generalist";
}

export interface AssignmentResult {
  readonly proposals: readonly AssignmentProposal[];
  readonly unassigned: readonly { readonly workItemId: string; readonly reason: string }[];
}

interface Edge {
  task: number;
  agent: number;
  cost: number;
}

/** Key form of the previously-auto-assigned pair set (Algorithm D
 * hard guard): a pair in the set is never auto-assigned again. */
export function pairKey(unitId: string, agentId: string): string {
  return unitId + "\u0000" + agentId;
}

export function proposeAssignments(
  graph: BoardGraph,
  readyIds: readonly string[],
  criticality: ReadonlyMap<string, Criticality>,
  claims: ClaimComputation,
  profiles: ReadonlyMap<string, AgentProfile>,
  estimates: ReadonlyMap<string, number>,
  previouslyAutoAssigned: ReadonlySet<string>,
  nowMs: number,
  params: TrackerParams,
): AssignmentResult {
  // Tasks in criticality order: earlier tasks claim capacity first.
  const tasks = [...readyIds].sort((a, b) => {
    const ca = criticality.get(a);
    const cb = criticality.get(b);
    if (ca && cb) return compareCriticality(ca, cb);
    return compareIds(a, b);
  });
  const agents = [...profiles.values()].sort((a, b) => compareIds(a.agentId, b.agentId));

  // Current remaining-hours load per agent (active claims only).
  const load = new Map<string, number>();
  const loadKnown = new Map<string, boolean>();
  for (const agent of agents) {
    load.set(agent.agentId, 0);
    loadKnown.set(agent.agentId, true);
  }
  for (const claim of claims.claims) {
    if (claim.state !== "Active" && claim.state !== "Working") continue;
    if (!load.has(claim.agentId)) continue;
    const est = estimates.get(claim.unitId);
    if (est === undefined) loadKnown.set(claim.agentId, false);
    else load.set(claim.agentId, (load.get(claim.agentId) ?? 0) + est);
  }

  const edges: Edge[] = [];
  const eligible = new Map<number, number[]>();
  // Per-agent guard failures, recorded so an unassigned unit's reason
  // names the data that refused it (issue #810) instead of a bare
  // "no eligible agent": the first failing guard per agent, in the
  // order the guards are checked above.
  const guardFailures = new Map<number, string[]>();
  tasks.forEach((unitId, ti) => {
    const unit = graph.units.get(unitId);
    if (!unit) return;
    const est = estimates.get(unitId) ?? 0;
    agents.forEach((agent, ai) => {
      const fail = (reason: string): void => {
        const list = guardFailures.get(ti) ?? [];
        list.push(`${agent.agentId}: ${reason}`);
        guardFailures.set(ti, list);
      };
      const last = claims.lastHeartbeatByAgent.get(agent.agentId);
      if (!heartbeatFresh(last, agent, nowMs, params)) {
        const seen = last ? Math.max(last.aliveAt ?? -Infinity, last.progressAt ?? -Infinity) : -Infinity;
        fail(Number.isFinite(seen) ? `no fresh heartbeat (last ${new Date(seen).toISOString()})` : "no heartbeat in the event log");
        return;
      }
      const capability = agent.capabilities.includes(unit.lane) ? "capability" : agent.generalist ? "generalist" : null;
      if (capability === null) {
        fail(`no capability for lane "${unit.lane}" and not a generalist`);
        return;
      }
      if (!agent.autoAccept.includes(unit.lane)) {
        fail(`auto-accept does not include lane "${unit.lane}"`);
        return;
      }
      if (previouslyAutoAssigned.has(pairKey(unitId, agent.agentId))) {
        fail("pair previously auto-assigned (re-assignment ban)");
        return;
      }
      const known = loadKnown.get(agent.agentId) ?? false;
      const current = load.get(agent.agentId) ?? 0;
      if (known && current + est > agent.capacityWipHours) {
        fail(`WIP headroom exceeded (load ${current}h + estimate ${est}h > capacity ${agent.capacityWipHours}h)`);
        return;
      }
      const loadRatio = agent.capacityWipHours > 0 ? current / agent.capacityWipHours : 1;
      // Cost terms T (time to start), W (wait penalty) and R
      // (reassignment risk) are defined in the weights but their
      // inputs do not exist in the v1 data (no start-latency
      // observations, no ready-since feed here, pair risk already a
      // hard guard), so they contribute a uniform 0 rather than an
      // invented value.
      const timeToStartHours = 0;
      const waitPenalty = 0;
      const reassignmentRisk = 0;
      const cost =
        ASSIGNMENT_WEIGHTS.capabilityMismatch * (capability === "capability" ? 0 : 1) +
        ASSIGNMENT_WEIGHTS.loadRatio * loadRatio +
        ASSIGNMENT_WEIGHTS.timeToStartHours * timeToStartHours +
        ASSIGNMENT_WEIGHTS.waitPenalty * waitPenalty +
        ASSIGNMENT_WEIGHTS.reassignmentRisk * reassignmentRisk;
      edges.push({ task: ti, agent: ai, cost });
      const list = eligible.get(ti) ?? [];
      list.push(ai);
      eligible.set(ti, list);
    });
  });

  const assignment = minCostMatching(tasks.length, agents.length, edges);
  const proposals: AssignmentProposal[] = [];
  const unassigned: { workItemId: string; reason: string }[] = [];
  tasks.forEach((unitId, ti) => {
    const ai = assignment.get(ti);
    const agent = ai !== undefined ? agents[ai] : undefined;
    if (ai === undefined || !agent) {
      const hasEdges = (eligible.get(ti) ?? []).length > 0;
      const failures = guardFailures.get(ti) ?? [];
      unassigned.push({
        workItemId: unitId,
        reason: hasEdges
          ? "eligible agents exhausted by higher-criticality work"
          : failures.length > 0
            ? `no eligible agent (guards): ${failures.join("; ")}`
            : "no eligible agent (guards): no agent profiles loaded",
      });
      return;
    }
    const edge = edges.find((e) => e.task === ti && e.agent === ai);
    const unit = graph.units.get(unitId);
    proposals.push({
      workItemId: unitId,
      agentId: agent.agentId,
      cost: edge?.cost ?? 0,
      basis: unit && agent.capabilities.includes(unit.lane) ? "capability" : "generalist",
    });
  });
  return { proposals, unassigned };
}

/** Successive shortest augmenting path min-cost matching. Tasks are
 * processed in the given (criticality) order; each takes its cheapest
 * augmenting path, so earlier — more critical — tasks are never
 * displaced by later ones, and within that order total cost is
 * minimised. Shortest paths are computed with SPFA (queue-based
 * Bellman-Ford) because residual backward edges carry negative costs.
 * Deterministic: ties break by agent index, then path order. */
export function minCostMatching(taskCount: number, agentCount: number, edges: readonly Edge[]): Map<number, number> {
  const byTask = new Map<number, Edge[]>();
  for (const e of edges) {
    const list = byTask.get(e.task) ?? [];
    list.push(e);
    byTask.set(e.task, list);
  }
  for (const list of byTask.values()) list.sort((a, b) => a.cost - b.cost || a.agent - b.agent);
  const taskToAgent = new Map<number, number>();
  const agentToTask = new Map<number, number>();
  const n = taskCount + agentCount;
  const neighbors = (node: number): { to: number; cost: number }[] => {
    const out: { to: number; cost: number }[] = [];
    if (node < taskCount) {
      for (const e of byTask.get(node) ?? []) {
        if (taskToAgent.get(node) !== e.agent) out.push({ to: taskCount + e.agent, cost: e.cost });
      }
    } else {
      const holder = agentToTask.get(node - taskCount);
      if (holder !== undefined) {
        const e = (byTask.get(holder) ?? []).find((x) => x.agent === node - taskCount);
        if (e) out.push({ to: holder, cost: -e.cost });
      }
    }
    return out;
  };
  for (let t = 0; t < taskCount; t++) {
    if (taskToAgent.has(t)) continue;
    const dist = new Array<number>(n).fill(Infinity);
    const prev = new Array<number>(n).fill(-1);
    const inQueue = new Array<boolean>(n).fill(false);
    dist[t] = 0;
    const queue: number[] = [t];
    inQueue[t] = true;
    while (queue.length > 0) {
      const u = queue.shift();
      if (u === undefined) break;
      inQueue[u] = false;
      for (const { to, cost } of neighbors(u)) {
        const nd = (dist[u] as number) + cost;
        if (nd < (dist[to] as number)) {
          dist[to] = nd;
          prev[to] = u;
          if (!inQueue[to]) {
            queue.push(to);
            inQueue[to] = true;
          }
        }
      }
    }
    // Cheapest reachable free agent wins; ties by agent index.
    let target = -1;
    let targetDist = Infinity;
    for (let a = 0; a < agentCount; a++) {
      if (agentToTask.has(a)) continue;
      const d = dist[taskCount + a] as number;
      if (d < targetDist) {
        targetDist = d;
        target = taskCount + a;
      }
    }
    if (target < 0 || !Number.isFinite(targetDist)) continue;
    // Augment along the alternating path back to task t: collect the
    // (task, agent) pairs first, then apply them all. Every task and
    // agent whose assignment changes lies on the path (a backward
    // edge leads only to the agent's current holder), so overwriting
    // exactly the path pairs is the complete update.
    const pairs: [number, number][] = [];
    let node: number = target;
    while (node !== t) {
      const p = prev[node];
      if (p === undefined || p < 0) break;
      if (p < taskCount && node >= taskCount) pairs.push([p, node - taskCount]);
      node = p;
    }
    for (const [task, agent] of pairs) {
      taskToAgent.set(task, agent);
      agentToTask.set(agent, task);
    }
  }
  return taskToAgent;
}

export function evaluateAssignments(
  snapshotHash: string,
  evaluatedAt: string,
  result: AssignmentResult,
): OMDecision {
  return {
    context: omContext(snapshotHash, evaluatedAt),
    actions: [
      ...result.proposals.map((p) => ({
        type: "assign" as const,
        workItemId: p.workItemId,
        agentId: p.agentId,
        reason: `proposal only (D2): min-cost eligible match, cost ${p.cost.toFixed(3)}, basis ${p.basis}, weights ${ASSIGNMENT_WEIGHTS_VERSION}`,
      })),
      ...result.unassigned.map((u) => ({
        type: "escalate" as const,
        target: "pm" as const,
        workItemId: u.workItemId,
        reason: `capacity gap: ${u.reason}`,
      })),
    ],
    evidenceRefs: result.proposals.map((p) => `unit:${p.workItemId}`),
    abstentions: [],
    guardResults: ["proposal-mode-d2", "no-claim-seizure", "pair-reassignment-ban", "wip-headroom-checked"],
  };
}
