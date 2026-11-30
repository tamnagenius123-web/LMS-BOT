// Budget reservation ledger — Astra P14 (reservation conservation; no refund
// on timeout; refund counterexample) with blank B12 (every owner-authorized
// cap checked separately, a defensible maximum reserved, a missing cap blocks
// admission). Legacy: LMS-BOT formal/README.md FM03 (unresolved prior-day
// holds carry over; identical duplicate settlement is idempotent; a
// different amount for the same receipt is refused).
//
// Money is exact integer `bigint` minor units (e.g. nano-USD): no floats and
// no magnitude bound. Each scope (project/user/period/provider/subsystem,
// never pooled) keeps three disjoint categories — settled, reserved,
// unknownExposure — and every reservation is in exactly one status.
// Admission is all-or-nothing: for EVERY applicable scope
// settled + reserved + unknownExposure (+ carried exposure, for the current
// period) + maxCharge <= cap, or nothing changes. Timeout, lease transfer,
// process death and unconfirmed cancellation move a hold to unknownExposure;
// only an authenticated no-effect certificate releases it. A charge above
// the reserved maximum is refused, recorded, and freezes the affected
// scopes. This is commitment accounting: the actual-billing claim
// (P14ActualChargeGoal) holds only while provider charges stay within the
// reserved maximum, which the overcharge event makes visible when violated.

import { compareIds, fail, ok } from "./canonical.js";
import type { Result } from "./canonical.js";

export type ScopeKind = "project" | "user" | "period" | "provider" | "subsystem";
const KINDS: readonly string[] = ["project", "user", "period", "provider", "subsystem"];

export type BudgetCode =
  | "UNAUTHORIZED_CAP" | "INVALID_REQUEST" | "NO_CAP" | "SCOPE_FROZEN" | "BUDGET_EXCEEDED"
  | "IDEMPOTENCY_CONFLICT" | "OP_ALREADY_RESERVED" | "UNKNOWN_RESERVATION" | "SETTLEMENT_CONFLICT"
  | "RESERVATION_CLOSED" | "INVALID_CERTIFICATE" | "CAP_BELOW_COMMITTED" | "PERIOD_NOT_FORWARD";

export interface ScopeAccount {
  readonly cap: bigint; readonly authorizedBy: string;
  readonly settled: bigint; readonly reserved: bigint; readonly unknownExposure: bigint;
  readonly frozen: boolean;
}
export type ReservationStatus = "reserved" | "unknown" | "settled" | "released";
export type ExposureCause = "timeout" | "lease_transfer" | "process_death" | "unconfirmed_cancel";
export interface Reservation {
  readonly id: string; readonly opId: string;
  /** Sorted scope keys, including the admission period's scope. */
  readonly scopes: readonly string[];
  readonly maxCharge: bigint; readonly period: string;
  readonly status: ReservationStatus; readonly cause: ExposureCause | null;
  readonly receipt: { readonly receiptId: string; readonly actual: bigint } | null;
}
export interface OverchargeEvent {
  readonly kind: "overcharge"; readonly reservationId: string; readonly receiptId: string;
  readonly actual: bigint; readonly maxCharge: bigint; readonly frozenScopes: readonly string[]; readonly atMs: number;
}
export interface BudgetState {
  /** Principals allowed to authorize caps (owner-reserved; a supervisor is not one). */
  readonly owners: readonly string[];
  /** Principals whose no-effect certificates are authenticated. */
  readonly certifiers: readonly string[];
  /** Current period ID; fixed-width and lexically ordered (e.g. ISO date). */
  readonly period: string;
  readonly scopes: Readonly<Record<string, ScopeAccount>>;
  readonly reservations: Readonly<Record<string, Reservation>>;
  readonly events: readonly OverchargeEvent[];
}

export const scopeKey = (kind: ScopeKind, id: string): string => `${kind}:${id}`;
function kindOf(key: string): string | null {
  const i = key.indexOf(":");
  const kind = key.slice(0, i);
  return i > 0 && i < key.length - 1 && KINDS.includes(kind) ? kind : null;
}

export function initBudget(c: { readonly owners: readonly string[]; readonly certifiers: readonly string[]; readonly period: string }): BudgetState {
  return { owners: c.owners, certifiers: c.certifiers, period: c.period, scopes: {}, reservations: {}, events: [] };
}

