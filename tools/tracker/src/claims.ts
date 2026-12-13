import type { BoardGraph } from "./graph.js";
import { computeFrontier } from "./graph.js";
import type {
  AgentProfile,
  ClaimState,
  CoordinationEvent,
  HelpReason,
  TrackerParams,
  WorkItemState,
} from "./types.js";
import { DEFAULT_PARAMS } from "./types.js";
import { minutesBetween, parseTime } from "./util.js";

// Claim-state computation (state machine section 4 of the answer, in
// the D19 vocabulary). Two levels: each participation is a Claim with
// its own lifecycle; the WorkItem state is composed from the board
// plus all of its claims. Fencing is by monotonic assignment epoch:
// a stale ACK or claim from an older epoch is ignored, never applied
// (hazard H14). The first primary claim in event order wins; a later
// primary claim on the same unit is demoted to collaborator and the
// conflict is surfaced as a hazard (H1), not silently resolved.

export interface ComputedClaim {
  readonly unitId: string;
  readonly agentId: string;
  readonly role: "primary" | "collaborator" | "verifier";
  readonly epoch: number;
  readonly source: "board" | "events";
  readonly state: ClaimState;
  readonly claimedAt: string | null;
  readonly ageMinutes: number | null;
  readonly lastHeartbeatAt: string | null;
  readonly lastProgressAt: string | null;
  /** "absent" when no heartbeat evidence exists for this claim at all;
   * the stalled verdict is then indeterminate, not negative. */
  readonly heartbeatEvidence: "present" | "absent";
}

export interface ReassignmentBan {
  readonly unitId: string;
  readonly agentId: string;
  readonly until: string;
}

export interface ClaimComputation {
  readonly claims: readonly ComputedClaim[];
  readonly workItemStates: ReadonlyMap<string, WorkItemState>;
  readonly openHelp: ReadonlyMap<string, readonly HelpReason[]>;
  readonly bans: readonly ReassignmentBan[];
  readonly doubleClaims: readonly { readonly unitId: string; readonly keptAgentId: string; readonly demotedAgentId: string }[];
  readonly staleAcksIgnored: number;
  readonly staleClaimsIgnored: number;
  readonly lastHeartbeatByAgent: ReadonlyMap<string, { readonly aliveAt: number | null; readonly progressAt: number | null }>;
}

interface ClaimRecord {
  unitId: string;
  agentId: string;
  role: "primary" | "collaborator" | "verifier";
  epoch: number;
  source: "board" | "events";
  claimedAtMs: number | null;
  closed: ClaimState | null; // Released | Transferred | Completed once closed
  offeredAtMs: number | null; // assignment offers only
  isOffer: boolean;
}

export function ackTtlMinutes(profile: AgentProfile | undefined, params: TrackerParams): number {
  if (!profile) return params.ackTtlMinutes.webhook;
  switch (profile.wakeMode) {
    case "webhook":
      return params.ackTtlMinutes.webhook;
    case "always-on":
      return params.ackTtlMinutes.alwaysOn;
    case "human":
      return params.ackTtlMinutes.human;
    case "polling":
      return params.ackTtlMinutes.pollingMultiplier * (profile.pollIntervalMinutes ?? 20);
  }
}

export function heartbeatFresh(
  last: { aliveAt: number | null; progressAt: number | null } | undefined,
  profile: AgentProfile | undefined,
  nowMs: number,
  params: TrackerParams,
): boolean {
  if (!last) return false;
  const seen = Math.max(last.aliveAt ?? -Infinity, last.progressAt ?? -Infinity);
  if (!Number.isFinite(seen)) return false;
  const bound = profile?.wakeMode === "human" ? params.humanContactAfterMinutes : params.stalledAfterMinutes;
  return minutesBetween(seen, nowMs) <= bound;
}

