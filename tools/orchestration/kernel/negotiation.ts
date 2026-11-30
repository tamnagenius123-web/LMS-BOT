// G1 — claim negotiation protocol (Astra §2.2.4–§2.2.8; owner revision of
// claim exclusivity 2026-11-30 14:38; P06 transition correctness, P09
// bounded termination, P10 negotiated authority).
//
// Exclusivity stays the default transaction rule; on a bottleneck an agent
// may request join / share / split / takeover. Lifecycle per request:
//
//   awaiting_holder --accept|yield--------------------------> approved
//   awaiting_holder --counter--> awaiting_requester --accept-> approved
//   awaiting_holder --reject--> holder_rejected (share: -> declined)
//   holder_rejected --escalate(new evidence)--> escalated  | phase timeout -> declined
//   awaiting_requester --escalate | phase timeout--> escalated
//   awaiting_holder --phase timeout (silence)--> escalated
//   escalated --supervisor approve|approve_modified|order_yield--> approved
//   escalated --supervisor reject--> declined ; --defer | silence--> supervisor_hold
//   any open --withdraw--> withdrawn ; --generation change--> superseded
//   any open --absolute deadline--> expired
//
// Terminal states are absorbing. Silence is never consent. Approval records
// an agreed plan only; authority moves solely through `commit`, a separate
// all-or-nothing transaction revalidated against the current authority.
// A commit is attempted at most once: an aborted commit (for example a
// receiver hash that does not match the holder's content) is the final
// receipt of that negotiation, and a retry replays it. Recovery is a new
// negotiation, which repeats the holder's consent against the current
// generation — a failed handoff confirmation means the two sides disagree
// about the content, and that is not settled by retrying until it matches.

import type { Result } from "./canonical.js";
import { digest, fail, ok } from "./canonical.js";
import type { AuthorityState, CooldownKind, LeaseError, LeasePolicy } from "./lease.js";
import { DEFAULT_LEASE_POLICY, addDelegation, advanceClock, carveOut, currentGeneration, handoff, isLive } from "./lease.js";
import type { NormalScope } from "./scope.js";
import { normalizeScopes, setCovers, setsOverlap } from "./scope.js";

export type NegotiationKind = "join" | "share" | "split" | "takeover";
export type OpenStatus = "awaiting_holder" | "awaiting_requester" | "holder_rejected" | "escalated";
export type Disposition = "approved" | "declined" | "withdrawn" | "superseded" | "supervisor_hold" | "expired";
export type EscalationReason = "holder_silent" | "new_evidence" | "incompatible_counter" | "counter_timeout" | "deadline_pressure" | "resource_pressure" | "safety";

export interface SplitChild {
  readonly resource: string;
  readonly writeScope: readonly string[];
  /** Predecessors among sibling children (the split must stay acyclic). */
  readonly predecessors: readonly string[];
}

export interface Proposal {
  /** join: write scopes to delegate; share: read scopes; ignored otherwise. */
  readonly scopes: readonly string[];
  readonly children: readonly SplitChild[];
  readonly evidence: readonly string[];
  readonly reason: string;
}

export interface Terminal {
  readonly disposition: Disposition;
  readonly atMs: number;
  readonly by: string;
  readonly code: string;
}

export interface CommitRecord {
  readonly status: "committed" | "aborted";
  readonly atMs: number;
  readonly code: string;
  readonly newGeneration: number | null;
}

export interface Negotiation {
  readonly id: string;
  readonly kind: NegotiationKind;
  readonly resource: string;
  readonly requester: string;
  readonly holder: string;
  /** Claim generation and manifest the request was admitted against. */
  readonly generation: number;
  readonly manifestHash: string;
  readonly proposal: Proposal;
  readonly revision: number;
  readonly requestDigest: string;
  readonly status: OpenStatus | "closed";
  readonly admittedAtMs: number;
  /** Immutable absolute deadline recorded at admission (P09). */
  readonly deadlineMs: number;
  /** Current phase deadline, always clamped to `deadlineMs`. */
  readonly phaseDeadlineMs: number;
  readonly yielded: boolean;
  readonly escalation: EscalationReason | null;
  readonly terminal: Terminal | null;
  readonly commit: CommitRecord | null;
}