const committed = (a: ScopeAccount): bigint => a.settled + a.reserved + a.unknownExposure;
const unresolved = (r: Reservation): boolean => r.status === "reserved" || r.status === "unknown";

/** Unresolved exposure admitted in earlier periods (counts against the current period). */
function carried(s: BudgetState): bigint {
  let total = 0n;
  for (const r of Object.values(s.reservations)) if (unresolved(r) && r.period !== s.period) total += r.maxCharge;
  return total;
}

/** Remaining admissible amount in a scope (may be negative), or null when uncapped. */
export function headroom(s: BudgetState, key: string): bigint | null {
  const a = s.scopes[key];
  if (a === undefined) return null;
  return a.cap - committed(a) - (key === scopeKey("period", s.period) ? carried(s) : 0n);
}

/** Owner-authorized cap. Lowering a cap below already-admitted exposure is
 * refused: it would make the conservation invariant false retroactively. */
export function setCap(s: BudgetState, g: { readonly scope: string; readonly cap: bigint; readonly authorizedBy: string }): Result<BudgetState, BudgetCode> {
  if (!s.owners.includes(g.authorizedBy)) return fail("UNAUTHORIZED_CAP", g.authorizedBy);
  if (kindOf(g.scope) === null || g.cap < 0n) return fail("INVALID_REQUEST", `cap for ${g.scope}`);
  const prev = s.scopes[g.scope];
  if (prev !== undefined && g.cap < committed(prev)) return fail("CAP_BELOW_COMMITTED", `${g.scope}: ${committed(prev)} committed`);
  const next: ScopeAccount = prev === undefined
    ? { cap: g.cap, authorizedBy: g.authorizedBy, settled: 0n, reserved: 0n, unknownExposure: 0n, frozen: false }
    : { ...prev, cap: g.cap, authorizedBy: g.authorizedBy };
  return ok({ ...s, scopes: { ...s.scopes, [g.scope]: next } });
}

function update(s: BudgetState, r: Reservation, f: (a: ScopeAccount) => ScopeAccount): BudgetState {
  const scopes: Record<string, ScopeAccount> = { ...s.scopes };
  for (const k of r.scopes) {
    const a = scopes[k];
    if (a !== undefined) scopes[k] = f(a);
  }
  return { ...s, scopes, reservations: { ...s.reservations, [r.id]: r } };
}

/** Remove a reservation's hold from the category its current status occupies. */
const dropHold = (r: Reservation) => (a: ScopeAccount): ScopeAccount =>
  r.status === "reserved" ? { ...a, reserved: a.reserved - r.maxCharge } : { ...a, unknownExposure: a.unknownExposure - r.maxCharge };

export interface ReserveRequest {
  readonly reservationId: string; readonly opId: string;
  /** Non-period scope keys; the current period's scope is always added. */
  readonly scopes: readonly string[];
  readonly maxCharge: bigint;
}

export function reserve(s: BudgetState, req: ReserveRequest): Result<{ readonly state: BudgetState; readonly duplicate: boolean }, BudgetCode> {
  const own = [...req.scopes].sort(compareIds);
  const prior = s.reservations[req.reservationId];
  if (prior !== undefined) {
    const priorOwn = prior.scopes.filter((k) => kindOf(k) !== "period");
    const same = prior.opId === req.opId && prior.maxCharge === req.maxCharge && priorOwn.join("\n") === own.join("\n");
    return same ? ok({ state: s, duplicate: true }) : fail("IDEMPOTENCY_CONFLICT", req.reservationId);
  }
  if (Object.values(s.reservations).some((r) => r.opId === req.opId)) return fail("OP_ALREADY_RESERVED", req.opId);
  const bad = own.find((k, i) => { const kind = kindOf(k); return kind === null || kind === "period" || own[i + 1] === k; });
  if (req.maxCharge <= 0n || own.length === 0 || bad !== undefined) return fail("INVALID_REQUEST", bad ?? "maxCharge and scopes");
  const periodKey = scopeKey("period", s.period);
  const all = [...own, periodKey].sort(compareIds);
  const carry = carried(s);
  for (const key of all) { // every scope is checked before any is touched
    const a = s.scopes[key];
    if (a === undefined) return fail("NO_CAP", key);
    if (a.frozen) return fail("SCOPE_FROZEN", key);
    if (committed(a) + (key === periodKey ? carry : 0n) + req.maxCharge > a.cap) return fail("BUDGET_EXCEEDED", key);
  }
  const r: Reservation = {
    id: req.reservationId, opId: req.opId, scopes: all, maxCharge: req.maxCharge, period: s.period,
    status: "reserved", cause: null, receipt: null,
  };
  return ok({ state: update(s, r, (a) => ({ ...a, reserved: a.reserved + r.maxCharge })), duplicate: false });
}

