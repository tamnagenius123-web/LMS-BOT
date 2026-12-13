import type { SqlPort } from "./sql.js";

// Task-run telemetry (TF01). One row per attempt on the per-user store.
// A repeated attempt reads the stored row. Unknown outcomes keep their
// settled cost. The student history names the failure in Korean; the
// operator rollup is counts only.

export const FAILURE_CAUSES = [
  "provider_error", "timeout", "parse_error", "decider_refusal",
  "policy_refusal", "user_abort", "unknown_outcome",
] as const;
export type FailureCause = typeof FAILURE_CAUSES[number];

export const FAILURE_REASON_KO: Readonly<Record<FailureCause, string>> = {
  provider_error: "제공자 오류",
  timeout: "시간 초과",
  parse_error: "응답을 읽지 못했습니다",
  decider_refusal: "판단기가 거절했습니다",
  policy_refusal: "정책이 거절했습니다",
  user_abort: "사용자가 멈췄습니다",
  unknown_outcome: "결과를 확인하지 못했습니다",
};

export interface TaskRunInput {
  attemptId: string;
  taskType: string;
  outcome: "success" | "failure";
  failureCause: FailureCause | null;
  route: string | null;
  model: string | null;
  settledUSD: number | null; // null = no settled receipt (모름), never reported as zero
  durationMs: number;
  day: string;
  /** TF01.2: retries of one student request share this key; absent, the attempt prefix before "#" groups. */
  logicalRun?: string;
  /** TF01.2: the model request ids this attempt dispatched, each joining one ledger record (paid-request-links). */
  paidRequests?: readonly string[];
}

/** A recorded attempt with its cost as the append-only settlement events now show it. */
export interface TaskRunView extends Omit<TaskRunInput, "logicalRun" | "paidRequests"> {
  reason: string | null;
  heldUSD: number; // still held by the ledger for this attempt's unsettled requests
  logicalRun: string | null;
}

/** One append-only settlement event for a linked request (see PaidRequestState in paid-request-links). */
export interface TaskRunSettlement { requestId: string; state: "held" | "settled"; usd: number }