export interface NegotiationPolicy {
  readonly negotiationTtlMs: number;
  readonly holderResponseTtlMs: number;
  readonly supervisorResponseTtlMs: number;
  readonly counterTtlMs: number;
  /** Principals holding the supervisor (PM) role. */
  readonly supervisors: readonly string[];
  /** Which kinds each agent may request; null = any authenticated agent, any kind. */
  readonly requestCapabilities: Readonly<Record<string, readonly NegotiationKind[]>> | null;
  readonly lease: LeasePolicy;
}

/** Astra §2.2.5 initial defaults — configuration, not protocol invariants. */
export const DEFAULT_NEGOTIATION_POLICY: NegotiationPolicy = {
  negotiationTtlMs: 10 * 60_000,
  holderResponseTtlMs: 2 * 60_000,
  supervisorResponseTtlMs: 5 * 60_000,
  counterTtlMs: 2 * 60_000,
  supervisors: [],
  requestCapabilities: null,
  lease: DEFAULT_LEASE_POLICY,
};

export interface World {
  readonly authority: AuthorityState;
  readonly negotiations: Readonly<Record<string, Negotiation>>;
}

export type NegotiationError =
  | "CLOCK_REGRESSION"
  | "NO_LIVE_CLAIM"
  | "STALE_GENERATION"
  | "MANIFEST_MISMATCH"
  | "SELF_REQUEST"
  | "NOT_PERMITTED"
  | "SCOPE_INVALID"
  | "SCOPE_AMPLIFICATION"
  | "SPLIT_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "UNKNOWN_NEGOTIATION"
  | "NEGOTIATION_CLOSED"
  | "WRONG_PHASE"
  | "NOT_HOLDER"
  | "NOT_REQUESTER"
  | "NOT_SUPERVISOR"
  | "NO_NEW_EVIDENCE"
  | "NOT_APPROVED"
  | "HANDOFF_REQUIRED"
  | LeaseError;

export type NegStep = { readonly world: World; readonly result: Result<Negotiation, NegotiationError> };

export type Command =
  | { readonly type: "open"; readonly id: string; readonly kind: NegotiationKind; readonly resource: string; readonly requester: string; readonly generation: number; readonly manifestHash: string; readonly proposal: Proposal }
  | { readonly type: "respond"; readonly id: string; readonly by: string; readonly response: "accept" | "reject" | "yield"; readonly code?: string }
  | { readonly type: "counter"; readonly id: string; readonly by: string; readonly proposal: Proposal }
  | { readonly type: "accept_counter"; readonly id: string; readonly by: string }
  | { readonly type: "escalate"; readonly id: string; readonly by: string; readonly reason: EscalationReason; readonly evidence: readonly string[] }
  | { readonly type: "supervise"; readonly id: string; readonly by: string; readonly decision: "approve" | "approve_modified" | "reject" | "order_yield" | "defer"; readonly proposal?: Proposal; readonly code?: string }
  | { readonly type: "withdraw"; readonly id: string; readonly by: string }
  | { readonly type: "commit"; readonly id: string; readonly acceptedHash?: string; readonly ttlMs: number };

const stay = (world: World, code: NegotiationError, detail?: string): NegStep => ({ world, result: fail(code, detail) });

function put(world: World, n: Negotiation): World {
  return { ...world, negotiations: { ...world.negotiations, [n.id]: n } };
}

function finish(n: Negotiation, disposition: Disposition, atMs: number, by: string, code: string): Negotiation {
  return { ...n, status: "closed", terminal: { disposition, atMs, by, code } };
}

function clamp(n: Negotiation, atMs: number): number {
  return Math.min(atMs, n.deadlineMs);
}

/** Is the claim this negotiation was admitted against still the current one? */
function stillCurrent(world: World, n: Negotiation): boolean {
  return currentGeneration(world.authority, n.resource) === n.generation && world.authority.grants[n.resource]?.generation === n.generation;
}

