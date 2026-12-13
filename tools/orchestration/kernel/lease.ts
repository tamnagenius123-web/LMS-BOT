// Authority plane: generation-fenced leases (Astra §2.2.1, §2.2.7; legacy
// L09 kept; P01 fencing, P02 CAS/epoch advance, P07 single writer under
// collaboration, P08 handoff content binding, P10 cooldown).
//
// A claim is an exclusive *write capability* over one resource and
// generation — not an exclusive right to every aspect of the work. The
// state is a plain JSON value and every operation is a pure function
// `(state, command, nowMs) -> { state, result }`; one call is one
// linearization point. An installation backs this with one logical
// serializable authority service (blank B05 default) — two independently
// writable copies of this state would invalidate every guarantee here.

import type { Result } from "./canonical.js";
import { compareIds, fail, ok } from "./canonical.js";
import type { NormalScope } from "./scope.js";
import { covers, normalizeScopes, overlaps, setCovers, setsOverlap } from "./scope.js";

export type CooldownKind = "release" | "voluntary_yield" | "involuntary_takeover";

export interface Delegation {
  readonly collaborator: string;
  readonly mode: "join" | "share";
  /** join: explicitly delegated, disjoint write scopes; share: always empty. */
  readonly writeScopes: readonly NormalScope[];
  readonly readScopes: readonly NormalScope[];
  readonly negotiationId: string;
}

export interface Grant {
  readonly resource: string;
  readonly holder: string;
  readonly generation: number;
  readonly expiresAtMs: number;
  /** Immutable task manifest digest bound at acquisition (L13, P04-manifest). */
  readonly manifestHash: string;
  /** Source content (e.g. commit SHA) the holder's work is based on. */
  readonly contentHash: string;
  /** Write scope from the manifest; never widened after acquisition. */
  readonly writeScope: readonly NormalScope[];
  /** Scopes carved out for split children: the parent keeps the resource
   * but can no longer write these (§2.2.7: a split never transfers the parent). */
  readonly carved: readonly NormalScope[];
  readonly delegations: readonly Delegation[];
}

/** Write authority as include-minus-exclude scope sets. */
export interface WriteAuthority {
  readonly include: readonly NormalScope[];
  readonly exclude: readonly NormalScope[];
}

export interface Cooldown {
  readonly resource: string;
  readonly agent: string;
  readonly untilMs: number;
  readonly kind: CooldownKind;
}

export interface Verdict {
  readonly resource: string;
  readonly generation: number;
  readonly contentHash: string;
  readonly manifestHash: string;
  readonly result: "pass" | "fail";
  readonly evidenceRef: string;
}

export interface AuthorityState {
  readonly grants: Readonly<Record<string, Grant>>;
  /** Highest generation ever issued per resource; never decreases, survives release. */
  readonly epochs: Readonly<Record<string, number>>;
  readonly cooldowns: readonly Cooldown[];
  readonly verdicts: readonly Verdict[];
  /** Authoritative clock: the latest time any operation was accepted at.
   * Time never runs backwards here — a replayed message with an earlier
   * timestamp would otherwise revive an expired grant next to a newer one
   * (formal finding `clock_regression_breaks_single_writer`). */
  readonly clockMs: number;
}

export interface LeasePolicy {
  /** Pair re-acquisition ban per transition kind, ms (legacy H4: 2h; L11 amendment). */
  readonly cooldownMs: Readonly<Record<CooldownKind, number>>;
  /** Highest representable generation; exhaustion rejects (no wraparound). */
  readonly maxGeneration: number;
}

export const DEFAULT_LEASE_POLICY: LeasePolicy = {
  cooldownMs: { release: 2 * 3_600_000, voluntary_yield: 2 * 3_600_000, involuntary_takeover: 2 * 3_600_000 },
  maxGeneration: Number.MAX_SAFE_INTEGER,
};

export const EMPTY_AUTHORITY: AuthorityState = { grants: {}, epochs: {}, cooldowns: [], verdicts: [], clockMs: 0 };

