import { randomUUID } from "node:crypto";
import { DailyCapReached, ModelFault, PaidCallActive } from "../../contracts/src/model.js";
import type { Metered, PaidMeter } from "../../contracts/src/model.js";
import type { RouteCapability } from "../../contracts/src/provider-connection.js";
import type { StudentUsage } from "../../contracts/src/student-usage.js";
import type { SqlPort } from "./sql.js";

export interface PaidCounterOptions {
  capUSD?: number;       // the user's daily model plus STT cap (DESIGN §7.4); US$5 unless set
  staleAfterMs?: number; // must exceed the longest paid call; an older reservation is treated as crashed
  now?: () => number;
  // BK04 route sub-budgets: a partition of capUSD by route capability
  // (DELTA memo §4). The parts sum to at most the cap — they partition
  // the total, never multiply it. A routed call (runRouted) additionally
  // requires a configured sub-budget for its route. The keys are the
  // BK01 capabilities; since the 2026-11-30 split, lecture-stt and
  // transcription are separate keys, so a partition that funds general
  // transcription must name it inside the same cap, not beside it.
  subBudgetsUSD?: Partial<Record<RouteCapability, number>>;
}
// BK04 receipt sidecar types. The payer is the user: BYOK spend is the
// user's own key on the user's own account (DELTA memo §4 records
// payer=user); there is no operator-payer mode and no implicit subsidy.
export type PaidPayer = "user";
export interface NativeUsage { amount: number; unit: string }
export interface MeteredNative<T> extends Metered<T> { native?: NativeUsage }
function validCharge(accountedUSD: number, native: NativeUsage | undefined): boolean {
  return Number.isFinite(accountedUSD) && accountedUSD >= 0 &&
    (native === undefined || (native !== null && Number.isFinite(native.amount) && native.amount >= 0 &&
      typeof native.unit === "string" && native.unit.length > 0));
}
// Inputs arrive as USD numbers. Align their round-trip decimal spellings before
// adding them, including scientific notation and historical sub-NanoUSD values.
// The TEXT balance is authoritative; the REAL column remains a numeric projection.
function sumUSD(...amounts: (number | string)[]): string {
  const terms = amounts.map(amount => {
    const [mantissa, exponent = "0"] = String(amount).toLowerCase().split("e");
    const [whole, fraction = ""] = mantissa!.split(".");
    return { digits: BigInt(whole! + fraction), scale: fraction.length - Number(exponent) };
  });
  const scale = Math.max(0, ...terms.map(term => term.scale));
  const sum = terms.reduce((total, term) => total + term.digits * 10n ** BigInt(scale - term.scale), 0n);
  const magnitude = (sum < 0n ? -sum : sum).toString().padStart(scale + 1, "0");
  const split = magnitude.length - scale;
  const fraction = magnitude.slice(split).replace(/0+$/, "");
  return (sum < 0n ? "-" : "") + magnitude.slice(0, split) + (fraction ? "." + fraction : "");
}

function exceedsUSD(total: string, cap: number): boolean {
  const difference = sumUSD(total, -cap);
  return difference !== "0" && !difference.startsWith("-");
}

function balance(row: Record<string, unknown>, column: "used" | "overrun"): string {
  const exact = row[column + "_exact"];
  // A callback still running the old code may have adjusted only the REAL column.
  if (typeof exact === "string" && Number(exact) === row[column]) return exact;
  return String(row[column]);
}