function validateProposal(world: World, kind: NegotiationKind, resource: string, p: Proposal): Result<null, NegotiationError> {
  const g = world.authority.grants[resource];
  if (g === undefined) return fail("NO_LIVE_CLAIM");
  if (kind === "join" || kind === "share") {
    const scopes = normalizeScopes(p.scopes);
    if (!scopes.ok) return fail("SCOPE_INVALID", scopes.code);
    if (scopes.value.length === 0 || !setCovers(g.writeScope, scopes.value)) return fail("SCOPE_AMPLIFICATION");
  }
  if (kind === "split") {
    const ids = new Set<string>();
    const all: NormalScope[] = [];
    for (const c of p.children) {
      if (ids.has(c.resource) || c.resource === resource || world.authority.epochs[c.resource] !== undefined) return fail("SPLIT_INVALID", "duplicate or existing child id");
      ids.add(c.resource);
      const sc = normalizeScopes(c.writeScope);
      if (!sc.ok || sc.value.length === 0) return fail("SCOPE_INVALID");
      if (setsOverlap(sc.value, all)) return fail("SPLIT_INVALID", "overlapping child scopes");
      all.push(...sc.value);
    }
    if (p.children.length < 2) return fail("SPLIT_INVALID", "a split needs at least two children");
    if (!setCovers(g.writeScope, all)) return fail("SCOPE_AMPLIFICATION");
    for (const c of p.children) if (c.predecessors.some((x) => !ids.has(x))) return fail("SPLIT_INVALID", "predecessor outside the split");
    if (hasCycle(p.children)) return fail("SPLIT_INVALID", "cycle");
  }
  return ok(null);
}

function hasCycle(children: readonly SplitChild[]): boolean {
  const preds = new Map(children.map((c) => [c.resource, c.predecessors] as const));
  const state = new Map<string, 1 | 2>();
  const visit = (id: string): boolean => {
    const st = state.get(id);
    if (st === 1) return true;
    if (st === 2) return false;
    state.set(id, 1);
    for (const p of preds.get(id) ?? []) if (visit(p)) return true;
    state.set(id, 2);
    return false;
  };
  return children.some((c) => visit(c.resource));
}

/** Process every due timer and every generation change up to `nowMs`.
 * Each timer fires at its own due time, in order, so the outcome never
 * depends on how often `tick` runs (one late tick and many small ticks give
 * the same dispositions and timestamps). `step` ticks before every command,
 * and callers must tick before any authority change made outside `step`;
 * then a generation change is always detected before later timers fire,
 * and a response is valid only strictly before its phase deadline. */
export function tick(world: World, nowMs: number, policy: NegotiationPolicy = DEFAULT_NEGOTIATION_POLICY): World {
  // A regressing or non-finite time fires nothing (authoritative clock).
  const clocked = advanceClock(world.authority, nowMs);
  if (clocked === null) return world;
  let w: World = clocked === world.authority ? world : { ...world, authority: clocked };
  for (const n of Object.values(world.negotiations)) {
    if (n.status === "closed") continue;
    let m: Negotiation = n;
    if (!stillCurrent(w, m)) m = finish(m, "superseded", nowMs, "system", "GENERATION_CHANGED");
    while (m.status !== "closed") {
      const due = Math.min(m.phaseDeadlineMs, m.deadlineMs);
      if (due > nowMs) break;
      if (m.deadlineMs <= m.phaseDeadlineMs) m = finish(m, "expired", m.deadlineMs, "system", "DEADLINE");
      else if (m.status === "awaiting_holder") m = { ...m, status: "escalated", escalation: "holder_silent", phaseDeadlineMs: clamp(m, due + policy.supervisorResponseTtlMs) };
      else if (m.status === "awaiting_requester") m = { ...m, status: "escalated", escalation: "counter_timeout", phaseDeadlineMs: clamp(m, due + policy.supervisorResponseTtlMs) };
      else if (m.status === "holder_rejected") m = finish(m, "declined", due, m.holder, "HOLDER_REJECTED");
      else m = finish(m, "supervisor_hold", due, "system", "SUPERVISOR_SILENT");
    }
    if (m !== n) w = put(w, m);
  }
  return w;
}

