import { THINKING_LEVELS, type EffortResolution, type ThinkingLevel } from "../../contracts/src/thinking-budget.js";

// Deterministic effort policy (ER02) over the ER01 five-level budget. The
// Round 4 delta has no T2 body section (AUDIT.md headline finding), so this
// policy is designed here from what the delta does state:
// - base budgets per work class: the §5 scenario "Effort" rows (setup and
//   deterministic collection Low; irregular-input interpretation and notices
//   Medium; study production, exam revision, assignments, presentations and
//   coding High; transcription takes no reasoning budget);
// - escalation from observed evidence only (§0.2 law 2): hard work, repeated
//   failure, conflicting evidence and high stakes (§0.1 "difficulty/stakes")
//   each raise one level, capped at Max (§5: "XHigh where evidence conflicts
//   or repeated failures occur", "XHigh/Max on hard or repeatedly failing");
// - the flash-tier Max rule (§7.2 ER02, §8 acceptance): hard work on a
//   flash-tier model is refused unless it runs at Max.
// The signals come from intake classification and the runtime's own records
// (attempt counts, verifier conflicts); nothing a model says about itself is
// an input, so a model cannot grant itself a higher budget (§0.2). A low
// remaining daily budget never lowers the required level (§5.7: optional
// refinements are deferred instead).

export const WORK_CLASS_BASE = {
  setup: "low", "deterministic-collection": "low",
  "input-interpretation": "medium", notice: "medium",
  "study-production": "high", "exam-revision": "high", assignment: "high", presentation: "high", coding: "high",
  transcription: "none",
} as const satisfies Record<string, ThinkingLevel | "none">;
export type WorkClass = keyof typeof WORK_CLASS_BASE;
export type EffortLevel = ThinkingLevel | "none";

export interface StageEffortSignals {
  workClass: WorkClass;
  difficulty: "normal" | "hard"; // from task intake classification
  stakes: "normal" | "high";
  failedAttempts: number; // the runtime's count of failed attempts of this stage
  evidenceConflict: boolean; // reported by verification, not by the producer
}

export type EscalationReason = "hard-work" | "repeated-failure" | "evidence-conflict" | "high-stakes";
export interface EffortPlan {
  level: EffortLevel;
  base: EffortLevel;
  hard: boolean;
  escalations: readonly { reason: EscalationReason; from: ThinkingLevel; to: ThinkingLevel }[];
}

const REPEATED = 2;
const rank = (l: EffortLevel) => (l === "none" ? -1 : THINKING_LEVELS.indexOf(l));

// Hard-work classification: declared hard at intake, or failing repeatedly.
export const isHardWork = (s: StageEffortSignals): boolean => s.difficulty === "hard" || s.failedAttempts >= REPEATED;

export function planEffort(signals: StageEffortSignals): EffortPlan {
  const base = WORK_CLASS_BASE[signals.workClass];
  if (base === "none") return { level: "none", base, hard: false, escalations: [] };
  const hard = isHardWork(signals);
  const reasons: EscalationReason[] = [];
  if (hard) reasons.push("hard-work");
  if (signals.failedAttempts >= REPEATED) reasons.push("repeated-failure");
  if (signals.evidenceConflict) reasons.push("evidence-conflict");
  if (signals.stakes === "high") reasons.push("high-stakes");
  let level: ThinkingLevel = base;
  const escalations: EffortPlan["escalations"][number][] = [];
  for (const reason of reasons) {
    const to: ThinkingLevel = THINKING_LEVELS[Math.min(rank(level) + 1, THINKING_LEVELS.length - 1)]!;
    if (to === level) break;
    escalations.push({ reason, from: level, to });
    level = to;
  }
  return { level, base, hard, escalations };
}

export type EffortAdmission = { admitted: true } | { admitted: false; reason: string };

// Admission of one dispatch: the route's ER01 resolution must deliver at
// least the planned level, and hard work on a flash-tier model must run at Max.
export function admitEffort(plan: EffortPlan, dispatch: { modelTier: "flash" | "standard"; resolution: EffortResolution }): EffortAdmission {
  if (plan.level === "none") return { admitted: true };
  const r = dispatch.resolution;
  if (r.status !== "resolved") return { admitted: false, reason: "the route cannot deliver the planned level" };
  if (plan.hard && dispatch.modelTier === "flash" && r.effective !== "max")
    return { admitted: false, reason: "hard work on a flash-tier model must run at max" };
  if (rank(r.effective) < rank(plan.level)) return { admitted: false, reason: `the route delivers ${r.effective}, below the planned ${plan.level}` };
  return { admitted: true };
}
