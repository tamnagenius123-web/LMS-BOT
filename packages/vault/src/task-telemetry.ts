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
}

export interface TaskRunView extends TaskRunInput {
  reason: string | null;
}

export interface TaskRollup {
  day: string;
  runs: number;
  failures: number;
  settledUSD: number;
  unknownCost: number; // runs whose cost is unknown, left out of settledUSD
  byCause: Partial<Record<FailureCause, number>>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function check(run: TaskRunInput): void {
  if (!run.attemptId.trim() || !run.taskType.trim()) throw new Error("task run is missing an attempt");
  if (!DAY.test(run.day)) throw new Error("task run day is invalid");
  if (run.settledUSD !== null && (!Number.isFinite(run.settledUSD) || run.settledUSD < 0)) throw new Error("settled cost is invalid");
  if (!Number.isSafeInteger(run.durationMs) || run.durationMs < 0) throw new Error("duration is invalid");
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
    try { sql.run("ALTER TABLE task_runs ADD COLUMN cost_unknown INTEGER NOT NULL DEFAULT 0"); }
    catch (error) { if (!/duplicate column/i.test(String(error))) throw error; }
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
      return "recorded";
    });
  }

  // One recorded run, for TF02 feedback to attach its context from.
  run(tenant: string, attemptId: string): TaskRunView | null {
    return this.history(tenant).find(run => run.attemptId === attemptId) ?? null;
  }

  history(tenant: string): TaskRunView[] {
    return this.sql.rows("SELECT * FROM task_runs WHERE tenant=? ORDER BY day, attempt_id", tenant).map(view);
  }

  // TF01.1: one tenant's latest attempts since a day, oldest first in recording order (rowid).
  recent(tenant: string, sinceDay: string, limit: number): TaskRunView[] {
    if (!DAY.test(sinceDay) || !Number.isSafeInteger(limit) || limit < 1) throw new Error("history window is invalid");
    return this.sql.rows("SELECT * FROM task_runs WHERE tenant=? AND day>=? ORDER BY rowid DESC LIMIT ?", tenant, sinceDay, limit)
      .map(view).reverse();
  }

  dailyRollup(tenant: string, day: string): TaskRollup {
    return rollup(day, this.sql.rows("SELECT outcome, failure_cause, settled_usd, cost_unknown FROM task_runs WHERE tenant=? AND day=?", tenant, day));
  }

  operatorRollup(day: string): TaskRollup {
    return rollup(day, this.sql.rows("SELECT outcome, failure_cause, settled_usd, cost_unknown FROM task_runs WHERE day=?", day));
  }
}

function view(row: Record<string, unknown>): TaskRunView {
  const cause = row.failure_cause === null ? null : String(row.failure_cause) as FailureCause;
  return {
    attemptId: String(row.attempt_id), taskType: String(row.task_type),
    outcome: String(row.outcome) as TaskRunInput["outcome"], failureCause: cause,
    route: row.route === null ? null : String(row.route),
    model: row.model === null ? null : String(row.model),
    settledUSD: Number(row.cost_unknown) ? null : Number(row.settled_usd), durationMs: Number(row.duration_ms), day: String(row.day),
    reason: cause === null ? null : FAILURE_REASON_KO[cause],
  };
}

function rollup(day: string, rows: Record<string, unknown>[]): TaskRollup {
  const byCause: Partial<Record<FailureCause, number>> = {};
  let failures = 0;
  let settledUSD = 0, unknownCost = 0;
  for (const row of rows) {
    if (Number(row.cost_unknown)) unknownCost += 1;
    else settledUSD += Number(row.settled_usd);
    if (row.outcome !== "failure") continue;
    failures += 1;
    const cause = String(row.failure_cause) as FailureCause;
    byCause[cause] = (byCause[cause] ?? 0) + 1;
  }
  return { day, runs: rows.length, failures, settledUSD, unknownCost, byCause };
}
