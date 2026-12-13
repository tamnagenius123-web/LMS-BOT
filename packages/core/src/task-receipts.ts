// Task receipts (OR04). Every finished stage leaves a receipt.
// Progress is the count so far. The final receipt is the sum.

export type StageOutcome = "succeeded" | "failed";

export interface StageReceipt {
  stageId: string;
  startedAt: string;
  finishedAt: string;
  intervention: "none" | "human";
  costUSD: number;
  outcome: StageOutcome;
}

export interface TaskProgress {
  taskId: string;
  total: number;
  receipts: readonly StageReceipt[];
}

export interface TaskReceipt {
  taskId: string;
  completed: number;
  total: number;
  outcome: "succeeded" | "failed" | "incomplete";
  costUSD: number;
  receipts: readonly StageReceipt[];
}

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function instant(value: string, label: string): number {
  if (!STAMP.test(value) || Number.isNaN(Date.parse(value))) throw new Error(`${label} must be an ISO time with offset`);
  return Date.parse(value);
}

export function openTaskProgress(taskId: string, total: number): TaskProgress {
  if (!taskId.trim() || !Number.isInteger(total) || total < 1) throw new Error("a task receipt needs a task and at least one stage");
  return { taskId, total, receipts: [] };
}

export function recordStageReceipt(progress: TaskProgress, receipt: StageReceipt): TaskProgress {
  if (!receipt.stageId.trim()) throw new Error("a stage receipt needs a stage");
  if (receipt.intervention !== "none" && receipt.intervention !== "human") throw new Error("unknown intervention");
  if (receipt.outcome !== "succeeded" && receipt.outcome !== "failed") throw new Error("unknown stage outcome");
  if (!Number.isFinite(receipt.costUSD) || receipt.costUSD < 0) throw new Error("stage cost must be zero or more");
  if (instant(receipt.finishedAt, "finishedAt") < instant(receipt.startedAt, "startedAt")) {
    throw new Error("a stage cannot finish before it starts");
  }
  const prior = progress.receipts.find(row => row.stageId === receipt.stageId);
  if (prior) {
    if (prior.outcome !== receipt.outcome || prior.costUSD !== receipt.costUSD) {
      throw new Error("stage receipt conflicts with the recorded outcome");
    }
    return progress;
  }
  if (progress.receipts.length >= progress.total) throw new Error("every stage already has a receipt");
  return { ...progress, receipts: [...progress.receipts, receipt] };
}

export function finalTaskReceipt(progress: TaskProgress): TaskReceipt {
  const completed = progress.receipts.length;
  const failed = progress.receipts.some(receipt => receipt.outcome === "failed");
  const outcome = failed ? "failed" : completed === progress.total ? "succeeded" : "incomplete";
  const costUSD = progress.receipts.reduce((sum, receipt) => sum + receipt.costUSD, 0);
  return {
    taskId: progress.taskId,
    completed,
    total: progress.total,
    outcome,
    costUSD,
    receipts: progress.receipts,
  };
}