function found(s: BudgetState, id: string): Result<Reservation, BudgetCode> {
  const r = s.reservations[id];
  return r === undefined ? fail("UNKNOWN_RESERVATION", id) : ok(r);
}

/** Timeout / lease transfer / process death / unconfirmed cancellation:
 * the hold becomes unknown exposure. Never a refund. */
export function markUnknown(s: BudgetState, reservationId: string, cause: ExposureCause): Result<BudgetState, BudgetCode> {
  const f = found(s, reservationId);
  if (!f.ok) return f;
  const r = f.value;
  if (r.status === "unknown") return ok(s);
  if (r.status !== "reserved") return fail("RESERVATION_CLOSED", r.status);
  const next: Reservation = { ...r, status: "unknown", cause };
  return ok(update(s, next, (a) => ({ ...a, reserved: a.reserved - r.maxCharge, unknownExposure: a.unknownExposure + r.maxCharge })));
}

export type SettleStatus = "settled" | "duplicate" | "overcharge_frozen";
export interface Settlement { readonly reservationId: string; readonly receiptId: string; readonly actual: bigint; readonly nowMs: number }

/** Authoritative settlement, also accepted late (from `unknown`). An
 * `overcharge_frozen` result means the settlement was NOT applied: the hold
 * stays at its maximum, the event is recorded and the scopes freeze. */
export function settle(s: BudgetState, x: Settlement): Result<{ readonly state: BudgetState; readonly status: SettleStatus }, BudgetCode> {
  const f = found(s, x.reservationId);
  if (!f.ok) return f;
  const r = f.value;
  if (r.status === "settled") {
    const same = r.receipt !== null && r.receipt.receiptId === x.receiptId && r.receipt.actual === x.actual;
    return same ? ok({ state: s, status: "duplicate" }) : fail("SETTLEMENT_CONFLICT", `${r.id} already settled`);
  }
  if (r.status === "released") return fail("RESERVATION_CLOSED", "released by a no-effect certificate");
  if (x.actual < 0n) return fail("INVALID_REQUEST", "negative charge");
  if (x.actual > r.maxCharge) {
    const seen = s.events.some((e) => e.reservationId === r.id && e.receiptId === x.receiptId && e.actual === x.actual);
    if (seen) return ok({ state: s, status: "overcharge_frozen" });
    const ev: OverchargeEvent = { kind: "overcharge", reservationId: r.id, receiptId: x.receiptId, actual: x.actual, maxCharge: r.maxCharge, frozenScopes: r.scopes, atMs: x.nowMs };
    const frozen = update(s, r, (a) => ({ ...a, frozen: true }));
    return ok({ state: { ...frozen, events: [...s.events, ev] }, status: "overcharge_frozen" });
  }
  const next: Reservation = { ...r, status: "settled", receipt: { receiptId: x.receiptId, actual: x.actual } };
  return ok({ state: update(s, next, (a) => ({ ...dropHold(r)(a), settled: a.settled + x.actual })), status: "settled" });
}

export interface NoEffectCertificate { readonly reservationId: string; readonly opId: string; readonly issuer: string }

/** The only path that releases a hold without a charge. */
export function cancelWithNoEffectCertificate(s: BudgetState, c: NoEffectCertificate): Result<BudgetState, BudgetCode> {
  const f = found(s, c.reservationId);
  if (!f.ok) return f;
  const r = f.value;
  if (!s.certifiers.includes(c.issuer) || c.opId !== r.opId) return fail("INVALID_CERTIFICATE", `${c.issuer} for ${c.opId}`);
  if (r.status === "released") return ok(s);
  if (r.status === "settled") return fail("RESERVATION_CLOSED", "already settled");
  return ok(update(s, { ...r, status: "released" }, dropHold(r)));
}

/** Advance the period. Unresolved holds keep their admission period (late
 * charges land there) and count against the new period's cap until resolved. */
