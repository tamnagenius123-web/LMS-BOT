import type { DraftSnapshot, ReviewedHumanizedDraft } from "../../contracts/src/humanized-draft.js";
import type { SpeechStyleProfile } from "../../contracts/src/speech-style-profile.js";
import { humanizeDraft } from "./humanizer.js";

// Humanizer stage (HZ03). Study-page and professor-email generators stay
// the producers. This stage only adds a review of a separate revision.

export type HumanizerFlow = "study-page" | "professor-email";

export interface HumanizerStageResult<T> {
  flow: HumanizerFlow;
  generated: T;
  humanized: ReviewedHumanizedDraft;
}

export function consumeHumanizerStage<T>(
  flow: HumanizerFlow,
  generated: T,
  source: DraftSnapshot,
  profile: SpeechStyleProfile,
): HumanizerStageResult<T> {
  return { flow, generated, humanized: humanizeDraft(source, profile) };
}