export function step(world0: World, cmd: Command, nowMs: number, policy: NegotiationPolicy = DEFAULT_NEGOTIATION_POLICY): NegStep {
  // Every command is admitted against the authoritative clock: a message
  // stamped before the latest accepted time (e.g. a response "before" its
  // own request was admitted) is refused, never back-dated.
  if (advanceClock(world0.authority, nowMs) === null) return stay(world0, "CLOCK_REGRESSION");
  const world = tick(world0, nowMs, policy);
  if (cmd.type === "open") return open(world, cmd, nowMs, policy);
  const n = world.negotiations[cmd.id];
  if (n === undefined) return stay(world, "UNKNOWN_NEGOTIATION");
  if (cmd.type === "commit") return commit(world, n, cmd, nowMs, policy);
  if (n.status === "closed") return stay(world, "NEGOTIATION_CLOSED", n.terminal?.disposition);
  switch (cmd.type) {
    case "respond": {
      if (cmd.by !== n.holder) return stay(world, "NOT_HOLDER");
      if (n.status !== "awaiting_holder") return stay(world, "WRONG_PHASE");
      if (cmd.response === "accept") return done(world, finish(n, "approved", nowMs, cmd.by, "HOLDER_ACCEPTED"));
      if (cmd.response === "yield") return done(world, finish({ ...n, kind: "takeover", yielded: true }, "approved", nowMs, cmd.by, "HOLDER_YIELDED"));
      if (n.kind === "share") return done(world, finish(n, "declined", nowMs, cmd.by, cmd.code ?? "HOLDER_REJECTED"));
      return done(world, { ...n, status: "holder_rejected", phaseDeadlineMs: clamp(n, nowMs + policy.counterTtlMs) });
    }
    case "counter": {
      if (cmd.by !== n.holder) return stay(world, "NOT_HOLDER");
      if (n.status !== "awaiting_holder") return stay(world, "WRONG_PHASE");
      const v = validateProposal(world, n.kind, n.resource, cmd.proposal);
      if (!v.ok) return { world, result: v };
      return done(world, { ...n, proposal: cmd.proposal, revision: n.revision + 1, status: "awaiting_requester", phaseDeadlineMs: clamp(n, nowMs + policy.counterTtlMs) });
    }
    case "accept_counter": {
      if (cmd.by !== n.requester) return stay(world, "NOT_REQUESTER");
      if (n.status !== "awaiting_requester") return stay(world, "WRONG_PHASE");
      return done(world, finish(n, "approved", nowMs, cmd.by, "COUNTER_ACCEPTED"));
    }
    case "escalate": {
      if (cmd.by !== n.requester && cmd.by !== n.holder) return stay(world, "NOT_PERMITTED");
      if (n.status === "escalated") return stay(world, "WRONG_PHASE");
      if (n.status === "holder_rejected" && !cmd.evidence.some((e) => !n.proposal.evidence.includes(e))) return stay(world, "NO_NEW_EVIDENCE");
      return done(world, { ...n, status: "escalated", escalation: cmd.reason, proposal: { ...n.proposal, evidence: [...new Set([...n.proposal.evidence, ...cmd.evidence])] }, phaseDeadlineMs: clamp(n, nowMs + policy.supervisorResponseTtlMs) });
    }
    case "supervise": {
      if (!policy.supervisors.includes(cmd.by)) return stay(world, "NOT_SUPERVISOR");
      if (n.status !== "escalated") return stay(world, "WRONG_PHASE");
      if (cmd.decision === "reject") return done(world, finish(n, "declined", nowMs, cmd.by, cmd.code ?? "SUPERVISOR_REJECTED"));
      if (cmd.decision === "defer") return done(world, finish(n, "supervisor_hold", nowMs, cmd.by, cmd.code ?? "DEFERRED_TO_OWNER"));
      if (cmd.decision === "order_yield") return done(world, finish({ ...n, kind: "takeover", yielded: false }, "approved", nowMs, cmd.by, "SUPERVISOR_ORDERED_YIELD"));
      let m = n;
      if (cmd.decision === "approve_modified") {
        if (cmd.proposal === undefined) return stay(world, "SCOPE_INVALID", "approve_modified needs a proposal");
        // Supervisor authority cannot exceed the admitted scope (P06/P10).
        const v = validateProposal(world, n.kind, n.resource, cmd.proposal);
        if (!v.ok) return { world, result: v };
        m = { ...n, proposal: cmd.proposal, revision: n.revision + 1 };
      }
      return done(world, finish(m, "approved", nowMs, cmd.by, "SUPERVISOR_APPROVED"));
    }
    case "withdraw": {
      if (cmd.by !== n.requester) return stay(world, "NOT_REQUESTER");
      return done(world, finish(n, "withdrawn", nowMs, cmd.by, "WITHDRAWN"));
    }
  }
}

function done(world: World, n: Negotiation): NegStep {
  return { world: put(world, n), result: ok(n) };
}