export type LeaseError =
  | "CLOCK_REGRESSION"
  | "CONFLICT"
  | "STALE_GENERATION"
  | "LEASE_LOST"
  | "NOT_HOLDER"
  | "NOT_EXPIRED"
  | "COOLDOWN"
  | "SCOPE_DENIED"
  | "SCOPE_INVALID"
  | "SCOPE_OVERLAP"
  | "HANDOFF_HASH_MISMATCH"
  | "MANIFEST_MISMATCH"
  | "GENERATION_EXHAUSTED"
  | "NO_GRANT";

export type Step<T> = { readonly state: AuthorityState; readonly result: Result<T, LeaseError> };

export function isLive(g: Grant | undefined, nowMs: number): g is Grant {
  return g !== undefined && nowMs < g.expiresAtMs;
}

export function currentGeneration(s: AuthorityState, resource: string): number {
  return s.epochs[resource] ?? 0;
}

function withGrant(s: AuthorityState, g: Grant | null, resource: string): AuthorityState {
  const grants = { ...s.grants };
  if (g === null) delete grants[resource];
  else grants[resource] = g;
  return { ...s, grants };
}

function bump(s: AuthorityState, resource: string, policy: LeasePolicy): number | null {
  const next = currentGeneration(s, resource) + 1;
  return next > policy.maxGeneration ? null : next;
}

function cooldownActive(s: AuthorityState, resource: string, agent: string, nowMs: number): Cooldown | undefined {
  return s.cooldowns.find((c) => c.resource === resource && c.agent === agent && nowMs < c.untilMs);
}

function addCooldown(s: AuthorityState, c: Cooldown): AuthorityState {
  return { ...s, cooldowns: [...s.cooldowns, c] };
}

const unchanged = <T>(s: AuthorityState, code: LeaseError, detail?: string): Step<T> => ({ state: s, result: fail(code, detail) });

/** Admit `nowMs` against the authoritative clock: non-finite or earlier
 * times are refused; an accepted time becomes the new clock reading. */
export function advanceClock(s: AuthorityState, nowMs: number): AuthorityState | null {
  if (!Number.isFinite(nowMs) || nowMs < s.clockMs) return null;
  return nowMs === s.clockMs ? s : { ...s, clockMs: nowMs };
}

export interface AcquireCmd {
  readonly resource: string;
  readonly agent: string;
  readonly ttlMs: number;
  readonly manifestHash: string;
  readonly contentHash: string;
  readonly writeScope: readonly string[];
  /** CAS: the generation the caller observed. Required to recover an expired grant. */
  readonly expectedGeneration?: number;
  /** Owner-direct override of a cooldown (blank B09): a recorded decision reference. */
  readonly ownerOverrideRef?: string;
}

/** Atomic acquisition (P01) or lazy CAS recovery of an expired grant (P03/legacy L09). */
export function acquire(s0: AuthorityState, cmd: AcquireCmd, nowMs: number, policy: LeasePolicy = DEFAULT_LEASE_POLICY): Step<Grant> {
  const s = advanceClock(s0, nowMs);
  if (s === null) return unchanged(s0, "CLOCK_REGRESSION");
  const existing = s.grants[cmd.resource];
  if (isLive(existing, nowMs)) return unchanged(s0, "CONFLICT", existing.holder);
  const gen = currentGeneration(s, cmd.resource);
  if (existing !== undefined && cmd.expectedGeneration !== gen) return unchanged(s0, "STALE_GENERATION");
  if (cmd.expectedGeneration !== undefined && cmd.expectedGeneration !== gen) return unchanged(s0, "STALE_GENERATION");
  if (cooldownActive(s, cmd.resource, cmd.agent, nowMs) && cmd.ownerOverrideRef === undefined) return unchanged(s0, "COOLDOWN");
  const scope = normalizeScopes(cmd.writeScope);
  if (!scope.ok) return unchanged(s0, "SCOPE_INVALID", scope.code);
  // Units whose resources overlap never run concurrently (single writer
  // across resources, not only within one resource's generations).
  for (const other of Object.values(s.grants)) {
    if (other.resource !== cmd.resource && isLive(other, nowMs) && authorityOverlaps(resourceAuthority(other), { include: scope.value, exclude: [] })) {
      return unchanged(s0, "SCOPE_OVERLAP", other.resource);
    }
  }
  const next = bump(s, cmd.resource, policy);
  if (next === null) return unchanged(s0, "GENERATION_EXHAUSTED");
  const grant: Grant = {
    resource: cmd.resource, holder: cmd.agent, generation: next, expiresAtMs: nowMs + cmd.ttlMs,
    manifestHash: cmd.manifestHash, contentHash: cmd.contentHash, writeScope: scope.value, carved: [], delegations: [],
  };
  const s2 = withGrant({ ...s, epochs: { ...s.epochs, [cmd.resource]: next } }, grant, cmd.resource);
  return { state: s2, result: ok(grant) };
}

