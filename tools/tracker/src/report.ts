import { computeClaims } from "./claims.js";
import type { ComputedClaim } from "./claims.js";
import { computeCriticality, dispatchOrder } from "./criticality.js";
import { buildGraph, computeFrontier, TrackerGraphError } from "./graph.js";
import { projectNegotiations } from "./negotiation.js";
import type { NegotiationProjection } from "./negotiation.js";
import type { BoardGraph } from "./graph.js";
import { boardSnapshotHash, regenerateViews } from "./regenerate.js";
import type { TrackerViews } from "./regenerate.js";
import type { AgentProfile, Board, CoordinationEvent, TrackerParams, WorkItemState } from "./types.js";
import { DEFAULT_PARAMS } from "./types.js";

// Board health report: the read-only projection the CLI prints.
// Everything in it is derived from the board snapshot plus the
// coordination events supplied by the caller; nothing is written
// back. Claim ages exist only where events carry timestamps — board
// claims without event evidence are reported with age unknown, never
// with an invented one.

export interface HealthReport {
  readonly boardRevision: number;
  readonly snapshotHash: string;
  readonly freshness: TrackerViews["freshness"];
  readonly evaluatedAt: string;
  readonly totals: {
    readonly units: number;
    readonly merged: number;
    readonly ready: number;
    readonly waiting: number;
    readonly claimed: number;
    readonly blockedSource: number;
  };
  readonly workItemStateCounts: readonly { readonly state: WorkItemState; readonly count: number }[];
  /** Ready units in Algorithm E dispatch order. */
  readonly readyOrdered: readonly { readonly unitId: string; readonly title: string; readonly impact: number; readonly exposure: number }[];
  readonly activeClaims: readonly ComputedClaim[];
  readonly stalledClaims: readonly ComputedClaim[];
  readonly noHeartbeatClaims: readonly ComputedClaim[];
  readonly blockedSourceUnits: readonly { readonly unitId: string; readonly title: string; readonly reason: string }[];
  readonly doubleClaims: readonly { readonly unitId: string; readonly keptAgentId: string; readonly demotedAgentId: string }[];
  readonly staleSignalsIgnored: { readonly acks: number; readonly claims: number };
  readonly integrityIssues: readonly string[];
  readonly graphCycle: string | null;
  /** Claim negotiation projection through the orchestration kernel. */
  readonly negotiation: Omit<NegotiationProjection, "derivedEvents">;
  /** The CLI wires no Decider port (no credential flow in tools/),
   * so residual consultation reports NOT_RUN by construction. */
  readonly deciderStatus: "not_run:decider_unconfigured";
}

export function buildHealthReport(
  board: Board,
  events: readonly CoordinationEvent[],
  profiles: ReadonlyMap<string, AgentProfile>,
  nowMs: number,
  params: TrackerParams = DEFAULT_PARAMS,
): { readonly report: HealthReport; readonly views: TrackerViews } {
  const evaluatedAt = new Date(nowMs).toISOString();
  const views = regenerateViews(board);
  const hash = boardSnapshotHash(board);
  let graph: BoardGraph;
  try {
    graph = buildGraph(board);
  } catch (err) {
    if (err instanceof TrackerGraphError) {
      return {
        views,
        report: {
          boardRevision: board.revision,
          snapshotHash: hash,
          freshness: "INVALID",
          evaluatedAt,
          totals: { units: board.units.length, merged: 0, ready: 0, waiting: 0, claimed: 0, blockedSource: 0 },
          workItemStateCounts: [],
          readyOrdered: [],
          activeClaims: [],
          stalledClaims: [],
          noHeartbeatClaims: [],
          blockedSourceUnits: [],
          doubleClaims: [],
          staleSignalsIgnored: { acks: 0, claims: 0 },
          integrityIssues: views.graphView.integrityIssues,
          graphCycle: err.cycle.join(" -> "),
          negotiation: { negotiations: [], generations: [], refused: [], actions: [] },
          deciderStatus: "not_run:decider_unconfigured",
        },
      };
    }
    throw err;
  }
  const frontier = computeFrontier(graph);
  const criticality = computeCriticality(graph);
  // Committed takeovers are decided by the kernel and replayed into the
  // claim machine as transfers, so both projections agree on the holder.
  const negotiation = projectNegotiations(graph, events, profiles, nowMs, params);
  const claims = computeClaims(graph, [...events, ...negotiation.derivedEvents], profiles, nowMs, params);
  const ordered = dispatchOrder(frontier.ready, criticality);
  const stateCounts = new Map<WorkItemState, number>();
  for (const state of claims.workItemStates.values()) {
    stateCounts.set(state, (stateCounts.get(state) ?? 0) + 1);
  }
  const open = claims.claims.filter(
    (c) => c.state === "Active" || c.state === "Working" || c.state === "Stalled" || c.state === "AwaitingContact" || c.state === "Offered",
  );
  return {
    views,
    report: {
      boardRevision: board.revision,
      snapshotHash: hash,
      freshness: views.freshness,
      evaluatedAt,
      totals: {
        units: board.units.length,
        merged: board.units.filter((u) => u.state === "merged").length,
        ready: frontier.ready.length,
        waiting: frontier.waiting.length,
        claimed: board.units.filter((u) => u.claim !== null).length,
        blockedSource: frontier.blockedSource.length,
      },
      workItemStateCounts: [...stateCounts.entries()]
        .map(([state, count]) => ({ state, count }))
        .sort((a, b) => (a.state < b.state ? -1 : 1)),
      readyOrdered: ordered.map((id) => ({
        unitId: id,
        title: graph.units.get(id)?.title ?? "",
        impact: criticality.get(id)?.impact ?? 0,
        exposure: criticality.get(id)?.criticalPathExposure ?? 0,
      })),
      activeClaims: open,
      stalledClaims: open.filter((c) => c.state === "Stalled" || c.state === "AwaitingContact"),
      noHeartbeatClaims: open.filter((c) => c.heartbeatEvidence === "absent"),
      blockedSourceUnits: frontier.blockedSource.map((u) => ({
        unitId: u.unit_id,
        title: u.title,
        reason: u.block?.reason ?? "",
      })),
      doubleClaims: claims.doubleClaims,
      staleSignalsIgnored: { acks: claims.staleAcksIgnored, claims: claims.staleClaimsIgnored },
      integrityIssues: views.graphView.integrityIssues,
      graphCycle: null,
      negotiation: { negotiations: negotiation.negotiations, generations: negotiation.generations, refused: negotiation.refused, actions: negotiation.actions },
      deciderStatus: "not_run:decider_unconfigured",
    },
  };
}

