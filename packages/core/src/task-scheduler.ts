import { assertTaskEnvelope, type TaskEnvelope, type TaskState } from "../../contracts/src/task-envelope.js";

// Task DAG scheduler (OR02). Ready stages are the ones whose
// dependencies have succeeded. A failure stays on that stage; it does
// not fail a sibling. The Durable Object stores the checkpoint.

export interface TaskCheckpoint {
  taskId: string;
  stages: Readonly<Record<string, TaskState>>;
}

export interface ScheduleView {
  ready: readonly string[];
  resume: readonly string[];
  blocked: readonly string[];
  isolatedFailures: readonly string[];
}

export function checkpointFromEnvelope(envelope: TaskEnvelope): TaskCheckpoint {
  assertTaskEnvelope(envelope);
  return {
    taskId: envelope.taskId,
    stages: Object.fromEntries(envelope.stages.map(stage => [stage.stageId, stage.state])),
  };
}

export function scheduleTask(envelope: TaskEnvelope, checkpoint: TaskCheckpoint): ScheduleView {
  assertTaskEnvelope(envelope);
  if (checkpoint.taskId !== envelope.taskId) throw new Error("checkpoint is for another task");
  const ids = envelope.stages.map(stage => stage.stageId);
  if (ids.some(id => checkpoint.stages[id] === undefined)) throw new Error("checkpoint is missing a stage");
  const ready: string[] = [];
  const resume: string[] = [];
  const blocked: string[] = [];
  const isolatedFailures: string[] = [];
  for (const stage of envelope.stages) {
    const own = checkpoint.stages[stage.stageId]!;
    if (own === "failed") {
      isolatedFailures.push(stage.stageId);
      continue;
    }
    if (own === "succeeded" || own === "waiting-for-human") continue;
    const depsOk = stage.dependsOn.every(dep => checkpoint.stages[dep] === "succeeded");
    if (!depsOk) {
      blocked.push(stage.stageId);
      continue;
    }
    if (own === "running") resume.push(stage.stageId);
    else ready.push(stage.stageId);
  }
  return { ready, resume, blocked, isolatedFailures };
}

export function recordStageOutcome(
  envelope: TaskEnvelope,
  checkpoint: TaskCheckpoint,
  stageId: string,
  outcome: "succeeded" | "failed",
): TaskCheckpoint {
  const current = checkpoint.stages[stageId];
  if (current === undefined) throw new Error("checkpoint is missing a stage");
  if (current === outcome) return checkpoint;
  const view = scheduleTask(envelope, checkpoint);
  if (!view.ready.includes(stageId) && !view.resume.includes(stageId)) throw new Error("that stage is not scheduled");
  return { taskId: checkpoint.taskId, stages: { ...checkpoint.stages, [stageId]: outcome } };
}
