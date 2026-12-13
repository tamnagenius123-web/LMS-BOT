import type { AuthorityState } from "../../orchestration/kernel/lease.js";
import { EMPTY_AUTHORITY, acquire, complete, handoff, release } from "../../orchestration/kernel/lease.js";
import type { Negotiation, NegotiationPolicy, World } from "../../orchestration/kernel/negotiation.js";
import { DEFAULT_NEGOTIATION_POLICY, step, tick } from "../../orchestration/kernel/negotiation.js";
import { assessYield } from "../../orchestration/kernel/yield.js";
import type { BoardGraph } from "./graph.js";
import { pertExpected } from "./overrun.js";
import type { AgentProfile, CoordinationEvent, Estimate, OMAction, TrackerParams } from "./types.js";
import { DEFAULT_PARAMS } from "./types.js";
import { compareIds, minutesBetween, parseTime } from "./util.js";

// Claim negotiation projection (owner revision of claim exclusivity,
// 2026-11-30 14:38; orchestration kernel G1, vendored under
// tools/orchestration/kernel — semantics live there, not here).
//
// The coordination log is folded through the kernel's authority and
// negotiation reducers in event order: board claims and claim / ack /
// release / complete / transfer events drive generation-fenced grants,
// and `negotiation` events carry kernel commands. Like the rest of the
// tracker this is a projection: it writes nothing. A committed takeover
// surfaces as a derived `transfer` event that the claim machine consumes,
// so exactly one module (the kernel) decides when authority moved.
//
// A claim without a declared write scope gets the synthetic namespace
// `units/<unitId>/`: distinct units never overlap, matching the board's
// one-resource-per-unit practice. Leases do not expire inside this
// projection — staleness stays the claim machine's Stalled verdict.

const NO_EXPIRY_MS = 8.64e15; // the maximum ECMAScript time value
const KEY_SEP = "\u0000";

export interface NegotiationView {
  readonly id: string;
  readonly unitId: string;
  readonly kind: Negotiation["kind"];
  readonly requester: string;
  readonly holder: string;
  readonly generation: number;
  readonly status: Negotiation["status"];
  readonly disposition: string | null;
  readonly code: string | null;
  readonly waitingOn: string | null;
  readonly phaseDeadline: string;
  readonly deadline: string;
  readonly commit: string | null;
  /** Split children as proposed (empty for other kinds). */
  readonly children: readonly { readonly unitId: string; readonly predecessors: readonly string[] }[];
}

export interface NegotiationProjection {
  readonly negotiations: readonly NegotiationView[];
  /** Authority generation per live grant: the value a negotiation `open` must cite. */
  readonly generations: readonly { readonly unitId: string; readonly holder: string; readonly generation: number }[];
  /** Transfers produced by committed takeovers, for the claim machine. */
  readonly derivedEvents: readonly CoordinationEvent[];
  /** Events the kernel refused, with its typed code (never silently applied). */
  readonly refused: readonly { readonly eventId: string; readonly code: string }[];
  readonly actions: readonly OMAction[];
}

export function negotiationPolicy(profiles: ReadonlyMap<string, AgentProfile>, params: TrackerParams): NegotiationPolicy {
  const n = params.negotiation;
  return {
    ...DEFAULT_NEGOTIATION_POLICY,
    negotiationTtlMs: n.overallMinutes * 60_000,
    holderResponseTtlMs: n.holderResponseMinutes * 60_000,
    supervisorResponseTtlMs: n.supervisorResponseMinutes * 60_000,
    counterTtlMs: n.counterMinutes * 60_000,
    supervisors: [...profiles.values()].filter((p) => p.roles?.includes("supervisor")).map((p) => p.agentId).sort(compareIds),
    lease: { ...DEFAULT_NEGOTIATION_POLICY.lease, cooldownMs: { release: params.reassignmentCooldownMinutes * 60_000, voluntary_yield: params.reassignmentCooldownMinutes * 60_000, involuntary_takeover: params.reassignmentCooldownMinutes * 60_000 } },
  };
}