function holderGrant(s: AuthorityState, resource: string, agent: string, generation: number, nowMs: number): Result<Grant, LeaseError> {
  const g = s.grants[resource];
  if (g === undefined) return fail("NO_GRANT");
  if (g.generation !== generation) return fail("STALE_GENERATION");
  if (!isLive(g, nowMs)) return fail("LEASE_LOST");
  if (g.holder !== agent) return fail("NOT_HOLDER");
  return ok(g);
}

export function heartbeat(s0: AuthorityState, resource: string, agent: string, generation: number, ttlMs: number, nowMs: number): Step<Grant> {
  const s = advanceClock(s0, nowMs);
  if (s === null) return unchanged(s0, "CLOCK_REGRESSION");
  const r = holderGrant(s, resource, agent, generation, nowMs);
  if (!r.ok) return { state: s0, result: r };
  const g = { ...r.value, expiresAtMs: Math.max(r.value.expiresAtMs, nowMs + ttlMs) };
  return { state: withGrant(s, g, resource), result: ok(g) };
}

/** What a principal may write right now under the grant: the holder writes
 * its manifest scope minus carved-out and delegated join scopes; a join
 * collaborator writes only its delegated scopes; share confers no write. */
export function writeAuthority(g: Grant, agent: string): WriteAuthority {
  if (agent === g.holder) return { include: g.writeScope, exclude: [...g.carved, ...g.delegations.flatMap((d) => d.writeScopes)] };
  return { include: g.delegations.filter((d) => d.collaborator === agent && d.mode === "join").flatMap((d) => d.writeScopes), exclude: [] };
}

/** The whole resource's write surface (holder plus collaborators). */
export function resourceAuthority(g: Grant): WriteAuthority {
  return { include: g.writeScope, exclude: g.carved };
}

/** Does scope `w` lie inside the authority (covered, and touching no exclusion)? */
export function permits(a: WriteAuthority, w: NormalScope): boolean {
  return a.include.some((i) => covers(i, w)) && !a.exclude.some((x) => overlaps(x, w));
}

/** Do two authorities share a writable resource? Two scopes intersect in the
 * narrower one; a directory has unboundedly many descendants, so finitely
 * many exclusions remove it only when one exclusion covers it entirely. */
export function authorityOverlaps(a: WriteAuthority, b: WriteAuthority): boolean {
  for (const x of a.include) {
    for (const y of b.include) {
      if (!overlaps(x, y)) continue;
      const narrow = covers(x, y) ? y : x;
      if (![...a.exclude, ...b.exclude].some((e) => covers(e, narrow))) return true;
    }
  }
  return false;
}

export interface WriteReceipt {
  readonly resource: string;
  readonly agent: string;
  readonly generation: number;
  readonly paths: readonly string[];
}

/** Fenced protected write (P01): only a current, unexpired grant of the exact
 * generation, and only inside the principal's write authority. */
export function commitWrite(s: AuthorityState, resource: string, agent: string, generation: number, paths: readonly string[], nowMs: number): Result<WriteReceipt, LeaseError> {
  if (advanceClock(s, nowMs) === null) return fail("CLOCK_REGRESSION");
  const g = s.grants[resource];
  if (g === undefined) return fail("NO_GRANT");
  if (g.generation !== generation) return fail("STALE_GENERATION");
  if (!isLive(g, nowMs)) return fail("LEASE_LOST");
  if (agent !== g.holder && !g.delegations.some((d) => d.collaborator === agent)) return fail("NOT_HOLDER");
  const wanted = normalizeScopes(paths);
  if (!wanted.ok) return fail("SCOPE_INVALID", wanted.code);
  const auth = writeAuthority(g, agent);
  if (!wanted.value.every((w) => permits(auth, w))) return fail("SCOPE_DENIED");
  return ok({ resource, agent, generation, paths: wanted.value.map((w) => w.path) });
}