export interface TaskRollup {
  day: string;
  runs: number;
  failures: number;
  settledUSD: number;
  heldUSD: number; // still held for attempts whose cost is unknown
  unknownCost: number; // runs whose cost is unknown, left out of settledUSD
  unheldUnknown: number; // of those, runs with nothing held behind them
  byCause: Partial<Record<FailureCause, number>>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function check(run: TaskRunInput): void {
  if (!run.attemptId.trim() || !run.taskType.trim()) throw new Error("task run is missing an attempt");
  if (!DAY.test(run.day)) throw new Error("task run day is invalid");
  if (run.settledUSD !== null && (!Number.isFinite(run.settledUSD) || run.settledUSD < 0)) throw new Error("settled cost is invalid");
  if (!Number.isSafeInteger(run.durationMs) || run.durationMs < 0) throw new Error("duration is invalid");
  if (run.logicalRun !== undefined && (!run.logicalRun.trim() || run.logicalRun.length > 160)) throw new Error("logical run is invalid");
  if (run.paidRequests && (run.paidRequests.length > 8 || run.paidRequests.some(id => !id.trim() || id.length > 200)))
    throw new Error("paid requests are invalid");
  if (run.outcome === "success") {
    if (run.failureCause !== null) throw new Error("a success has no failure cause");
    return;
  }
  if (run.outcome !== "failure" || !FAILURE_CAUSES.includes(run.failureCause as FailureCause))
    throw new Error("failure cause is missing");
}

// The per-user key a shared store files a student's runs under.
export const taskRunTenant = (owner: { tenantId: string; userId: string }): string =>
  JSON.stringify([owner.tenantId, owner.userId]);

export class TaskTelemetry {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS task_runs (
      tenant TEXT NOT NULL, attempt_id TEXT NOT NULL, task_type TEXT NOT NULL,
      outcome TEXT NOT NULL, failure_cause TEXT, route TEXT, model TEXT,
      settled_usd REAL NOT NULL, duration_ms INTEGER NOT NULL, day TEXT NOT NULL,
      PRIMARY KEY (tenant, attempt_id))`);
    for (const column of ["cost_unknown INTEGER NOT NULL DEFAULT 0", "logical_run TEXT"]) {
      try { sql.run("ALTER TABLE task_runs ADD COLUMN " + column); }
      catch (error) { if (!/duplicate column/i.test(String(error))) throw error; }
    }
    // TF01.2: request -> attempt links, and append-only settlement events per request (never updated or deleted).
    sql.run(`CREATE TABLE IF NOT EXISTS task_run_requests (tenant TEXT NOT NULL, request_id TEXT NOT NULL,
      attempt_id TEXT NOT NULL, PRIMARY KEY (tenant, request_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS task_run_settlements (tenant TEXT NOT NULL, request_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('held','settled')), usd REAL NOT NULL, PRIMARY KEY (tenant, request_id, state, usd))`);
  }

  record(tenant: string, run: TaskRunInput): "recorded" | "already-recorded" {
    if (!tenant.trim()) throw new Error("task run is missing a tenant");
    check(run);
    return this.sql.transaction(() => {
      const existing = this.sql.rows("SELECT * FROM task_runs WHERE tenant=? AND attempt_id=?", tenant, run.attemptId)[0];
      if (existing) {
        const stored = Number(existing.cost_unknown) ? null : Number(existing.settled_usd);
        if (stored !== run.settledUSD || String(existing.outcome) !== run.outcome
          || (existing.failure_cause === null ? null : String(existing.failure_cause)) !== run.failureCause)
          throw new Error("conflicting task attempt");
        return "already-recorded";
      }
      this.sql.run(`INSERT INTO task_runs(tenant,attempt_id,task_type,outcome,failure_cause,route,model,settled_usd,duration_ms,day,cost_unknown)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        tenant, run.attemptId, run.taskType, run.outcome, run.failureCause, run.route, run.model,
        run.settledUSD ?? 0, run.durationMs, run.day, run.settledUSD === null ? 1 : 0);
      if (run.logicalRun !== undefined)
        this.sql.run("UPDATE task_runs SET logical_run=? WHERE tenant=? AND attempt_id=?", run.logicalRun, tenant, run.attemptId);
      for (const requestId of new Set(run.paidRequests ?? [])) {
        const owner = this.sql.rows(`SELECT l.attempt_id, r.logical_run FROM task_run_requests l JOIN task_runs r
          ON r.tenant=l.tenant AND r.attempt_id=l.attempt_id WHERE l.tenant=? AND l.request_id=?`, tenant, requestId)[0];
        // TF01.3: a later attempt of the same logical run that names the same paid request (a replayed collection run
        // on the same day) leaves it with the attempt that claimed it first, so no receipt is counted twice.
        if (owner && run.logicalRun !== undefined && owner.logical_run === run.logicalRun) continue;
        if (owner) throw new Error("request already belongs to another attempt");
        this.sql.run("INSERT INTO task_run_requests(tenant,request_id,attempt_id) VALUES(?,?,?)", tenant, requestId, run.attemptId);
      }
      return "recorded";
    });
  }

  // One recorded run, for TF02 feedback to attach its context from.
  run(tenant: string, attemptId: string): TaskRunView | null {
    return this.history(tenant).find(run => run.attemptId === attemptId) ?? null;
  }

  history(tenant: string): TaskRunView[] {
    return this.views(this.sql.rows("SELECT * FROM task_runs WHERE tenant=? ORDER BY day, attempt_id", tenant));
  }

  /** TF01.2: linked requests since a day that have no settled event yet, for the ledger to be asked about. */
  pendingRequests(tenant: string, sinceDay: string): string[] {
    if (!DAY.test(sinceDay)) throw new Error("history window is invalid");
    return this.sql.rows(`SELECT l.request_id FROM task_run_requests l JOIN task_runs r ON r.tenant=l.tenant AND r.attempt_id=l.attempt_id
      WHERE l.tenant=? AND r.day>=? AND NOT EXISTS (SELECT 1 FROM task_run_settlements s
        WHERE s.tenant=l.tenant AND s.request_id=l.request_id AND s.state='settled') ORDER BY r.rowid, l.request_id`, tenant, sinceDay)
      .map(row => String(row.request_id));
  }

  /** Append one settlement event for a linked request. The same event twice is a no-op; a second, different
   * settlement for one request is refused (duplicate settlement); a hold after the settlement adds nothing. */
  recordSettlement(tenant: string, event: TaskRunSettlement): "recorded" | "already-recorded" {
    if (!Number.isFinite(event.usd) || event.usd < 0 || (event.state !== "held" && event.state !== "settled"))
      throw new Error("settlement is invalid");
    return this.sql.transaction(() => {
      if (!this.sql.rows("SELECT 1 FROM task_run_requests WHERE tenant=? AND request_id=?", tenant, event.requestId).length)
        throw new Error("settlement for an unlinked request");
      const prior = this.sql.rows("SELECT state, usd FROM task_run_settlements WHERE tenant=? AND request_id=?", tenant, event.requestId);
      const settled = prior.find(row => row.state === "settled");
      if (settled) {
        if (event.state === "settled" && Number(settled.usd) !== event.usd) throw new Error("duplicate settlement");
        return "already-recorded";
      }
      if (prior.some(row => row.state === event.state && Number(row.usd) === event.usd)) return "already-recorded";
      this.sql.run("INSERT INTO task_run_settlements(tenant,request_id,state,usd) VALUES(?,?,?,?)", tenant, event.requestId, event.state, event.usd);
      return "recorded";
    });
  }

  // TF01.1: one tenant's latest attempts since a day, oldest first in recording order (rowid).
  recent(tenant: string, sinceDay: string, limit: number): TaskRunView[] {
    if (!DAY.test(sinceDay) || !Number.isSafeInteger(limit) || limit < 1) throw new Error("history window is invalid");
    return this.views(this.sql.rows("SELECT * FROM task_runs WHERE tenant=? AND day>=? ORDER BY rowid DESC LIMIT ?", tenant, sinceDay, limit))
      .reverse();
  }

  dailyRollup(tenant: string, day: string): TaskRollup {
    return rollup(day, this.views(this.sql.rows("SELECT * FROM task_runs WHERE tenant=? AND day=?", tenant, day)));
  }

  operatorRollup(day: string): TaskRollup {
    return rollup(day, this.views(this.sql.rows("SELECT * FROM task_runs WHERE day=?", day)));
  }

  /** Rows with their cost derived from the settlement events of their linked requests. */
  private views(rows: Record<string, unknown>[]): TaskRunView[] {
    return rows.map(row => {
      const links = this.sql.rows(`SELECT l.request_id, s.state, s.usd FROM task_run_requests l LEFT JOIN task_run_settlements s
        ON s.tenant=l.tenant AND s.request_id=l.request_id WHERE l.tenant=? AND l.attempt_id=? ORDER BY s.rowid`, String(row.tenant), String(row.attempt_id));
      return view(row, links);
    });
  }
}