export function projectNegotiations(
  graph: BoardGraph,
  events: readonly CoordinationEvent[],
  profiles: ReadonlyMap<string, AgentProfile>,
  nowMs: number,
  params: TrackerParams = DEFAULT_PARAMS,
): NegotiationProjection {
  const policy = negotiationPolicy(profiles, params);
  const manifest = (unitId: string): string => `${unitId}@${graph.units.get(unitId)?.version ?? "unregistered"}`;
  const refused: { eventId: string; code: string }[] = [];
  const derived: CoordinationEvent[] = [];
  const estimates = new Map<string, Estimate>();
  let world: World = { authority: EMPTY_AUTHORITY, negotiations: {} };
  const take = (eventId: string, r: { state: AuthorityState; result: { ok: boolean; code?: string } }): void => {
    // Authority changes outside `step` happen after the timers due by then.
    world = { ...world, authority: r.state };
    if (!r.result.ok) refused.push({ eventId, code: r.result.code ?? "REFUSED" });
  };
  const claimFor = (eventId: string, unitId: string, agentId: string, at: number, scope?: readonly string[], sha?: string): void => {
    const live = world.authority.grants[unitId];
    if (live !== undefined && live.holder === agentId) return; // re-claim by the holder is not a new grant
    take(eventId, acquire(world.authority, {
      resource: unitId, agent: agentId, ttlMs: NO_EXPIRY_MS - at, manifestHash: manifest(unitId),
      contentHash: sha ?? "unrecorded", writeScope: scope ?? [`units/${unitId}/`],
    }, at, policy.lease));
  };

  for (const id of graph.order) {
    const owner = graph.units.get(id)?.claim?.owner;
    if (owner !== undefined) claimFor(`board:${id}`, id, owner, 0);
  }
  const sorted = [...events].sort((a, b) => parseTime(a.at) - parseTime(b.at) || compareIds(a.eventId, b.eventId));
  for (const ev of sorted) {
    const at = parseTime(ev.at);
    world = tick(world, at, policy); // fire due timers before any authority change
    const grant = "unitId" in ev && ev.unitId !== undefined ? world.authority.grants[ev.unitId] : undefined;
    switch (ev.kind) {
      case "claim":
        if (ev.role === "primary") claimFor(ev.eventId, ev.unitId, ev.agentId, at, ev.writeScope, ev.sha);
        break;
      case "ack":
        claimFor(ev.eventId, ev.unitId, ev.agentId, at);
        break;
      case "release":
        if (grant?.holder === ev.agentId) take(ev.eventId, release(world.authority, ev.unitId, ev.agentId, grant.generation, at, policy.lease));
        break;
      case "complete":
        if (grant?.holder === ev.agentId) take(ev.eventId, complete(world.authority, ev.unitId, ev.agentId, grant.generation, at, policy.lease));
        break;
      case "transfer":
        if (grant?.holder === ev.fromAgentId) {
          take(ev.eventId, handoff(world.authority, { resource: ev.unitId, from: ev.fromAgentId, to: ev.toAgentId, generation: grant.generation, offeredHash: grant.contentHash, acceptedHash: grant.contentHash, ttlMs: NO_EXPIRY_MS - at, cooldown: "release" }, at, policy.lease));
        }
        break;
      case "estimate":
        estimates.set(ev.unitId + KEY_SEP + ev.agentId, ev.estimate);
        break;
      case "negotiation": {
        const before = world.negotiations[ev.command.id];
        const holderBefore = before !== undefined ? world.authority.grants[before.resource]?.holder : undefined;
        const r = step(world, ev.command, at, policy);
        world = r.world;
        if (!r.result.ok) refused.push({ eventId: ev.eventId, code: r.result.code });
        const after = world.negotiations[ev.command.id];
        if (ev.command.type === "commit" && before?.commit === null && after?.commit?.status === "committed" && after.kind === "takeover" && holderBefore !== undefined) {
          derived.push({ kind: "transfer", eventId: `${ev.eventId}:commit`, at: ev.at, unitId: after.resource, fromAgentId: holderBefore, toAgentId: after.requester });
        }
        break;
      }
      default:
        break;
    }
  }
  world = tick(world, nowMs, policy);

  const actions: OMAction[] = [];
  const views: NegotiationView[] = Object.values(world.negotiations)
    .sort((a, b) => a.admittedAtMs - b.admittedAtMs || compareIds(a.id, b.id))
    .map((n) => {
      if (n.status === "escalated") actions.push({ type: "escalate", target: "pm", workItemId: n.resource, reason: `negotiation ${n.id} (${n.kind}) escalated: ${n.escalation ?? "unspecified"}` });
      if (n.terminal?.disposition === "supervisor_hold") actions.push({ type: "escalate", target: "owner", workItemId: n.resource, reason: `negotiation ${n.id} held: ${n.terminal.code}` });
      if (n.status === "awaiting_holder" && n.kind === "takeover") {
        const est = (agent: string): number | null => {
          const e = estimates.get(n.resource + KEY_SEP + agent);
          return e === undefined ? null : pertExpected(e) * 60;
        };
        const holderTotal = est(n.holder);
        const a = assessYield({
          holderRemainingMin: holderTotal === null ? null : Math.max(0, holderTotal - minutesBetween(n.admittedAtMs, nowMs)),
          requesterRemainingMin: est(n.requester), deadlineSlackMin: null,
          holderWipHeadroomMin: null, requesterWipHeadroomMin: null, holderBudgetHeadroom: null, requesterBudgetHeadroom: null,
          leaseExpired: false, holderExplicitlyYielded: false, holderStalled: false, supervisorAuthorizedTransfer: false,
        }, { alpha: params.negotiation.yieldAlpha, version: "yield-signals-v1" });
        actions.push({ type: "negotiation_proposal", workItemId: n.resource, negotiationId: n.id, recommendation: a.recommendation, reasons: [...a.pressure, ...a.missing.map((m) => `missing:${m}`)] });
      }
      const waitingOn = n.status === "awaiting_holder" || n.status === "holder_rejected" ? (n.status === "awaiting_holder" ? n.holder : n.requester)
        : n.status === "awaiting_requester" ? n.requester : n.status === "escalated" ? "supervisor" : null;
      return {
        id: n.id, unitId: n.resource, kind: n.kind, requester: n.requester, holder: n.holder, generation: n.generation,
        status: n.status, disposition: n.terminal?.disposition ?? null, code: n.terminal?.code ?? null, waitingOn,
        phaseDeadline: new Date(n.phaseDeadlineMs).toISOString(), deadline: new Date(n.deadlineMs).toISOString(),
        commit: n.commit === null ? null : `${n.commit.status}:${n.commit.code}`,
        children: n.kind === "split" ? n.proposal.children.map((c) => ({ unitId: c.resource, predecessors: [...c.predecessors] })) : [],
      };
    });
  const generations = Object.values(world.authority.grants)
    .map((g) => ({ unitId: g.resource, holder: g.holder, generation: g.generation }))
    .sort((a, b) => compareIds(a.unitId, b.unitId));
  return { negotiations: views, generations, derivedEvents: derived, refused, actions };
}
