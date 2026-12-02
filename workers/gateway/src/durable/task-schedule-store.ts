import { finalTaskReceipt, openTaskProgress, recordStageReceipt, type TaskProgress, type StageReceipt } from "../../../../packages/core/src/task-receipts.js";
import type { TaskEnvelope } from "../../../../packages/contracts/src/task-envelope.js";
import {
  checkpointFromEnvelope, recordStageOutcome, scheduleTask,
  type ScheduleView, type TaskCheckpoint,
} from "../../../../packages/core/src/task-scheduler.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

export interface ProposalTaskOwner { tenantId: string; userId: string }
export type ProposalTaskKind = "note-summary" | "board-quiz";
type ProposalStage = "summary-notes" | "exam-prep";

function proposalEnvelope(tenantId: string, taskId: string, kind: ProposalTaskKind): TaskEnvelope {
  const ids: ProposalStage[] = kind === "board-quiz" ? ["summary-notes", "exam-prep"] : ["summary-notes"];
  return { tenantId, taskId, state: "ready", stages: ids.map((stageId, i) => ({
    stageId, dependsOn: ids.slice(0, i), state: "ready", deadlines: [], humanGates: [], verification: [], artifacts: [],
  })) };
}

// Checkpoint table for the task scheduler. One row per tenant and task.
export class TaskScheduleStore {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS task_schedules (
      tenant_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      checkpoint_json TEXT NOT NULL,
      PRIMARY KEY (tenant_id, task_id)
    ) STRICT`);
    // Keep anonymous legacy checkpoints separate. Their tenant cannot identify a student.
    sql.run(`CREATE TABLE IF NOT EXISTS student_proposal_tasks (
      tenant TEXT NOT NULL, actor TEXT NOT NULL, task_id TEXT NOT NULL, kind TEXT NOT NULL,
      checkpoint TEXT NOT NULL, progress TEXT NOT NULL, state TEXT NOT NULL,
      PRIMARY KEY (tenant, actor, task_id)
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

  beginProposal(owner: ProposalTaskOwner, taskId: string, kind: ProposalTaskKind) {
    if (!owner.tenantId || !owner.userId || !/^[a-f0-9]{64}$/.test(taskId) || (kind !== "note-summary" && kind !== "board-quiz"))
      throw new Error("invalid proposal task");
    const envelope = proposalEnvelope(owner.tenantId, taskId, kind);
    this.sql.run("INSERT INTO student_proposal_tasks VALUES (?,?,?,?,?,?,?)", owner.tenantId, owner.userId,
      taskId, kind, JSON.stringify(checkpointFromEnvelope(envelope)), JSON.stringify(openTaskProgress(taskId, envelope.stages.length)), "running");
  }

  finishProposalStage(owner: ProposalTaskOwner, taskId: string, stageId: ProposalStage, receipt: StageReceipt | null) {
    this.sql.transaction(() => {
      const key = [owner.tenantId, owner.userId, taskId];
      const [row] = this.sql.rows("SELECT * FROM student_proposal_tasks WHERE tenant=? AND actor=? AND task_id=?", ...key);
      if (!row) throw new Error("unknown proposal task");
      const env = proposalEnvelope(owner.tenantId, taskId, row.kind as ProposalTaskKind);
      const progress: TaskProgress = JSON.parse(String(row.progress)), checkpoint: TaskCheckpoint = JSON.parse(String(row.checkpoint));
      if (receipt && receipt.stageId !== stageId) throw new Error("receipt stage mismatch");
      if (receipt && progress.receipts.some(r => r.stageId === stageId)) {
        recordStageReceipt(progress, receipt); // checks outcome and charge on replay
        return;
      }
      if (row.state !== "running" || !scheduleTask(env, checkpoint).ready.includes(stageId)) throw new Error("proposal stage is not ready");
      if (!receipt) {
        this.sql.run("UPDATE student_proposal_tasks SET state='incomplete' WHERE tenant=? AND actor=? AND task_id=?", ...key);
        return;
      }
      const next = recordStageReceipt(progress, receipt);
      const nextCheckpoint = recordStageOutcome(env, checkpoint, stageId, receipt.outcome);
      const outcome = finalTaskReceipt(next).outcome;
      this.sql.run("UPDATE student_proposal_tasks SET checkpoint=?, progress=?, state=? WHERE tenant=? AND actor=? AND task_id=?",
        JSON.stringify(nextCheckpoint), JSON.stringify(next), outcome === "incomplete" ? "running" : outcome, ...key);
    });
  }

  studentTasks(owner: ProposalTaskOwner) {
    return this.sql.rows("SELECT kind,progress,state FROM student_proposal_tasks WHERE tenant=? AND actor=? ORDER BY rowid DESC LIMIT 50",
      owner.tenantId, owner.userId).map(row => {
      const { taskId, completed, total, outcome, costUSD, receipts } = finalTaskReceipt(JSON.parse(String(row.progress)));
      return { taskId, kind: row.kind as ProposalTaskKind, state: String(row.state), completed, total, outcome,
        costUSD: outcome === "incomplete" ? null : costUSD, receipts: receipts.map(({ stageId, outcome, finishedAt }) => ({ stageId, outcome, finishedAt })) };
    });
  }

}
