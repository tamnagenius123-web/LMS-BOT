import type { TaskEnvelope } from "../../../../packages/contracts/src/task-envelope.js";
import {
  checkpointFromEnvelope, recordStageOutcome, scheduleTask,
  type ScheduleView, type TaskCheckpoint,
} from "../../../../packages/core/src/task-scheduler.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

// Checkpoint table for the task scheduler. One row per tenant and task.
export class TaskScheduleStore {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS task_schedules (
      tenant_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      checkpoint_json TEXT NOT NULL,
      PRIMARY KEY (tenant_id, task_id)
    ) STRICT`);
  }

  read(tenantId: string, taskId: string): TaskCheckpoint | null {
    const [row] = this.sql.rows(
      "SELECT checkpoint_json FROM task_schedules WHERE tenant_id = ? AND task_id = ?",
      tenantId, taskId,
    );
    return row === undefined ? null : JSON.parse(row.checkpoint_json as string) as TaskCheckpoint;
  }

  write(tenantId: string, checkpoint: TaskCheckpoint): void {
    this.sql.run(
      `INSERT INTO task_schedules (tenant_id, task_id, checkpoint_json) VALUES (?, ?, ?)
       ON CONFLICT(tenant_id, task_id) DO UPDATE SET checkpoint_json = excluded.checkpoint_json`,
      tenantId, checkpoint.taskId, JSON.stringify(checkpoint),
    );
  }

  schedule(tenantId: string, envelope: TaskEnvelope): ScheduleView {
    if (envelope.tenantId !== tenantId) throw new Error("task envelope crosses tenants");
    const stored = this.read(tenantId, envelope.taskId) ?? checkpointFromEnvelope(envelope);
    this.write(tenantId, stored);
    return scheduleTask(envelope, stored);
  }

  record(
    tenantId: string, envelope: TaskEnvelope, stageId: string, outcome: "succeeded" | "failed",
  ): ScheduleView {
    if (envelope.tenantId !== tenantId) throw new Error("task envelope crosses tenants");
    const stored = this.read(tenantId, envelope.taskId);
    if (!stored) throw new Error("task has no checkpoint");
    const next = recordStageOutcome(envelope, stored, stageId, outcome);
    this.write(tenantId, next);
    return scheduleTask(envelope, next);
  }
}
