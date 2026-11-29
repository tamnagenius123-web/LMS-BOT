// User feedback collection contracts (TF02, collection slice).
// Feedback attaches run context only — run ID, task type, route and
// input format — and never the raw task input (`rawInputIncluded` is
// structurally false on bug reports). Consent, retention and opt-out
// inherit FB02 rather than creating a second consent surface. The
// user/operator UI and retention integration are separate work in
// TF02's scope. SPEC-UNDECIDED: rating scale labels; reason-code
// taxonomy; free-text retention duration; purpose-context vocabulary;
// masking patterns and detector; exact operator-view permissions.

export type FeedbackRating = 1 | 2 | 3 | 4 | 5;
export type FeedbackReason = "incorrect" | "incomplete" | "irrelevant" | "unclear" | "too_slow" | "other";
export interface FeedbackRunContext {
  readonly runId: string; readonly taskType: string; readonly route: string | null; readonly inputFormat: string;
}
export interface UserFeedback {
  readonly tenantId: string; readonly feedbackId: string; readonly resultId: string;
  readonly rating: FeedbackRating; readonly reasons: readonly FeedbackReason[];
  readonly freeText: string | null; readonly purposeContext: string | null;
  readonly runContext: FeedbackRunContext; readonly consentRevision: number;
  readonly createdAt: string;
}
export interface BugReport {
  readonly tenantId: string; readonly reportId: string; readonly description: string;
  readonly runContext: FeedbackRunContext; readonly rawInputIncluded: false;
}
