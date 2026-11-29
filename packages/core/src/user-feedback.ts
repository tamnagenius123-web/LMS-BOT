import type { UserFeedback } from "../../contracts/src/user-feedback.js";

// TF02 feedback validation + operator-view masking. Free text is
// stored but masked by default in operator views. The masking below
// is a provisional demonstrator, not a complete privacy filter —
// SPLIT-REQUIRED: a policy-approved masking detector lands before
// operator exposure.

export function assertUserFeedback(f: UserFeedback): void {
  if (!f.tenantId || !f.feedbackId || !f.resultId || !Number.isInteger(f.rating) || f.rating < 1 || f.rating > 5)
    throw new Error("invalid feedback identity or rating");
  if (!f.runContext.runId || !f.runContext.taskType || !f.runContext.inputFormat)
    throw new Error("run context is incomplete");
  if (f.freeText !== null && f.freeText.length > 10000) throw new Error("feedback text exceeds limit");
}
export function maskFeedbackText(text: string): string {
  // SPEC-UNDECIDED: masking detector and supported identifier patterns require a policy source.
  return text.replace(/\b\d{8,}\b/g, "[masked]");
}
