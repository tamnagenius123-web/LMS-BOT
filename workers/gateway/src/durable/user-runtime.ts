import {
  browserTaskSchema,
  type BrowserTask,
} from "../../../../packages/contracts/src/browser.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

export interface BrowserRuntimeOwner {
  tenantId: string;
  userId: string;
}

export interface PendingBrowserJob {
  task: BrowserTask;
  status: "pending";
  admittedAt: string;
}

/**
 * Persistent admission for one trusted tenant/user partition.
 *
 * The caller supplies the owner established by BA02. This component
 * does not authenticate users, launch browsers, or dispatch work.
 */
export class UserRuntimeAdmission {
  private readonly owner: BrowserRuntimeOwner;

  constructor(
    private readonly sql: SqlPort,
    owner: BrowserRuntimeOwner,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {
    this.owner = {
      tenantId: owner.tenantId,
      userId: owner.userId,
    };

    sql.run(`
      CREATE TABLE IF NOT EXISTS browser_pending_jobs (
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        parent_run_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        task_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status = 'pending'),
        admitted_at TEXT NOT NULL,
        PRIMARY KEY (
          tenant_id,
          user_id,
          parent_run_id,
          task_id
        )
      )
    `);
  }

  async admit(input: BrowserTask): Promise<boolean> {
    return this.admitIfCurrent(input, () => true);
  }

  /** Evaluate current authority in the same synchronous transaction as the pending-job write. */
  admitIfCurrent(input: BrowserTask, authorized: (task: BrowserTask) => boolean): boolean {
    const task = browserTaskSchema.parse(input);
    this.assertOwner(task);

    // Schema parsing produces the defined object structure.
    // Keep the exact admitted task rather than mutable caller data.
    const taskJson = JSON.stringify(task);

    return this.sql.transaction(() => {
      if (!authorized(task)) return false;
      const existing = this.readStatus(
        task.parentRunId,
        task.taskId,
      );

      if (existing !== null) {
        if (JSON.stringify(existing.task) !== taskJson) {
          throw new Error(
            "Browser task identity already has a different intent",
          );
        }

        return true;
      }

      this.sql.run(
        `INSERT INTO browser_pending_jobs (
          tenant_id, user_id, parent_run_id, task_id,
          task_json, status, admitted_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
        task.tenantId,
        task.userId,
        task.parentRunId,
        task.taskId,
        taskJson,
        this.now(),
      );
      return true;
    });
  }

  /**
   * Readback is restricted to the controller's trusted partition.
   * Pending is not evidence that execution has started.
   */
  readStatus(
    parentRunId: string,
    taskId: string,
  ): PendingBrowserJob | null {
    const row = this.sql.rows(
      `SELECT task_json, status, admitted_at
       FROM browser_pending_jobs
       WHERE tenant_id = ?
         AND user_id = ?
         AND parent_run_id = ?
         AND task_id = ?`,
      this.owner.tenantId,
      this.owner.userId,
      parentRunId,
      taskId,
    )[0];

    if (!row) return null;

    if (
      row.status !== "pending" ||
      typeof row.task_json !== "string" ||
      typeof row.admitted_at !== "string"
    ) {
      throw new Error("Invalid persisted browser job");
    }

    const task = browserTaskSchema.parse(
      JSON.parse(row.task_json),
    );

    this.assertOwner(task);

    if (
      task.parentRunId !== parentRunId ||
      task.taskId !== taskId
    ) {
      throw new Error("Invalid persisted browser job identity");
    }

    return {
      task,
      status: "pending",
      admittedAt: row.admitted_at,
    };
  }

  private assertOwner(task: BrowserTask): void {
    if (
      task.tenantId !== this.owner.tenantId ||
      task.userId !== this.owner.userId
    ) {
      throw new Error("Browser task belongs to another owner");
    }
  }
}