function open(world: World, cmd: Extract<Command, { type: "open" }>, nowMs: number, policy: NegotiationPolicy): NegStep {
  const requestDigest = digest({ kind: cmd.kind, resource: cmd.resource, requester: cmd.requester, generation: cmd.generation, manifestHash: cmd.manifestHash, proposal: cmd.proposal });
  const prior = world.negotiations[cmd.id];
  if (prior !== undefined) {
    // Duplicate submission: historical record, or a typed conflict (never a second negotiation).
    return prior.requestDigest === requestDigest ? { world, result: ok(prior) } : stay(world, "IDEMPOTENCY_CONFLICT");
  }
  const g = world.authority.grants[cmd.resource];
  if (!isLive(g, nowMs)) return stay(world, "NO_LIVE_CLAIM");
  if (g.generation !== cmd.generation) return stay(world, "STALE_GENERATION");
  if (g.manifestHash !== cmd.manifestHash) return stay(world, "MANIFEST_MISMATCH");
  if (g.holder === cmd.requester) return stay(world, "SELF_REQUEST");
  const caps = policy.requestCapabilities;
  if (caps !== null && !(caps[cmd.requester] ?? []).includes(cmd.kind)) return stay(world, "NOT_PERMITTED");
  const v = validateProposal(world, cmd.kind, cmd.resource, cmd.proposal);
  if (!v.ok) return { world, result: v };
  const deadlineMs = nowMs + policy.negotiationTtlMs;
  const n: Negotiation = {
    id: cmd.id, kind: cmd.kind, resource: cmd.resource, requester: cmd.requester, holder: g.holder,
    generation: cmd.generation, manifestHash: cmd.manifestHash, proposal: cmd.proposal, revision: 1, requestDigest,
    status: "awaiting_holder", admittedAtMs: nowMs, deadlineMs,
    phaseDeadlineMs: Math.min(deadlineMs, nowMs + policy.holderResponseTtlMs),
    yielded: false, escalation: null, terminal: null, commit: null,
  };
  return done(world, n);
}

/** The commit transaction (§2.2.4 step 4): revalidate every precondition
 * against current authority; apply all or nothing; at most once. */
function commit(world: World, n: Negotiation, cmd: Extract<Command, { type: "commit" }>, nowMs: number, policy: NegotiationPolicy): NegStep {
  if (n.commit !== null) return { world, result: ok(n) }; // replay returns the historical receipt
  if (n.terminal?.disposition !== "approved") return stay(world, "NOT_APPROVED", n.terminal?.disposition ?? n.status);
  const abort = (code: string): NegStep => done(world, { ...n, commit: { status: "aborted", atMs: nowMs, code, newGeneration: null } });
  const g = world.authority.grants[n.resource];
  if (!isLive(g, nowMs)) return abort("LEASE_LOST");
  if (g.generation !== n.generation || currentGeneration(world.authority, n.resource) !== n.generation) return abort("STALE_GENERATION");
  if (g.manifestHash !== n.manifestHash) return abort("MANIFEST_MISMATCH");
  const v = validateProposal(world, n.kind, n.resource, n.proposal);
  if (!v.ok) return abort(v.code);
  let auth: Result<unknown, LeaseError>;
  let state = world.authority;
  let newGeneration: number | null = null;
  if (n.kind === "takeover") {
    if (cmd.acceptedHash === undefined) return stay(world, "HANDOFF_REQUIRED");
    const cooldown: CooldownKind = n.yielded ? "voluntary_yield" : "involuntary_takeover";
    const r = handoff(state, { resource: n.resource, from: g.holder, to: n.requester, generation: n.generation, offeredHash: g.contentHash, acceptedHash: cmd.acceptedHash, ttlMs: cmd.ttlMs, cooldown }, nowMs, policy.lease);
    state = r.state;
    auth = r.result;
    if (r.result.ok) newGeneration = r.result.value.generation;
  } else if (n.kind === "split") {
    const children = n.proposal.children.flatMap((c) => {
      const s = normalizeScopes(c.writeScope);
      return s.ok ? s.value : [];
    });
    const r = carveOut(state, n.resource, n.generation, children, nowMs);
    state = r.state;
    auth = r.result;
  } else {
    const scopes = normalizeScopes(n.proposal.scopes);
    if (!scopes.ok) return abort(scopes.code);
    const r = addDelegation(state, n.resource, n.generation, {
      collaborator: n.requester, mode: n.kind, negotiationId: n.id,
      writeScopes: n.kind === "join" ? scopes.value : [], readScopes: scopes.value,
    }, nowMs);
    state = r.state;
    auth = r.result;
  }
  if (!auth.ok) return abort(auth.code);
  const committed: Negotiation = { ...n, commit: { status: "committed", atMs: nowMs, code: "COMMITTED", newGeneration } };
  return { world: put({ ...world, authority: state }, committed), result: ok(committed) };
}
