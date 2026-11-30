import assert from "node:assert/strict";
import test from "node:test";
import { resolveEffort } from "../packages/contracts/src/thinking-budget.js";
import { admitEffort, planEffort, type StageEffortSignals } from "../packages/core/src/effort-policy.js";

// ER02 — deterministic effort policy over ER01 levels.
const s = (over: Partial<StageEffortSignals> = {}): StageEffortSignals =>
  ({ workClass: "assignment", difficulty: "normal", stakes: "normal", failedAttempts: 0, evidenceConflict: false, ...over });

test("base budgets follow the work class", () => {
  const base = (workClass: StageEffortSignals["workClass"]) => planEffort(s({ workClass })).level;
  assert.deepEqual(["setup", "deterministic-collection", "input-interpretation", "notice", "study-production", "exam-revision", "assignment", "presentation", "coding"]
    .map(c => base(c as StageEffortSignals["workClass"])), ["low", "low", "medium", "medium", "high", "high", "high", "high", "high"]);
  assert.equal(planEffort(s({ workClass: "transcription", difficulty: "hard", failedAttempts: 5 })).level, "none");
});

test("each observed signal escalates one level, capped at max, and every step is recorded", () => {
  assert.deepEqual(planEffort(s({ evidenceConflict: true })), { level: "xhigh", base: "high", hard: false,
    escalations: [{ reason: "evidence-conflict", from: "high", to: "xhigh" }] });
  const failing = planEffort(s({ failedAttempts: 2 }));
  assert.equal(failing.hard, true, "a repeatedly failing stage is hard work");
  assert.deepEqual(failing.escalations.map(e => e.reason), ["hard-work", "repeated-failure"]);
  assert.equal(failing.level, "max");
  assert.equal(planEffort(s({ failedAttempts: 1 })).level, "high", "one failure is not a pattern");
  assert.equal(planEffort(s({ difficulty: "hard", stakes: "high", evidenceConflict: true, failedAttempts: 3 })).level, "max");
  assert.deepEqual(planEffort(s({ workClass: "notice", stakes: "high" })).escalations, [{ reason: "high-stakes", from: "medium", to: "high" }]);
});

test("the flash-tier Max rule: hard work on a flash model is refused unless it runs at max", () => {
  const hard = planEffort(s({ difficulty: "hard" }));
  assert.equal(hard.level, "xhigh");
  const flashHigh = resolveEffort("high", { kind: "effort-enum", parameter: "reasoning.effort", supported: ["low", "medium", "high"] });
  assert.deepEqual(admitEffort(hard, { modelTier: "flash", resolution: flashHigh }), { admitted: false, reason: "hard work on a flash-tier model must run at max" });
  const flashMax = resolveEffort("max", { kind: "budget-tokens", parameter: "thinking.budget_tokens", maxTokens: 200_000 });
  assert.deepEqual(admitEffort(hard, { modelTier: "flash", resolution: flashMax }), { admitted: true });
  assert.deepEqual(admitEffort(planEffort(s()), { modelTier: "flash", resolution: flashHigh }), { admitted: true });
});

test("a route that delivers less than the planned level is refused rather than silently under-thinking", () => {
  const plan = planEffort(s({ evidenceConflict: true }));
  const capped = resolveEffort("xhigh", { kind: "effort-enum", parameter: "reasoning.effort", supported: ["low", "medium", "high"] });
  assert.deepEqual(admitEffort(plan, { modelTier: "standard", resolution: capped }), { admitted: false, reason: "the route delivers high, below the planned xhigh" });
  assert.deepEqual(admitEffort(plan, { modelTier: "standard", resolution: resolveEffort("xhigh", { kind: "none" }) }),
    { admitted: false, reason: "the route delivers none, below the planned xhigh" });
  assert.deepEqual(admitEffort(planEffort(s({ workClass: "transcription" })), { modelTier: "standard", resolution: resolveEffort("low", { kind: "none" }) }), { admitted: true });
});
