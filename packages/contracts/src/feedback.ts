// An exposure is issued by the application for one feature interaction. The
// client's only free-form identifier is that opaque, server-checked UUID.
export const feedbackControls = {
  study: ["read-mark", "source", "page"],
  schedule: ["source", "page", "refresh"],
} as const;
export type FeedbackSurface = keyof typeof feedbackControls;
export type FeedbackControl = typeof feedbackControls[FeedbackSurface][number];
export const feedbackSignals = ["activate", "undo", "backtrack"] as const;
export type FeedbackSignal = typeof feedbackSignals[number];
export const maxFeedbackCount = 255;
export interface FeedbackExposure { id: string; surface: FeedbackSurface }
export interface FeedbackCount { control: FeedbackControl; signal: FeedbackSignal; count: number }
export interface FeedbackSummary { version: 1; exposureId: string; counts: FeedbackCount[] }

export function isFeedbackSurface(value: unknown): value is FeedbackSurface {
  return value === "study" || value === "schedule";
}
export function isFeedbackControl(surface: FeedbackSurface, control: unknown): control is FeedbackControl {
  return feedbackControls[surface].some(value => value === control);
}
export function isFeedbackSignal(value: unknown): value is FeedbackSignal {
  return feedbackSignals.some(signal => signal === value);
}
export function orderFeedbackCounts(a: FeedbackCount, b: FeedbackCount): number {
  return a.control.localeCompare(b.control, "en") || a.signal.localeCompare(b.signal, "en");
}
