import { scorableResponses, type ExamItem, type ResponseLogEntry } from "../../contracts/src/exam-prep.js";
import type { DecisionPort, Json } from "../../contracts/src/model.js";
import type {
  StudyCandidate, StudyDeadline, StudyMemoryEntry, StudyPlan, StudyPlanStep, TopicMastery,
} from "../../contracts/src/study-plan.js";
import { decide } from "./decider.js";

// Unit SK06, study-plan recommendation (contract: contracts/study-plan.ts).
// The Decider (C1 facade) picks the next topic one step at a time from the
// remaining candidates; any step that falls closed stops the plan and hands
// the rest to the user. Candidates are offered in a baseline order (nearest
// upcoming confirmed deadline, then syllabus order) so the user-facing list
// is sensible even without a decision. Only confirmed memory entries are
// shown to the Decider; proposed or contested ones are not facts yet.

/** Mastery per topic from scorable responses only: an answer to a rejected or replaced item is not evidence (SK05.1). */
export function topicMastery(logs: readonly ResponseLogEntry[], items: readonly ExamItem[]): TopicMastery[] {
  const by = new Map<string, TopicMastery>();
  for (const l of scorableResponses(logs, items)) {
    const m = by.get(l.topic) ?? { topic: l.topic, attempts: 0, correct: 0, incorrect: 0, skipped: 0, accuracy: null, lastAnsweredAt: l.answeredAt };
    m.attempts++;
    m[l.outcome]++;
    if (Date.parse(l.answeredAt) > Date.parse(m.lastAnsweredAt)) m.lastAnsweredAt = l.answeredAt;
    by.set(l.topic, m);
  }
  return [...by.values()].map(m => ({ ...m, accuracy: m.correct + m.incorrect ? m.correct / (m.correct + m.incorrect) : null }));
}

export interface PlanStudyInput {
  tenantId: string; runId: string; today: string; // YYYY-MM-DD, the learner's local date
  candidates: readonly StudyCandidate[];
  logs: readonly ResponseLogEntry[];
  items: readonly ExamItem[];
  deadlines: readonly StudyDeadline[];
  memory: readonly StudyMemoryEntry[];
}

export async function planStudy(input: PlanStudyInput, opts: { port: DecisionPort | null }): Promise<StudyPlan> {
  const mastery = new Map(topicMastery(input.logs, input.items).map(m => [m.topic, m]));
  const next = (courseKey: string) => input.deadlines
    .filter(d => d.courseKey === courseKey && d.status === "confirmed" && d.date !== null && d.date >= input.today)
    .sort((a, b) => a.date!.localeCompare(b.date!))[0] ?? null;
  const signals = input.candidates.map(c => {
    const d = next(c.courseKey);
    const m = mastery.get(c.topic);
    return { ...c, mastery: m ? { attempts: m.attempts, correct: m.correct, incorrect: m.incorrect, skipped: m.skipped, accuracy: m.accuracy, lastAnsweredAt: m.lastAnsweredAt } : null,
      nextDeadline: d ? { date: d.date!, eventKey: d.eventKey } : null };
  }).sort((a, b) => (a.nextDeadline?.date ?? "9999").localeCompare(b.nextDeadline?.date ?? "9999")
    || a.syllabusOrder - b.syllabusOrder || a.id.localeCompare(b.id));
  const confirmedMemory = input.memory.filter(e => e.lifecycle === "confirmed").map(e => ({ statement: e.statement, scope: e.scope }));
  const hasResults = signals.some(s => s.mastery);
  const basis: StudyPlan["basis"] = hasResults ? "mastery+deadlines+memory" : "deadlines+syllabus-order";
  const notice = hasResults ? null : "There are no exam-prep results yet: this plan is ordered by upcoming deadlines and syllabus order only.";
  const order: StudyPlanStep[] = [];
  let remaining = signals;
  const done = (status: StudyPlan["status"], reason: StudyPlan["reason"]): StudyPlan => ({ status, reason, basis, notice, order,
    remaining: remaining.map(({ id, topic, courseKey, syllabusOrder }) => ({ id, topic, courseKey, syllabusOrder })) });
  for (let step = 0; remaining.length > 1; step++) {
    const outcome = await decide({
      tenantId: input.tenantId, requestId: `${input.runId}/plan-${step}`,
      state: { today: input.today, basis, candidates: remaining, confirmedMemory, alreadyPlanned: order.map(o => o.candidateId) } as unknown as Json,
      question: "Which topic should the learner study next?",
      choices: remaining.map(c => ({ id: c.id, description: `${c.topic} (${c.courseKey})` })),
    }, { port: opts.port, allowedChoiceIds: remaining.map(c => c.id) });
    if (outcome.status !== "decided") return done("user_choice_required", outcome.reason);
    const chosen = remaining.find(c => c.id === outcome.decision.choiceId)!;
    order.push({ candidateId: chosen.id, topic: chosen.topic, courseKey: chosen.courseKey, decision: outcome.decision });
    remaining = remaining.filter(c => c !== chosen);
  }
  for (const last of remaining) order.push({ candidateId: last.id, topic: last.topic, courseKey: last.courseKey, decision: null });
  remaining = [];
  return done("decided", null);
}