const money = (usd: number) => Math.round(usd * 1e6) / 1e6;

/** An attempt's cost: once every linked request has a settled event, their sum (a known cost, even for a failed
 * attempt); until then the recorded figure, plus the latest hold of each request not yet settled. */
function view(row: Record<string, unknown>, links: Record<string, unknown>[] = []): TaskRunView {
  const cause = row.failure_cause === null ? null : String(row.failure_cause) as FailureCause;
  const requests = new Map<string, { settled?: number; held?: number }>();
  for (const link of links) {
    const entry = requests.get(String(link.request_id)) ?? {};
    if (link.state === "settled") entry.settled = Number(link.usd);
    else if (link.state === "held") entry.held = Number(link.usd);
    requests.set(String(link.request_id), entry);
  }
  const all = [...requests.values()];
  const recorded = Number(row.cost_unknown) ? null : Number(row.settled_usd);
  const complete = all.length > 0 && all.every(r => r.settled !== undefined);
  const settledUSD = complete ? money(all.reduce((n, r) => n + r.settled!, 0)) : recorded;
  const heldUSD = complete ? 0 : money(all.reduce((n, r) => n + (r.settled === undefined ? r.held ?? 0 : 0), 0));
  return {
    attemptId: String(row.attempt_id), taskType: String(row.task_type),
    outcome: String(row.outcome) as TaskRunInput["outcome"], failureCause: cause,
    route: row.route === null ? null : String(row.route),
    model: row.model === null ? null : String(row.model),
    settledUSD, heldUSD, durationMs: Number(row.duration_ms), day: String(row.day),
    reason: cause === null ? null : FAILURE_REASON_KO[cause],
    logicalRun: row.logical_run === null || row.logical_run === undefined ? null : String(row.logical_run),
  };
}

// Rollups derive from the attempt views, so a reconciled attempt moves from held to settled in every rollup.
function rollup(day: string, runs: readonly TaskRunView[]): TaskRollup {
  const byCause: Partial<Record<FailureCause, number>> = {};
  let failures = 0, settledUSD = 0, heldUSD = 0, unknownCost = 0, unheldUnknown = 0;
  for (const run of runs) {
    if (run.settledUSD === null) {
      unknownCost += 1; heldUSD += run.heldUSD;
      if (run.heldUSD === 0) unheldUnknown += 1;
    } else settledUSD += run.settledUSD;
    if (run.outcome !== "failure") continue;
    failures += 1;
    byCause[run.failureCause!] = (byCause[run.failureCause!] ?? 0) + 1;
  }
  return { day, runs: runs.length, failures, settledUSD: money(settledUSD), heldUSD: money(heldUSD), unknownCost, unheldUnknown, byCause };
}
