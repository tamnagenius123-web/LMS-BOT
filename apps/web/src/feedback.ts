import {
  isFeedbackControl, isFeedbackSignal, maxFeedbackCount, orderFeedbackCounts,
  type FeedbackCount, type FeedbackExposure, type FeedbackSummary,
} from "../../../packages/contracts/src/feedback.js";

/** One in-memory accumulator. Callers pass named control actions, never DOM events. */
export class FeedbackInteraction {
  private readonly counts = new Map<string, FeedbackCount>();
  constructor(private exposure: FeedbackExposure | null) {}

  observe(surface: string, control: unknown, signal: unknown): void {
    const exposure = this.exposure;
    if (!exposure || surface !== exposure.surface || !isFeedbackControl(exposure.surface, control)
        || !isFeedbackSignal(signal)) return;
    const key = control + "/" + signal;
    const item = this.counts.get(key);
    if (item) item.count = Math.min(maxFeedbackCount, item.count + 1);
    else this.counts.set(key, { control, signal, count: 1 });
  }

  finish(): FeedbackSummary | null {
    const summary = this.exposure && this.counts.size ? {
      version: 1 as const, exposureId: this.exposure.id,
      counts: Array.from(this.counts.values()).sort(orderFeedbackCounts),
    } : null;
    this.discard();
    return summary;
  }
  discard(): void {
    this.exposure = null;
    this.counts.clear();
  }
}
