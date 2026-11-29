import type { CalendarEventData } from "./digest.js";
import type { LearnerEntryData } from "./learner-memory.js";
import type { Decision } from "./model.js";

// Personalized study plan (SK06): what to study, in what order. Decided over
// three inputs only: SK05 per-topic results, GW05 calendar deadlines and the
// learner's confirmed MY01 entries. The plan reads memory; it writes nothing
// into it. With no SK05 results yet the plan runs on deadlines and syllabus
// order and says so on its face.

export interface StudyCandidate { id: string; topic: string; courseKey: string; syllabusOrder: number }
export type StudyDeadline = Pick<CalendarEventData, "courseKey" | "eventKey" | "status" | "date">;
export type StudyMemoryEntry = Pick<LearnerEntryData, "statement" | "lifecycle" | "scope">;

export interface TopicMastery {
  topic: string; attempts: number; correct: number; incorrect: number; skipped: number;
  accuracy: number | null; // correct / (correct + incorrect); null when nothing was answered
  lastAnsweredAt: string;
}

export interface StudyPlanStep {
  candidateId: string; topic: string; courseKey: string;
  decision: Decision | null; // null for the last remaining candidate, which needs no decision
}

export interface StudyPlan {
  status: "decided" | "user_choice_required";
  reason: "decider_unavailable" | "invalid_choice" | null;
  basis: "mastery+deadlines+memory" | "deadlines+syllabus-order";
  notice: string | null;
  order: readonly StudyPlanStep[];
  remaining: readonly StudyCandidate[]; // left for the user when the Decider fell closed
}
