import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { TaskEnvelope, TaskStage } from "../packages/contracts/src/task-envelope.js";
import { recordStageOutcome, scheduleTask, checkpointFromEnvelope } from "../packages/core/src/task-scheduler.js";
import type { DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";

const stage = (id: string, dependsOn: readonly string[] = []): TaskStage => ({
  stageId: id, dependsOn, state: "ready", artifacts: [], deadlines: [], verification: [], humanGates: [],
});

const envelope: TaskEnvelope = {
  tenantId: "tenant-a", taskId: "task-1", state: "ready",
  stages: [stage("collect"), stage("draft", ["collect"]), stage("notes")],
};

function storage(): DoStorageLike {
  const db = new DatabaseSync(":memory:");
  return {
    sql: {
      exec(query: string, ...params: (string | number | null)[]) {
        const stmt = db.prepare(query);
        if (stmt.columns().length > 0) {
          const rows = (stmt.all(...params) as Record<string, unknown>[]).map(row => ({ ...row }));
          return { toArray: () => rows };
        }
        stmt.run(...params);
        return { toArray: () => [] };
      },
    },
    transactionSync<T>(operation: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = operation();
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

test("ready stages follow envelope order, and a failure stays on its own stage", () => {
  const checkpoint = checkpointFromEnvelope(envelope);
  assert.deepEqual(scheduleTask(envelope, checkpoint).ready, ["collect", "notes"]);
  const failed = recordStageOutcome(envelope, checkpoint, "collect", "failed");
  const view = scheduleTask(envelope, failed);
  assert.deepEqual(view.isolatedFailures, ["collect"]);
  assert.deepEqual(view.blocked, ["draft"]);
  assert.deepEqual(view.ready, ["notes"]);
  assert.equal(recordStageOutcome(envelope, failed, "collect", "failed"), failed);
  assert.throws(() => recordStageOutcome(envelope, failed, "collect", "succeeded"), /not scheduled/);
});

test("the runtime resumes from the stored checkpoint and does not restart a finished stage", () => {
  const runtime = new UserRuntimeDO({ storage: storage() });
  assert.deepEqual(runtime.schedule("tenant-a", envelope).ready, ["collect", "notes"]);
  runtime.recordStage("tenant-a", envelope, "collect", "succeeded");
  const again = runtime.schedule("tenant-a", envelope);
  assert.deepEqual(again.ready, ["draft", "notes"]);
  assert.equal(again.resume.length, 0);
  assert.throws(() => runtime.schedule("other", envelope), /crosses tenants/);
});