function fmtAge(ageMinutes: number | null): string {
  if (ageMinutes === null) return "age unknown (no event timestamps)";
  if (ageMinutes < 60) return `${Math.floor(ageMinutes)}m`;
  if (ageMinutes < 60 * 24) return `${(ageMinutes / 60).toFixed(1)}h`;
  return `${(ageMinutes / (60 * 24)).toFixed(1)}d`;
}

export function renderReport(report: HealthReport): string {
  const lines: string[] = [];
  lines.push(`board health — revision ${report.boardRevision}, snapshot ${report.snapshotHash.slice(0, 12)}, freshness ${report.freshness}`);
  lines.push(`evaluated at ${report.evaluatedAt}; decider: ${report.deciderStatus}`);
  if (report.graphCycle) {
    lines.push(`GRAPH_CYCLE: ${report.graphCycle}`);
    return lines.join("\n") + "\n";
  }
  const t = report.totals;
  lines.push(`units ${t.units} · merged ${t.merged} · ready ${t.ready} · waiting ${t.waiting} · board-claimed ${t.claimed} · blocked_source ${t.blockedSource}`);
  lines.push(`work item states: ${report.workItemStateCounts.map((s) => `${s.state} ${s.count}`).join(" · ") || "none"}`);
  lines.push("");
  lines.push(`ready, in dispatch order (${report.readyOrdered.length}):`);
  for (const r of report.readyOrdered) {
    lines.push(`  ${r.unitId}  impact ${r.impact} · exposure ${r.exposure} · ${r.title}`);
  }
  lines.push("");
  lines.push(`claimed, open (${report.activeClaims.length}):`);
  for (const c of report.activeClaims) {
    lines.push(`  ${c.unitId}  ${c.agentId} [${c.role}/${c.state}] ${fmtAge(c.ageMinutes)}`);
  }
  lines.push("");
  lines.push(`stalled / awaiting contact (${report.stalledClaims.length}):`);
  for (const c of report.stalledClaims) {
    lines.push(`  ${c.unitId}  ${c.agentId} [${c.state}] last heartbeat ${c.lastHeartbeatAt ?? "none"} last progress ${c.lastProgressAt ?? "none"}`);
  }
  if (report.noHeartbeatClaims.length > 0) {
    lines.push("");
    lines.push(`claims with no heartbeat evidence — stalled verdict indeterminate (${report.noHeartbeatClaims.length}):`);
    for (const c of report.noHeartbeatClaims) lines.push(`  ${c.unitId}  ${c.agentId} [${c.state}]`);
  }
  lines.push("");
  lines.push(`blocked_source (${report.blockedSourceUnits.length}):`);
  for (const b of report.blockedSourceUnits) lines.push(`  ${b.unitId}  ${b.title} — ${b.reason}`);
  if (report.doubleClaims.length > 0) {
    lines.push("");
    lines.push("double-claim hazards (first primary kept, later demoted to collaborator):");
    for (const d of report.doubleClaims) lines.push(`  ${d.unitId}  kept ${d.keptAgentId}, demoted ${d.demotedAgentId}`);
  }
  if (report.staleSignalsIgnored.acks > 0 || report.staleSignalsIgnored.claims > 0) {
    lines.push(`stale signals fenced by epoch: acks ${report.staleSignalsIgnored.acks}, claims ${report.staleSignalsIgnored.claims}`);
  }
  const neg = report.negotiation;
  const open = neg.negotiations.filter((n) => n.status !== "closed");
  if (neg.negotiations.length > 0 || neg.refused.length > 0) {
    lines.push("");
    lines.push(`claim negotiations — open ${open.length}, closed ${neg.negotiations.length - open.length}:`);
    for (const n of neg.negotiations) {
      const state = n.status === "closed" ? `${n.disposition} (${n.code})` : `${n.status}, waiting on ${n.waitingOn}, phase ends ${n.phaseDeadline}`;
      lines.push(`  ${n.id}  ${n.unitId} ${n.kind} ${n.requester} -> holder ${n.holder} g${n.generation}: ${state}${n.commit ? ` · commit ${n.commit}` : ""}`);
    }
    for (const a of neg.actions) {
      if (a.type === "escalate") lines.push(`  escalate to ${a.target}: ${a.reason}`);
      if (a.type === "negotiation_proposal") lines.push(`  ${a.negotiationId} yield signals: ${a.recommendation}${a.reasons.length ? ` (${a.reasons.join(", ")})` : ""}`);
    }
    for (const r of neg.refused) lines.push(`  refused ${r.eventId}: ${r.code}`);
  }
  if (report.integrityIssues.length > 0) {
    lines.push("");
    lines.push("integrity issues:");
    for (const issue of report.integrityIssues) lines.push(`  ${issue}`);
  }
  return lines.join("\n") + "\n";
}