export interface PaidCallContext {
  route: RouteCapability;
  connectionId?: string;      // the BK01 connection the call is billed to
  credentialVersion?: number; // its BK02 envelope version, frozen at admission
}
/** The authenticated caller supplies a stable attempt ID and digest of the requested work. */
export interface PaidAttemptContext extends PaidCallContext {
  attemptId: string;
  requestDigest: string;
}
type AttemptBinding = Omit<PaidAttemptContext, "route">;
type AccountBinding = Omit<PaidCallContext, "route"> & { route: RouteCapability | null };
export interface PaidReceipt {
  reservationId: string; day: string; route: RouteCapability | null;
  connectionId: string | null; credentialVersion: number | null;
  payer: PaidPayer; boundUSD: number; accountedUSD: number | null;
  nativeAmount: number | null; nativeUnit: string | null;
  status: "reserved" | "settled" | "unknown" | "overrun";
  createdAt: number; settledAt: number | null;
}
export type PaidAttemptResult<T> =
  | { kind: "executed"; value: T; receipt: PaidReceipt }
  | { kind: "replayed"; receipt: PaidReceipt };

type Execution<T> =
  | { kind: "executed"; value: T; reservation: string }
  | { kind: "replayed"; receipt: PaidReceipt };

/** The daily cap a counter enforces when its writer passes none (BK04.1 reports it as the default). */
export const DEFAULT_DAILY_CAP_USD = 5;

