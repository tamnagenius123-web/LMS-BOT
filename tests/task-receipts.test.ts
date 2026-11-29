import assert from "node:assert/strict";
import test from "node:test";
import { finalTaskReceipt, openTaskProgress, recordStageReceipt, type StageReceipt } from "../packages/core/src/task-receipts.js";

const receipt = (stageId: string, outcome: StageReceipt["outcome"], costUSD: number): StageReceipt => ({
  stageId, startedAt: "2026-11-30T00:00:00Z", finishedAt: "2026-11-30T00:01:00Z",
  intervention: stageId === "review" ? "human" : "none", costUSD, outcome,
});

test("progress grows by stage and the final receipt sums cost", () => {
  const opened = openTaskProgress("task-1", 2);
  const midway = recordStageReceipt(opened, receipt("collect", "succeeded", 0.02));
  assert.equal(finalTaskReceipt(midway).outcome, "incomplete");
  assert.equal(finalTaskReceipt(midway).completed, 1);
  const done = recordStageReceipt(midway, receipt("draft", "succeeded", 0.05));
  const final = finalTaskReceipt(done);
  assert.equal(final.outcome, "succeeded");
  assert.equal(final.costUSD, 0.07);
  assert.equal(recordStageReceipt(done, receipt("draft", "succeeded", 0.05)), done);
});

test("a failure stays on the receipt, and a conflicting outcome is refused", () => {
  const progress = recordStageReceipt(openTaskProgress("task-1", 2), receipt("collect", "failed", 0.01));
  assert.equal(finalTaskReceipt(progress).outcome, "failed");
  assert.throws(() => recordStageReceipt(progress, receipt("collect", "succeeded", 0.01)), /conflicts/);
  assert.throws(() => recordStageReceipt(progress, { ...receipt("notes", "succeeded", -1) }), /cost/);
});
