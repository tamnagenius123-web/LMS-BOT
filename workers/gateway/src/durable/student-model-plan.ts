import { MODEL_CATALOG } from "../../../../packages/contracts/src/model-routing.js";
import {
  bazePlanOptions, DEFAULT_STUDENT_MODEL_PLAN, parseStudentModelPlan, type StudentModelPlan,
} from "../../../../packages/contracts/src/student-model-plan.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

// The student's model plan inside their Secret DO, one row per account.
// A stored plan is re-validated against the priced catalog on every read:
// a model that lost its price card falls back to the owner pin's default.
function ensure(sql: SqlPort): void {
  sql.run(`CREATE TABLE IF NOT EXISTS student_model_plan (
    tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, plan_json TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id, user_id)) STRICT`);
}

export function storedStudentModelPlan(sql: SqlPort, tenantId: string, userId: string): StudentModelPlan | null {
  ensure(sql);
  const row = sql.rows("SELECT plan_json FROM student_model_plan WHERE tenant_id = ? AND user_id = ?", tenantId, userId)[0];
  if (!row || typeof row.plan_json !== "string") return null;
  let raw: unknown;
  try { raw = JSON.parse(row.plan_json); } catch { return null; }
  return parseStudentModelPlan(raw, bazePlanOptions(MODEL_CATALOG, null));
}

export function effectiveStudentModelPlan(sql: SqlPort, tenantId: string, userId: string): StudentModelPlan {
  return storedStudentModelPlan(sql, tenantId, userId) ?? DEFAULT_STUDENT_MODEL_PLAN;
}

export function writeStudentModelPlan(sql: SqlPort, tenantId: string, userId: string, plan: StudentModelPlan, now: Date): void {
  ensure(sql);
  sql.run(`INSERT INTO student_model_plan (tenant_id, user_id, plan_json, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET plan_json = excluded.plan_json, updated_at = excluded.updated_at`,
    tenantId, userId, JSON.stringify(plan), now.toISOString());
}