export function computeClaims(
  graph: BoardGraph,
  events: readonly CoordinationEvent[],
  profiles: ReadonlyMap<string, AgentProfile>,
  nowMs: number,
  params: TrackerParams = DEFAULT_PARAMS,
): ClaimComputation {
  const sorted = [...events].sort((a, b) => {
    const d = parseTime(a.at) - parseTime(b.at);
    return d !== 0 ? d : a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;
  });

  // Heartbeats: global per agent, and per (agent, unit) progress.
  // Progress on a different unit must not mark this claim Working, so
  // unit-scoped progress is tracked separately from unit-less progress.
  const KEY_SEP = "\u0000";
  const lastByAgent = new Map<string, { aliveAt: number | null; progressAt: number | null }>();
  const lastUnitHeartbeat = new Map<string, number>();
  const lastUnitProgress = new Map<string, number>();
  const unitlessProgressAgents = new Set<string>();
  for (const ev of sorted) {
    if (ev.kind !== "heartbeat") continue;
    const at = parseTime(ev.at);
    const entry = lastByAgent.get(ev.agentId) ?? { aliveAt: null, progressAt: null };
    if (ev.signal === "alive") entry.aliveAt = Math.max(entry.aliveAt ?? -Infinity, at);
    else entry.progressAt = Math.max(entry.progressAt ?? -Infinity, at);
    lastByAgent.set(ev.agentId, entry);
    if (ev.signal === "progress" && !ev.unitId) unitlessProgressAgents.add(ev.agentId);
    if (ev.unitId) {
      const key = ev.agentId + KEY_SEP + ev.unitId;
      lastUnitHeartbeat.set(key, Math.max(lastUnitHeartbeat.get(key) ?? -Infinity, at));
      if (ev.signal === "progress") {
        lastUnitProgress.set(key, Math.max(lastUnitProgress.get(key) ?? -Infinity, at));
      }
    }
  }

  const records: ClaimRecord[] = [];
  const offers = new Map<string, ClaimRecord>();
  const unitEpoch = new Map<string, number>();
  const openHelp = new Map<string, HelpReason[]>();
  const reviewOpen = new Set<string>();
  const bans: ReassignmentBan[] = [];
  const doubleClaims: { unitId: string; keptAgentId: string; demotedAgentId: string }[] = [];
  let staleAcksIgnored = 0;
  let staleClaimsIgnored = 0;

  const activePrimary = (unitId: string): ClaimRecord | undefined =>
    records.find((r) => r.unitId === unitId && r.role === "primary" && r.closed === null && !r.isOffer);

  // Board claims are incumbent primaries (the board is authoritative
  // for the fact of the claim; events refine its lifecycle).
  for (const id of graph.order) {
    const unit = graph.units.get(id);
    if (unit && unit.claim) {
      records.push({
        unitId: id, agentId: unit.claim.owner, role: "primary", epoch: 0,
        source: "board", claimedAtMs: null, closed: null, offeredAtMs: null, isOffer: false,
      });
    }
  }

  for (const ev of sorted) {
    const at = parseTime(ev.at);
    switch (ev.kind) {
      case "assignment": {
        const epoch = unitEpoch.get(ev.unitId) ?? 0;
        if (ev.epoch < epoch) break;
        unitEpoch.set(ev.unitId, ev.epoch);
        const offer: ClaimRecord = {
          unitId: ev.unitId, agentId: ev.agentId, role: "primary", epoch: ev.epoch,
          source: "events", claimedAtMs: null, closed: null, offeredAtMs: at, isOffer: true,
        };
        records.push(offer);
        offers.set(ev.unitId, offer);
        break;
      }
      case "ack": {
        const epoch = unitEpoch.get(ev.unitId) ?? 0;
        if (ev.epoch < epoch) {
          staleAcksIgnored++;
          break;
        }
        const offer = offers.get(ev.unitId);
        if (offer && offer.agentId === ev.agentId && offer.epoch === ev.epoch && offer.closed === null) {
          offer.isOffer = false;
          offer.claimedAtMs = at;
          offers.delete(ev.unitId);
        } else if (!activePrimary(ev.unitId)) {
          records.push({
            unitId: ev.unitId, agentId: ev.agentId, role: "primary", epoch: ev.epoch,
            source: "events", claimedAtMs: at, closed: null, offeredAtMs: null, isOffer: false,
          });
        }
        break;
      }
      case "claim": {
        const epoch = unitEpoch.get(ev.unitId) ?? 0;
        if (ev.epoch < epoch) {
          staleClaimsIgnored++;
          break;
        }
        unitEpoch.set(ev.unitId, Math.max(epoch, ev.epoch));
        let role = ev.role;
        if (role === "primary") {
          const incumbent = activePrimary(ev.unitId);
          if (incumbent && incumbent.agentId !== ev.agentId) {
            doubleClaims.push({ unitId: ev.unitId, keptAgentId: incumbent.agentId, demotedAgentId: ev.agentId });
            role = "collaborator";
          } else if (incumbent && incumbent.agentId === ev.agentId) {
            break; // same agent re-claiming: no duplicate record
          }
        }
        records.push({
          unitId: ev.unitId, agentId: ev.agentId, role, epoch: ev.epoch,
          source: "events", claimedAtMs: at, closed: null, offeredAtMs: null, isOffer: false,
        });
        break;
      }
      case "release": {
        const rec = records.find((r) => r.unitId === ev.unitId && r.agentId === ev.agentId && r.closed === null && !r.isOffer);
        if (rec) {
          rec.closed = "Released";
          bans.push({
            unitId: ev.unitId, agentId: ev.agentId,
            until: new Date(at + params.reassignmentCooldownMinutes * 60_000).toISOString(),
          });
        }
        break;
      }
      case "transfer": {
        const rec = records.find((r) => r.unitId === ev.unitId && r.agentId === ev.fromAgentId && r.closed === null && !r.isOffer);
        if (rec) {
          rec.closed = "Transferred";
          bans.push({
            unitId: ev.unitId, agentId: ev.fromAgentId,
            until: new Date(at + params.reassignmentCooldownMinutes * 60_000).toISOString(),
          });
          records.push({
            unitId: ev.unitId, agentId: ev.toAgentId, role: rec.role, epoch: rec.epoch,
            source: "events", claimedAtMs: at, closed: null, offeredAtMs: null, isOffer: false,
          });
        }
        break;
      }
      case "complete": {
        const rec = records.find((r) => r.unitId === ev.unitId && r.agentId === ev.agentId && r.closed === null && !r.isOffer);
        if (rec) rec.closed = "Completed";
        break;
      }
      case "help": {
        const list = openHelp.get(ev.unitId) ?? [];
        if (!list.includes(ev.reason)) list.push(ev.reason);
        openHelp.set(ev.unitId, list);
        break;
      }
      case "help-close": {
        openHelp.delete(ev.unitId);
        break;
      }
      case "review": {
        if (ev.state === "open") reviewOpen.add(ev.unitId);
        else reviewOpen.delete(ev.unitId);
        break;
      }
      default:
        break;
    }
  }

  const claims: ComputedClaim[] = records.map((rec) => {
    const profile = profiles.get(rec.agentId);
    const key = rec.agentId + "\u0000" + rec.unitId;
    const lastBeat = lastUnitHeartbeat.get(key) ?? lastByAgent.get(rec.agentId)?.aliveAt ?? null;
    // Unit-scoped progress wins; a unit-less progress signal is the
    // only global fallback (it asserts work, but not on another unit).
    const unitProg = lastUnitProgress.get(key);
    const lastProg = unitProg ?? (unitlessProgressAgents.has(rec.agentId) ? lastByAgent.get(rec.agentId)?.progressAt ?? null : null);
    let state: ClaimState;
    if (rec.closed !== null) {
      state = rec.closed;
    } else if (rec.isOffer) {
      const ttl = ackTtlMinutes(profile, params);
      state = rec.offeredAtMs !== null && minutesBetween(rec.offeredAtMs, nowMs) > ttl ? "Expired" : "Offered";
    } else {
      const human = profile?.wakeMode === "human";
      const silenceBound = human ? params.humanContactAfterMinutes : params.stalledAfterMinutes;
      const progressFresh =
        lastProg !== null &&
        (rec.claimedAtMs === null || lastProg >= rec.claimedAtMs) &&
        minutesBetween(lastProg, nowMs) <= silenceBound;
      if (progressFresh) {
        state = "Working";
      } else if (rec.claimedAtMs === null && lastBeat === null && lastProg === null) {
        state = "Active"; // no time evidence at all: verdict indeterminate
      } else {
        const reference = Math.max(rec.claimedAtMs ?? -Infinity, lastBeat ?? -Infinity, lastProg ?? -Infinity);
        const silence = Number.isFinite(reference) ? minutesBetween(reference, nowMs) : Infinity;
        if (silence > silenceBound) state = human ? "AwaitingContact" : "Stalled";
        else state = "Active";
      }
    }
    return {
      unitId: rec.unitId,
      agentId: rec.agentId,
      role: rec.role,
      epoch: rec.epoch,
      source: rec.source,
      state,
      claimedAt: rec.claimedAtMs !== null ? new Date(rec.claimedAtMs).toISOString() : null,
      ageMinutes: rec.claimedAtMs !== null ? minutesBetween(rec.claimedAtMs, nowMs) : null,
      lastHeartbeatAt: lastBeat !== null ? new Date(lastBeat).toISOString() : null,
      lastProgressAt: lastProg !== null ? new Date(lastProg).toISOString() : null,
      heartbeatEvidence: lastBeat === null && lastProg === null ? "absent" : "present",
    };
  });

  // WorkItem state composition (answer section 4.2, base-design
  // priority: NeedsHelp is displayed ahead of lesser states).
  const frontier = computeFrontier(graph);
  const readySet = new Set(frontier.ready);
  const claimsByUnit = new Map<string, ComputedClaim[]>();
  for (const c of claims) {
    const list = claimsByUnit.get(c.unitId) ?? [];
    list.push(c);
    claimsByUnit.set(c.unitId, list);
  }
  const workItemStates = new Map<string, WorkItemState>();
  for (const id of graph.order) {
    const unit = graph.units.get(id);
    if (!unit) continue;
    if (unit.state === "merged") {
      workItemStates.set(id, "Done");
      continue;
    }
    if (unit.state === "blocked_source") {
      workItemStates.set(id, "BlockedSource");
      continue;
    }
    const help = openHelp.get(id) ?? [];
    if (help.length > 0) {
      workItemStates.set(id, help.every((r) => r === "blocked-external") ? "Blocked" : "NeedsHelp");
      continue;
    }
    const unitClaims = claimsByUnit.get(id) ?? [];
    if (reviewOpen.has(id) && unitClaims.some((c) => c.state === "Working" || c.state === "Active")) {
      workItemStates.set(id, "UnderReview");
      continue;
    }
    if (unitClaims.some((c) => c.state === "Working")) {
      workItemStates.set(id, "Working");
      continue;
    }
    if (unitClaims.some((c) => (c.state === "Active" || c.state === "Stalled" || c.state === "AwaitingContact") && c.role === "primary")) {
      workItemStates.set(id, "Claimed");
      continue;
    }
    if (unitClaims.some((c) => c.state === "Offered")) {
      workItemStates.set(id, "Assigned");
      continue;
    }
    workItemStates.set(id, readySet.has(id) ? "Ready" : "Unclaimed");
  }

  return {
    claims,
    workItemStates,
    openHelp,
    bans,
    doubleClaims,
    staleAcksIgnored,
    staleClaimsIgnored,
    lastHeartbeatByAgent: lastByAgent,
  };
}