export function rollover(s: BudgetState, next: { readonly period: string; readonly cap: bigint; readonly authorizedBy: string }): Result<BudgetState, BudgetCode> {
  if (compareIds(next.period, s.period) <= 0) return fail("PERIOD_NOT_FORWARD", `${next.period} <= ${s.period}`);
  const capped = setCap(s, { scope: scopeKey("period", next.period), cap: next.cap, authorizedBy: next.authorizedBy });
  return capped.ok ? ok({ ...capped.value, period: next.period }) : capped;
}

/** P14 invariant check; returns the violations (empty = conserved). */
export function conserved(s: BudgetState): readonly string[] {
  const out: string[] = [];
  const zero = { settled: 0n, reserved: 0n, unknownExposure: 0n };
  const expect = new Map<string, typeof zero>();
  const ops = new Set<string>();
  for (const r of Object.values(s.reservations)) {
    if (ops.has(r.opId)) out.push(`op ${r.opId} is bound to two reservations`);
    ops.add(r.opId);
    if ((r.status === "settled") !== (r.receipt !== null)) out.push(`${r.id}: receipt/status mismatch`);
    if (r.receipt !== null && r.receipt.actual > r.maxCharge) out.push(`${r.id}: settled above its maximum`);
    for (const k of r.scopes) {
      const e = expect.get(k) ?? zero;
      expect.set(k, {
        settled: e.settled + (r.status === "settled" ? (r.receipt?.actual ?? 0n) : 0n),
        reserved: e.reserved + (r.status === "reserved" ? r.maxCharge : 0n),
        unknownExposure: e.unknownExposure + (r.status === "unknown" ? r.maxCharge : 0n),
      });
    }
  }
  for (const [k, a] of Object.entries(s.scopes)) {
    const e = expect.get(k) ?? zero;
    expect.delete(k);
    if (a.settled !== e.settled || a.reserved !== e.reserved || a.unknownExposure !== e.unknownExposure) out.push(`${k}: categories disagree with reservations`);
    if (a.settled < 0n || a.reserved < 0n || a.unknownExposure < 0n) out.push(`${k}: negative category`);
    if (committed(a) > a.cap) out.push(`${k}: committed ${committed(a)} > cap ${a.cap}`);
  }
  for (const k of expect.keys()) out.push(`${k}: reservation charges an uncapped scope`);
  return out;
}

// ---- P14 counterexample: refund on timeout -------------------------------

export interface RefundCounterexample {
  readonly cap: bigint;
  /** Realized provider charges under the naive refund-on-timeout ledger. */
  readonly naiveRealized: bigint;
  /** Realized provider charges under this ledger (settled in the period scope). */
  readonly ledgerRealized: bigint;
  readonly ledgerRefusal: BudgetCode | null;
}

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`unexpected ${r.code}: ${r.detail ?? ""}`);
  return r.value;
}

/** Cap 100. A reserves 60 and times out; B then asks for 60; A's provider
 * call bills 60 late and B bills 60. Refund-on-timeout admits B and
 * realizes 120 > cap; this ledger keeps A's exposure and refuses B. */
export function refundOnTimeoutCounterexample(): RefundCounterexample {
  const cap = 100n;
  const max = 60n;
  let naiveHeld = max; // A admitted
  naiveHeld -= max; // A timed out: refunded
  const naiveAdmitsB = naiveHeld + max <= cap;
  const naiveRealized = max + (naiveAdmitsB ? max : 0n); // A's late bill + B's bill

  const period = scopeKey("period", "2026-11-30");
  let s = initBudget({ owners: ["owner"], certifiers: [], period: "2026-11-30" });
  s = must(setCap(s, { scope: period, cap, authorizedBy: "owner" }));
  s = must(setCap(s, { scope: "project:demo", cap, authorizedBy: "owner" }));
  s = must(reserve(s, { reservationId: "res-A", opId: "op-A", scopes: ["project:demo"], maxCharge: max })).state;
  s = must(markUnknown(s, "res-A", "timeout"));
  const b = reserve(s, { reservationId: "res-B", opId: "op-B", scopes: ["project:demo"], maxCharge: max });
  if (b.ok) s = must(settle(b.value.state, { reservationId: "res-B", receiptId: "rc-B", actual: max, nowMs: 3 })).state;
  s = must(settle(s, { reservationId: "res-A", receiptId: "rc-A", actual: max, nowMs: 2 })).state;
  return { cap, naiveRealized, ledgerRealized: s.scopes[period]?.settled ?? 0n, ledgerRefusal: b.ok ? null : b.code };
}
