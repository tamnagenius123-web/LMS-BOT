import { isFeedbackSurface, type FeedbackExposure } from "../../../packages/contracts/src/feedback.js";
import { FeedbackInteraction } from "./feedback.js";

export type FeedbackRequest = (payload: object) => Promise<unknown>;

// Only an affirmative preference enables exposure requests. Changing view or
// preference invalidates outstanding responses before they can start capture.
export class FeedbackSession {
  private interaction: FeedbackInteraction | null = null;
  private generation = 0;
  private collecting = false;
  constructor(private readonly request: FeedbackRequest) {}

  enable(approved: boolean): void {
    this.collecting = approved;
    this.generation++;
    this.interaction?.discard();
    this.interaction = null;
  }

  async enter(surface: string): Promise<boolean> {
    this.leave();
    if (!this.collecting || !isFeedbackSurface(surface)) return false;
    const generation = this.generation;
    const result = await this.request({ kind: "exposure", surface }).catch(() => null);
    if (generation !== this.generation || !result || typeof result !== "object" ||
        !("surface" in result) || result.surface !== surface || !("id" in result) ||
        typeof result.id !== "string" || !/^[a-f0-9-]{36}$/i.test(result.id)) return false;
    const exposure: FeedbackExposure = { surface, id: result.id };
    this.interaction = new FeedbackInteraction(exposure);
    return true;
  }

  observe(surface: string, control: string, signal: string): void {
    this.interaction?.observe(surface, control, signal);
  }

  leave(): void {
    this.generation++;
    const summary = this.interaction?.finish();
    this.interaction = null;
    if (summary) void this.request({ kind: "summary", summary }).catch(() => {});
  }
}
