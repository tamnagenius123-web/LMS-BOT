import type { CalendarEventData } from "./digest.js";
import type { LearnerEntryData } from "./learner-memory.js";
import type { Decision } from "./model.js";

// Personalized study plan (SK06): what to study, in what order. Decided over
// three inputs only: SK05 per-topic results, GW05 calendar deadlines and the
// learner's confirmed MY01 entries. The plan reads memory; it writes nothing
// into it. With no SK05 results yet the plan runs on deadlines and syllabus
// order and says so on its face.

/** The source a study action stands on (SK06.1): the student's own study page, by its exact revision. */
export interface StudyEvidence { artifactId: string; revisionId: string; title: string; weekKey: string }
export interface StudyCandidate { id: string; topic: string; courseKey: string; syllabusOrder: number; evidence?: StudyEvidence }
export type StudyDeadline = Pick<CalendarEventData, "courseKey" | "eventKey" | "status" | "date">;
export type StudyMemoryEntry = Pick<LearnerEntryData, "statement" | "lifecycle" | "scope">;

export interface TopicMastery {
  topic: string; attempts: number; correct: number; incorrect: number; skipped: number;
  accuracy: number | null; // correct / (correct + incorrect); null when nothing was answered
  lastAnsweredAt: string;
}

/** The deadline shown with an action: the nearest upcoming confirmed one, else the nearest upcoming candidate
 *  (a proposed event the student has not confirmed), labelled as such. A past deadline is never attached. */
export interface StudyActionDeadline { date: string; eventKey: string; status: "confirmed" | "candidate" }
export interface StudyPlanEntry extends StudyCandidate { deadline: StudyActionDeadline | null }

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
  remaining: readonly StudyPlanEntry[]; // left for the user when the Decider fell closed
  /** "unknown" when the calendar read was stale or incomplete: no deadline is shown or used for ordering (SK06.1). */
  deadlines: "known" | "unknown";
  /** Always null from planStudy: no availability is assumed; the student picks a time box (SK06.1). */
  timeBox: { minutes: number } | null;
}
