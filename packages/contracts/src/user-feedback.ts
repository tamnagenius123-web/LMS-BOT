import { DOCUMENT_FILE_TYPES } from "./document-parse.js";

// User feedback collection contracts (TF02; docs/design/STUDENT_SKILL_LISTUP.md
// section 6.2). Explicit feedback on one task run: a thumbs rating with
// reason codes, optional free text with the purpose it was for, or a bug
// report. Run context (run id, task type, route/model, input format) is
// attached from the recorded run, never from the client, and the raw task
// input is never attached (`rawInputIncluded` is structurally false).
// Retention, reset and single-event delete follow FB02.

export const FEEDBACK_RATINGS = ["up", "down"] as const;
export type FeedbackRating = typeof FEEDBACK_RATINGS[number];
// 부정확 / 형식 / 길이 / 기타
export const FEEDBACK_REASONS = ["inaccurate", "format", "length", "other"] as const;
export type FeedbackReason = typeof FEEDBACK_REASONS[number];
// 과제 제출용 / 시험 공부용 / 발표용
export const FEEDBACK_PURPOSES = ["assignment", "exam-study", "presentation"] as const;
export type FeedbackPurpose = typeof FEEDBACK_PURPOSES[number];
// The format of the run's input, never its content.
export const FEEDBACK_INPUT_FORMATS = [...DOCUMENT_FILE_TYPES, "text", "audio", "video", "url", "none"] as const;
export type FeedbackInputFormat = typeof FEEDBACK_INPUT_FORMATS[number];

export interface FeedbackRunContext {
  readonly runId: string; readonly taskType: string; readonly route: string | null;
  readonly model: string | null; readonly inputFormat: FeedbackInputFormat;
}
export interface UserFeedback {
  readonly kind: "rating"; readonly feedbackId: string;
  readonly rating: FeedbackRating; readonly reasons: readonly FeedbackReason[];
  readonly freeText: string | null; readonly purposeContext: FeedbackPurpose | null;
  readonly runContext: FeedbackRunContext; readonly createdAt: string;
}
export interface BugReport {
  readonly kind: "bug"; readonly feedbackId: string; readonly description: string;
  readonly runContext: FeedbackRunContext; readonly rawInputIncluded: false; readonly createdAt: string;
}
export type ExplicitFeedbackRecord = UserFeedback | BugReport;