/** Read the existing owner ledger without running the writer's schema migrations. */
export function readPaidUsage(sql: SqlPort, ledger: string, day: string): StudentUsage {
  const empty: StudentUsage = { day, metered: false, spentUSD: 0, heldUSD: 0, capUSD: DEFAULT_DAILY_CAP_USD,
    capSource: "default", capReached: false, byRoute: {} };
  if (!sql.rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='paid_counter'").length) return empty;
  const [account] = sql.rows("SELECT * FROM paid_counter WHERE tenant=?", ledger);
  if (!account) return empty;
  const settled: Partial<Record<RouteCapability, string>> = {};
  let spent = "0", held = "0";
  for (const receipt of sql.rows("SELECT route,status,bound_usd,accounted_usd FROM paid_receipts WHERE tenant=? AND day=?", ledger, day)) {
    if (receipt.status === "settled" || receipt.status === "overrun") {
      const charge = Number(receipt.accounted_usd);
      spent = sumUSD(spent, charge);
      if (receipt.route !== null) {
        const route = receipt.route as RouteCapability;
        settled[route] = sumUSD(settled[route] ?? 0, charge);
      }
    }
    else if (receipt.status === "reserved" || receipt.status === "unknown") held = sumUSD(held, Number(receipt.bound_usd));
  }
  // The cap recorded by today's last admission; with none today, the default a capless writer enforces.
  const explicit = account.day === day && typeof account.explicit_cap_usd === "number" ? account.explicit_cap_usd : null;
  return { day, metered: true, spentUSD: Number(spent), heldUSD: Number(held),
    capUSD: explicit ?? DEFAULT_DAILY_CAP_USD, capSource: explicit === null ? "default" : "explicit",
    capReached: account.day === day && account.cap_reached === 1,
    byRoute: Object.fromEntries(Object.entries(settled).map(([route, amount]) => [route, Number(amount)])) };
}

function receiptFromRow(row: Record<string, unknown>): PaidReceipt {
  return {
    reservationId: String(row.reservation), day: String(row.day),
    route: row.route === null ? null : String(row.route) as RouteCapability,
    connectionId: row.connection_id === null ? null : String(row.connection_id),
    credentialVersion: row.credential_version === null ? null : Number(row.credential_version),
    payer: "user", boundUSD: Number(row.bound_usd),
    accountedUSD: row.accounted_usd === null ? null : Number(row.accounted_usd),
    nativeAmount: row.native_amount === null ? null : Number(row.native_amount),
    nativeUnit: row.native_unit === null ? null : String(row.native_unit),
    status: String(row.status) as PaidReceipt["status"],
    createdAt: Number(row.created_at),
    settledAt: row.settled_at === null ? null : Number(row.settled_at),
  };
}

// One row per tenant: the day bucket, the debit, and the single open reservation (id, bound, start).
// Fail-closed within a day: an unknown outcome keeps its full bound and an overrun freezes spending.
// Settled usage belongs to its admission day. Unresolved prior-day receipts still reserve capacity.
// BK04 extends this same counter (never a second one) with per-route
// usage rows partitioning the cap, and a receipt sidecar: one durable
// record per reservation carrying payer, connection/version, native
// units beside the USD accounting, and settled/unknown status. PaidMeter
// still carries no provider request id; receipts key on the reservation.
export class SqlitePaidCounter implements PaidMeter {
  private readonly capUSD: number;
  private readonly explicitCapUSD: number | null;
  private readonly staleAfterMs: number;
  private readonly now: () => number;
  private readonly subBudgets: Partial<Record<RouteCapability, number>>;
  constructor(private readonly sql: SqlPort, private readonly tenant: string, private readonly day: () => string,
    options: PaidCounterOptions = {}) {
    this.capUSD = options.capUSD ?? DEFAULT_DAILY_CAP_USD;
    this.explicitCapUSD = options.capUSD ?? null;
    this.staleAfterMs = options.staleAfterMs ?? 600_000;
    this.now = options.now ?? Date.now;
    if (!Number.isFinite(this.capUSD) || this.capUSD <= 0) throw new ModelFault("budget_wait", "invalid daily cap");
    this.subBudgets = options.subBudgetsUSD ?? {};
    let partitioned = "0";
    for (const [route, sub] of Object.entries(this.subBudgets)) {
      if (sub === undefined) continue;
      if (!Number.isFinite(sub) || sub <= 0 || sub > this.capUSD)
        throw new ModelFault("budget_wait", `invalid sub-budget for route ${route}`);
      partitioned = sumUSD(partitioned, sub);
    }
    if (exceedsUSD(partitioned, this.capUSD))
      throw new ModelFault("budget_wait", "route sub-budgets must partition the daily cap, not multiply it");
    sql.run(`CREATE TABLE IF NOT EXISTS paid_counter (
      tenant TEXT PRIMARY KEY, day TEXT NOT NULL, used REAL NOT NULL,
      busy INTEGER NOT NULL, frozen INTEGER NOT NULL, overrun REAL NOT NULL,
      reservation TEXT, bound REAL, since INTEGER)`);
    sql.run(`CREATE TABLE IF NOT EXISTS paid_counter_routes (
      tenant TEXT NOT NULL, day TEXT NOT NULL, route TEXT NOT NULL,
      used REAL NOT NULL, frozen INTEGER NOT NULL, PRIMARY KEY (tenant, day, route))`);
    sql.run(`CREATE TABLE IF NOT EXISTS paid_receipts (
      reservation TEXT PRIMARY KEY, tenant TEXT NOT NULL, day TEXT NOT NULL, route TEXT,
      connection_id TEXT, credential_version INTEGER, payer TEXT NOT NULL,
      bound_usd REAL NOT NULL, accounted_usd REAL, native_amount REAL, native_unit TEXT,
      status TEXT NOT NULL, created_at INTEGER NOT NULL, settled_at INTEGER, settlement_version INTEGER)`);
    sql.run(`CREATE INDEX IF NOT EXISTS paid_prior_holds ON paid_receipts(tenant, day)
      WHERE status IN ('reserved','unknown')`);
    sql.run(`CREATE TABLE IF NOT EXISTS paid_attempts (
      tenant TEXT NOT NULL, attempt_id TEXT NOT NULL, request_digest TEXT NOT NULL,
      reservation TEXT NOT NULL UNIQUE, unsent INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant, attempt_id))`);
    // Only new admissions can attest that all their settlement writes are atomic.
    // Leave earlier receipts unmarked, including rows from an interrupted old callback.
    sql.transaction(() => {
      for (const [table, columns] of [
        ["paid_counter", ["used_exact", "overrun_exact"]],
        ["paid_counter_routes", ["used_exact"]],
      ] as const) {
        const existing = sql.rows(`PRAGMA table_info(${table})`);
        for (const column of columns) {
          if (!existing.some(info => info.name === column)) sql.run(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
        }
      }
      if (!sql.rows("PRAGMA table_info(paid_receipts)").some(column => column.name === "settlement_version"))
        sql.run("ALTER TABLE paid_receipts ADD COLUMN settlement_version INTEGER");
      if (!sql.rows("PRAGMA table_info(paid_attempts)").some(column => column.name === "unsent"))
        sql.run("ALTER TABLE paid_attempts ADD COLUMN unsent INTEGER NOT NULL DEFAULT 0");
      if (!sql.rows("PRAGMA table_info(paid_counter)").some(column => column.name === "explicit_cap_usd"))
        sql.run("ALTER TABLE paid_counter ADD COLUMN explicit_cap_usd REAL");
      if (!sql.rows("PRAGMA table_info(paid_counter)").some(column => column.name === "cap_reached"))
        sql.run("ALTER TABLE paid_counter ADD COLUMN cap_reached INTEGER NOT NULL DEFAULT 0");
    });
  }
  async run<T>(boundUSD: number, call: () => Promise<Metered<T>>): Promise<T> {
    return this.execute(null, boundUSD, call);
  }
  // A call billed to one route of one connection (BK04). Admission checks
  // the tenant total and the route's partition; usage is keyed by tenant,
  // day and route — never by connection — so switching keys or
  // connections mid-day neither resets the counter nor double-charges.
  async runRouted<T>(context: PaidCallContext, boundUSD: number, call: () => Promise<MeteredNative<T>>): Promise<T> {
    return this.execute(context, boundUSD, call);
  }
  /** An already-admitted attempt returns durable status, never the transient callback value. */
  async runRoutedAttempt<T>(context: PaidAttemptContext, boundUSD: number,
    call: () => Promise<MeteredNative<T>>): Promise<PaidAttemptResult<T>> {
    return this.keyedAttempt(context, boundUSD, call);
  }
  /** Only this gate, evaluated by the counter before invoking the transport, can release an unsent attempt. */
  async runAuthorizedRoutedAttempt<T>(context: PaidAttemptContext, boundUSD: number, authorize: () => Promise<boolean>,
    call: () => Promise<MeteredNative<T>>): Promise<PaidAttemptResult<T>> {
    return this.keyedAttempt(context, boundUSD, call, authorize);
  }
  /** Tenant-wide admission for operations historically charged against the common cap. */
  async runAttempt<T>(context: AttemptBinding, boundUSD: number,
    call: () => Promise<Metered<T>>): Promise<PaidAttemptResult<T>> {
    return this.keyedAttempt({ ...context, route: null }, boundUSD, call);
  }
  private async keyedAttempt<T>(context: AccountBinding & AttemptBinding, boundUSD: number,
    call: () => Promise<MeteredNative<T>>, authorize?: () => Promise<boolean>): Promise<PaidAttemptResult<T>> {
    for (const key of [context.attemptId, context.requestDigest])
      if (typeof key !== "string" || !key.trim() || key.length > 256)
        throw new ModelFault("budget_wait", "invalid paid attempt identity");
    const result = await this.perform(context, boundUSD, call, context, authorize);
    if (result.kind === "replayed") return result;
    const receipt = this.sql.rows("SELECT * FROM paid_receipts WHERE tenant=? AND reservation=?",
      this.tenant, result.reservation)[0];
    if (!receipt) throw new ModelFault("budget_wait", "paid attempt receipt unavailable");
    return { kind: "executed", value: result.value, receipt: receiptFromRow(receipt) };
  }
  receipts(day?: string): PaidReceipt[] {
    const rows = day === undefined
      ? this.sql.rows("SELECT * FROM paid_receipts WHERE tenant=? ORDER BY created_at, reservation", this.tenant)
      : this.sql.rows("SELECT * FROM paid_receipts WHERE tenant=? AND day=? ORDER BY created_at, reservation", this.tenant, day);
    return rows.map(receiptFromRow);
  }
  routeUsage(day: string): Partial<Record<RouteCapability, number>> {
    const usage: Partial<Record<RouteCapability, number>> = {};
    for (const row of this.sql.rows("SELECT route, used FROM paid_counter_routes WHERE tenant=? AND day=?", this.tenant, day))
      usage[String(row.route) as RouteCapability] = Number(row.used);
    return usage;
  }
  private accountForDay(day: string, receiptDay?: string): Record<string, unknown> {
    this.sql.run("INSERT OR IGNORE INTO paid_counter(tenant,day,used,busy,frozen,overrun) VALUES(?,?,0,0,0,0)", this.tenant, day);
    const row = this.sql.rows("SELECT * FROM paid_counter WHERE tenant=?", this.tenant)[0]!;
    // An original callback can still have its admission-day clock after another instance rolled the account.
    if (row.day === day || receiptDay === day) return row;
    const calendarDay = /^\d{4}-\d{2}-\d{2}$/;
    const backwards = calendarDay.test(day) && calendarDay.test(String(row.day))
      ? day < String(row.day)
      : this.sql.rows("SELECT 1 FROM paid_receipts WHERE tenant=? AND day=? LIMIT 1", this.tenant, day).length > 0;
    if (backwards) {
      if (receiptDay !== undefined) return row; // A delayed callback may settle on the current ledger.
      throw new ModelFault("budget_wait", "budget day moved backwards");
    }
    // An active pre-receipt reservation has no durable record from which to carry or settle its bound.
    if (row.busy && !this.sql.rows("SELECT 1 FROM paid_receipts WHERE tenant=? AND reservation=?", this.tenant, String(row.reservation))[0])
      throw new ModelFault("budget_wait", "prior reservation needs reconciliation");
    // Keep the lock across midnight. An in-flight callback or stale recovery releases it.
    this.sql.run("UPDATE paid_counter SET day=?,used=0,used_exact='0',overrun=0,overrun_exact='0',frozen=0,explicit_cap_usd=NULL,cap_reached=0 WHERE tenant=?", day, this.tenant);
    return { ...row, day, used: 0, used_exact: "0", overrun: 0, overrun_exact: "0", frozen: 0 };
  }
  private priorHolds(day: string, route: RouteCapability | null) {
    let total = "0", routed = "0";
    const pending = this.sql.rows("SELECT route,bound_usd FROM paid_receipts WHERE tenant=? AND day<>? AND status IN ('reserved','unknown')",
      this.tenant, day);
    for (const hold of pending) {
      total = sumUSD(total, Number(hold.bound_usd));
      if (route !== null && hold.route === route) routed = sumUSD(routed, Number(hold.bound_usd));
    }
    return { total, routed };
  }
  /** Reconcile an authenticated billing result against this tenant's persisted reservation.
   * Route, day and bound come from the original receipt. A duplicate returns its original disposition. */
  settleReceipt(reservationId: string, accountedUSD: number, native?: NativeUsage): "settled" | "overrun" {
    return this.settle(reservationId, accountedUSD, native);
  }
  private settle(reservationId: string, accountedUSD: number, native?: NativeUsage, unsentAttemptId?: string): "settled" | "overrun" {
    if (!validCharge(accountedUSD, native)) throw new ModelFault("budget_wait", "invalid receipt charge");
    return this.sql.transaction(() => {
      const record = this.sql.rows("SELECT * FROM paid_receipts WHERE tenant=? AND reservation=?",
        this.tenant, reservationId)[0];
      if (!record) throw new ModelFault("budget_wait", "unknown reservation");
      if (unsentAttemptId !== undefined) {
        // Keep the original request binding. Only a proven unsent attempt can acquire a new reservation.
        this.sql.run("UPDATE paid_attempts SET unsent=1 WHERE tenant=? AND attempt_id=? AND reservation=?", this.tenant, unsentAttemptId, reservationId);
      }
      const nativeAmount = native?.amount ?? null, nativeUnit = native?.unit ?? null;
      if (record.status === "settled" || record.status === "overrun") {
        if (record.accounted_usd !== accountedUSD || record.native_amount !== nativeAmount || record.native_unit !== nativeUnit)
          throw new ModelFault("budget_wait", "conflicting receipt for a settled reservation");
        return record.status;
      }
      if (record.status !== "reserved" && record.status !== "unknown") throw new ModelFault("budget_wait", "invalid receipt state");
      if (record.settlement_version !== 1) throw new ModelFault("budget_wait", "legacy hold needs reconciliation");
      const bound = Number(record.bound_usd), day = String(record.day);
      if (!Number.isFinite(bound) || bound <= 0) throw new ModelFault("budget_wait", "invalid stored reservation bound");
      const overrun = accountedUSD > bound ? 1 : 0;
      const status = overrun ? "overrun" : "settled";
      const account = this.accountForDay(this.day(), day);
      if (account.day === day) {
        const used = sumUSD(balance(account, "used"), -bound, accountedUSD);
        const excess = overrun ? sumUSD(balance(account, "overrun"), -bound, accountedUSD) : balance(account, "overrun");
        this.sql.run("UPDATE paid_counter SET used=?, used_exact=?, frozen=MAX(frozen,?), overrun=?, overrun_exact=? WHERE tenant=? AND day=?",
          Number(used), used, overrun, Number(excess), excess, this.tenant, day);
      } else if (overrun) {
        // The late invoice belongs to its original day; the new dispatch freeze takes effect today.
        this.sql.run("UPDATE paid_counter SET frozen=1 WHERE tenant=?", this.tenant);
      }
      if (record.route !== null) {
        const route = String(record.route);
        const row = this.sql.rows("SELECT * FROM paid_counter_routes WHERE tenant=? AND day=? AND route=?", this.tenant, day, route)[0];
        if (row) {
          const used = sumUSD(balance(row, "used"), -bound, accountedUSD);
          this.sql.run("UPDATE paid_counter_routes SET used=?, used_exact=?, frozen=MAX(frozen,?) WHERE tenant=? AND day=? AND route=?",
            Number(used), used, overrun, this.tenant, day, route);
        }
      }
      this.sql.run("UPDATE paid_receipts SET status=?, accounted_usd=?, native_amount=?, native_unit=?, settled_at=? WHERE tenant=? AND reservation=?",
        status, accountedUSD, nativeAmount, nativeUnit, this.now(), this.tenant, reservationId);
      return status;
    });
  }
  private async execute<T>(context: PaidCallContext | null, boundUSD: number,
    call: () => Promise<MeteredNative<T>>): Promise<T> {
    const result = await this.perform(context, boundUSD, call);
    if (result.kind !== "executed") throw new ModelFault("budget_wait", "unexpected unkeyed replay");
    return result.value;
  }
  private async perform<T>(context: AccountBinding | null, boundUSD: number,
    call: () => Promise<MeteredNative<T>>, attempt?: AttemptBinding, authorize?: () => Promise<boolean>): Promise<Execution<T>> {
    if (!Number.isFinite(boundUSD) || boundUSD <= 0) throw new ModelFault("budget_wait", "invalid charge bound");
    const route = context?.route ?? null;
    const subBudget = route === null ? undefined : this.subBudgets[route];
    if (context?.credentialVersion !== undefined
      && (!Number.isInteger(context.credentialVersion) || context.credentialVersion < 0))
      throw new ModelFault("budget_wait", "invalid credential version");
    const day = this.day(), reservation = randomUUID(), createdAt = this.now();
    const replay = this.sql.transaction(() => {
      if (attempt) {
        const link = this.sql.rows("SELECT request_digest, reservation, unsent FROM paid_attempts WHERE tenant=? AND attempt_id=?",
          this.tenant, attempt.attemptId)[0];
        if (link) {
          const receipt = this.sql.rows("SELECT * FROM paid_receipts WHERE tenant=? AND reservation=?",
            this.tenant, String(link.reservation))[0];
          if (!receipt) throw new ModelFault("budget_wait", "paid attempt receipt unavailable");
          if (link.request_digest !== attempt.requestDigest || receipt.route !== route || receipt.bound_usd !== boundUSD
            || receipt.connection_id !== (context?.connectionId ?? null)
            || receipt.credential_version !== (context?.credentialVersion ?? null))
            throw new ModelFault("budget_wait", "conflicting paid attempt");
          if (!authorize || link.unsent !== 1 || receipt.status !== "settled" || receipt.accounted_usd !== 0)
            return receiptFromRow(receipt);
        }
      }
      if (route !== null && subBudget === undefined)
        throw new ModelFault("budget_wait", `no sub-budget configured for route ${route}`);
      const row = this.accountForDay(day);
      // Record the configured limit actually used for this decision, including a refused admission.
      this.sql.run("UPDATE paid_counter SET explicit_cap_usd=? WHERE tenant=?", this.explicitCapUSD, this.tenant);
      const active = row.busy && this.now() - Number(row.since) <= this.staleAfterMs;
      if (row.busy && !active) {
        const id = String(row.reservation);
        if (!this.sql.rows("SELECT 1 FROM paid_receipts WHERE tenant=? AND reservation=?", this.tenant, id)[0])
          return new ModelFault("budget_wait", "prior reservation needs reconciliation");
        this.sql.run("UPDATE paid_receipts SET status='unknown', settled_at=? WHERE tenant=? AND reservation=? AND status='reserved'",
          this.now(), this.tenant, id);
        this.sql.run("UPDATE paid_counter SET busy=0 WHERE tenant=?", this.tenant);
      }
      const carry = this.priorHolds(day, route);
      const exposure = sumUSD(balance(row, "used"), carry.total);
      // Returning a refusal commits the rollover and the observed policy freeze without dispatching.
      if (exceedsUSD(exposure, this.capUSD)) {
        this.sql.run("UPDATE paid_counter SET frozen=1, cap_reached=1 WHERE tenant=?", this.tenant);
        return new ModelFault("budget_wait", "committed exposure exceeds the configured cap");
      }
      if (active) return new PaidCallActive();
      if (row.frozen) return new ModelFault("budget_wait", "charge bound disproved today; paid calls resume next day");
      const used = sumUSD(balance(row, "used"), boundUSD);
      if (exceedsUSD(sumUSD(used, carry.total), this.capUSD)) {
        // The refusal is the student's to see (BK04.1): the usage report says paid calls stopped at the daily cap today.
        this.sql.run("UPDATE paid_counter SET cap_reached=1 WHERE tenant=?", this.tenant);
        // U113: typed, so a route can name the cap and the next billing day. The exposure branch above stays a plain
        // budget_wait: unresolved prior-day holds count there, and they do not clear when the day changes.
        return new DailyCapReached();
      }
      if (route !== null) {
        this.sql.run("INSERT OR IGNORE INTO paid_counter_routes(tenant,day,route,used,frozen) VALUES(?,?,?,0,0)", this.tenant, day, route);
        const routeRow = this.sql.rows("SELECT * FROM paid_counter_routes WHERE tenant=? AND day=? AND route=?", this.tenant, day, route)[0]!;
        if (routeRow.frozen) return new ModelFault("budget_wait", `route ${route} is frozen today; paid calls on it resume next day`);
        const routeUsed = sumUSD(balance(routeRow, "used"), boundUSD);
        if (exceedsUSD(sumUSD(routeUsed, carry.routed), subBudget!)) return new ModelFault("budget_wait", `sub-budget for route ${route} reached`);
        this.sql.run("UPDATE paid_counter_routes SET used=?, used_exact=? WHERE tenant=? AND day=? AND route=?", Number(routeUsed), routeUsed, this.tenant, day, route);
      }
      this.sql.run("INSERT INTO paid_receipts(reservation,tenant,day,route,connection_id,credential_version,payer,bound_usd,status,created_at,settlement_version) VALUES(?,?,?,?,?,?,?,?,'reserved',?,1)",
        reservation, this.tenant, day, route, context?.connectionId ?? null,
        context?.credentialVersion ?? null, "user", boundUSD, createdAt);
      if (attempt)
        this.sql.run(`INSERT INTO paid_attempts(tenant,attempt_id,request_digest,reservation) VALUES(?,?,?,?)
          ON CONFLICT(tenant,attempt_id) DO UPDATE SET reservation=excluded.reservation,unsent=0`,
          this.tenant, attempt.attemptId, attempt.requestDigest, reservation);
      const overrun = balance(row, "overrun");
      this.sql.run("UPDATE paid_counter SET day=?,used=?,used_exact=?,busy=1,frozen=0,overrun=?,overrun_exact=?,reservation=?,bound=?,since=? WHERE tenant=?",
        day, Number(used), used, Number(overrun), overrun, reservation, boundUSD, this.now(), this.tenant);
    });
    if (replay instanceof ModelFault) throw replay;
    if (replay) return { kind: "replayed", receipt: replay };
    let invalidCharge = false;
    try {
      if (attempt && authorize) {
        let allowed = false;
        try { allowed = await authorize(); } catch { /* The transport has not been invoked. */ }
        const ownsSlot = allowed && this.sql.transaction(() => {
          const slot = this.sql.rows(`SELECT c.since FROM paid_counter c JOIN paid_receipts r USING (tenant,reservation)
            WHERE c.tenant=? AND c.reservation=? AND c.busy=1 AND r.status='reserved'`, this.tenant, reservation)[0];
          const now = this.now();
          if (!slot || now - Number(slot.since) > this.staleAfterMs) return false;
          this.sql.run("UPDATE paid_counter SET since=? WHERE tenant=? AND reservation=?", now, this.tenant, reservation);
          return true;
        });
        if (!ownsSlot) {
          this.settle(reservation, 0, undefined, attempt.attemptId);
          throw new ModelFault("reauth_required", "paid dispatch no longer authorized");
        }
      }
      const { value, accountedUSD, native } = await call();
      if (!validCharge(accountedUSD, native)) {
        invalidCharge = true;
        throw new ModelFault("budget_wait", "charge unknown; full bound kept and paid calls stopped for today");
      }
      if (this.settleReceipt(reservation, accountedUSD, native) === "overrun")
        throw new ModelFault("budget_wait", "charge bound disproved; overrun recorded and paid calls stopped for today");
      return { kind: "executed", value, reservation };
    } catch (fault) {
      this.sql.transaction(() => {
        // A late callback cannot undo a definitive receipt from another connection.
        const row = this.sql.rows("SELECT status FROM paid_receipts WHERE tenant=? AND reservation=?", this.tenant, reservation)[0];
        if (row?.status !== "reserved" && row?.status !== "unknown") return;
        if (invalidCharge) {
          this.sql.run("UPDATE paid_counter SET frozen=1 WHERE tenant=? AND day=?", this.tenant, day);
          if (route !== null)
            this.sql.run("UPDATE paid_counter_routes SET frozen=1 WHERE tenant=? AND day=? AND route=?", this.tenant, day, route);
        }
        this.sql.run("UPDATE paid_receipts SET status='unknown', settled_at=? WHERE tenant=? AND reservation=? AND status='reserved'",
          this.now(), this.tenant, reservation);
      });
      throw fault;
    } finally {
      // An unknown outcome keeps the full debit. Only the reservation's owner releases the lock.
      this.sql.run("UPDATE paid_counter SET busy=0 WHERE tenant=? AND reservation=?", this.tenant, reservation);
    }
  }
}