function close(s0: AuthorityState, resource: string, agent: string, generation: number, nowMs: number, cooldown: CooldownKind | null, policy: LeasePolicy): Step<null> {
  const s = advanceClock(s0, nowMs);
  if (s === null) return unchanged(s0, "CLOCK_REGRESSION");
  const r = holderGrant(s, resource, agent, generation, nowMs);
  if (!r.ok) return { state: s0, result: r };
  let s2 = withGrant(s, null, resource);
  if (cooldown !== null) s2 = addCooldown(s2, { resource, agent, untilMs: nowMs + policy.cooldownMs[cooldown], kind: cooldown });
  return { state: s2, result: ok(null) };
}

export const release = (s: AuthorityState, resource: string, agent: string, generation: number, nowMs: number, policy: LeasePolicy = DEFAULT_LEASE_POLICY): Step<null> =>
  close(s, resource, agent, generation, nowMs, "release", policy);

/** Completed work opens no anti-thrashing ban (L11 amendment). */
export const complete = (s: AuthorityState, resource: string, agent: string, generation: number, nowMs: number, policy: LeasePolicy = DEFAULT_LEASE_POLICY): Step<null> =>
  close(s, resource, agent, generation, nowMs, null, policy);

export interface HandoffCmd {
  readonly resource: string;
  readonly from: string;
  readonly to: string;
  readonly generation: number;
  /** Content the sender based its work on, and the receiver's confirmation of it (P08). */
  readonly offeredHash: string;
  readonly acceptedHash: string;
  readonly ttlMs: number;
  readonly cooldown: CooldownKind;
}

/** Cooperative transfer: same-content confirmation, generation + 1, delegations
 * dropped, previous-generation verdicts no longer reusable, old holder fenced. */
export function handoff(s0: AuthorityState, cmd: HandoffCmd, nowMs: number, policy: LeasePolicy = DEFAULT_LEASE_POLICY): Step<Grant> {
  const s = advanceClock(s0, nowMs);
  if (s === null) return unchanged(s0, "CLOCK_REGRESSION");
  const r = holderGrant(s, cmd.resource, cmd.from, cmd.generation, nowMs);
  if (!r.ok) return { state: s0, result: r };
  if (cmd.offeredHash !== cmd.acceptedHash || cmd.offeredHash !== r.value.contentHash) return unchanged(s0, "HANDOFF_HASH_MISMATCH");
  const next = bump(s, cmd.resource, policy);
  if (next === null) return unchanged(s0, "GENERATION_EXHAUSTED");
  const g: Grant = { ...r.value, holder: cmd.to, generation: next, expiresAtMs: nowMs + cmd.ttlMs, delegations: [] };
  let s2 = withGrant({ ...s, epochs: { ...s.epochs, [cmd.resource]: next } }, g, cmd.resource);
  s2 = addCooldown(s2, { resource: cmd.resource, agent: cmd.from, untilMs: nowMs + policy.cooldownMs[cmd.cooldown], kind: cmd.cooldown });
  return { state: s2, result: ok(g) };
}

/** Crash recovery (blank B10 default): only after expiry, CAS on the observed
 * generation, from a durable checkpoint — never pretending the unavailable
 * old holder acknowledged a hash. */
export function recover(s: AuthorityState, cmd: AcquireCmd & { readonly checkpointHash: string }, nowMs: number, policy: LeasePolicy = DEFAULT_LEASE_POLICY): Step<Grant> {
  if (advanceClock(s, nowMs) === null) return unchanged(s, "CLOCK_REGRESSION");
  const g = s.grants[cmd.resource];
  if (g === undefined) return unchanged(s, "NO_GRANT");
  if (nowMs < g.expiresAtMs) return unchanged(s, "NOT_EXPIRED");
  if (cmd.expectedGeneration !== g.generation) return unchanged(s, "STALE_GENERATION");
  if (cmd.manifestHash !== g.manifestHash) return unchanged(s, "MANIFEST_MISMATCH");
  return acquire(s, { ...cmd, contentHash: cmd.checkpointHash }, nowMs, policy);
}

export function addDelegation(s0: AuthorityState, resource: string, generation: number, d: Delegation, nowMs: number): Step<Grant> {
  const s = advanceClock(s0, nowMs);
  if (s === null) return unchanged(s0, "CLOCK_REGRESSION");
  const g = s.grants[resource];
  if (g === undefined) return unchanged(s0, "NO_GRANT");
  if (g.generation !== generation) return unchanged(s0, "STALE_GENERATION");
  if (!isLive(g, nowMs)) return unchanged(s0, "LEASE_LOST");
  if (d.collaborator === g.holder) return unchanged(s0, "CONFLICT");
  if (d.mode === "share" && d.writeScopes.length > 0) return unchanged(s0, "SCOPE_DENIED");
  if (!setCovers(g.writeScope, d.writeScopes) || !setCovers(g.writeScope, d.readScopes)) return unchanged(s0, "SCOPE_DENIED");
  if (setsOverlap(d.writeScopes, [...g.carved, ...g.delegations.flatMap((x) => x.writeScopes)])) return unchanged(s0, "SCOPE_OVERLAP");
  const g2 = { ...g, delegations: [...g.delegations, d].sort((a, b) => compareIds(a.negotiationId, b.negotiationId)) };
  return { state: withGrant(s, g2, resource), result: ok(g2) };
}

/** Split carve-out: the parent keeps ownership but loses the child scopes;
 * children start with no grant (pending) and must be acquired normally. */
export function carveOut(s0: AuthorityState, resource: string, generation: number, childScopes: readonly NormalScope[], nowMs: number): Step<Grant> {
  const s = advanceClock(s0, nowMs);
  if (s === null) return unchanged(s0, "CLOCK_REGRESSION");
  const g = s.grants[resource];
  if (g === undefined) return unchanged(s0, "NO_GRANT");
  if (g.generation !== generation) return unchanged(s0, "STALE_GENERATION");
  if (!isLive(g, nowMs)) return unchanged(s0, "LEASE_LOST");
  if (!childScopes.every((c) => permits(resourceAuthority(g), c))) return unchanged(s0, "SCOPE_DENIED");
  if (setsOverlap(childScopes, g.delegations.flatMap((d) => d.writeScopes))) return unchanged(s0, "SCOPE_OVERLAP");
  const g2 = { ...g, carved: [...g.carved, ...childScopes] };
  return { state: withGrant(s, g2, resource), result: ok(g2) };
}

export function recordVerdict(s: AuthorityState, v: Verdict): AuthorityState {
  return { ...s, verdicts: [...s.verdicts, v] };
}

/** P08: a verdict is reusable only while its full binding (generation,
 * content, manifest) matches the current grant. A PASS string alone never is. */
export function reusableVerdicts(s: AuthorityState, resource: string): readonly Verdict[] {
  const g = s.grants[resource];
  if (g === undefined) return [];
  return s.verdicts.filter((v) => v.resource === resource && v.generation === g.generation && v.contentHash === g.contentHash && v.manifestHash === g.manifestHash);
}

/** Safety invariant (P01/P07/P10 SingleCurrentWriter): at every instant the
 * write authorities of all principals under live grants are pairwise
 * disjoint — across resources and across generations. */
export function singleCurrentWriter(s: AuthorityState, nowMs: number): boolean {
  const writers: WriteAuthority[] = [];
  for (const g of Object.values(s.grants)) {
    if (!isLive(g, nowMs)) continue;
    writers.push(writeAuthority(g, g.holder));
    for (const d of g.delegations) if (d.mode === "join") writers.push({ include: d.writeScopes, exclude: [] });
  }
  for (let i = 0; i < writers.length; i++) {
    for (let j = i + 1; j < writers.length; j++) {
      const a = writers[i];
      const b = writers[j];
      if (a && b && authorityOverlaps(a, b)) return false;
    }
  }
  return true;
}
