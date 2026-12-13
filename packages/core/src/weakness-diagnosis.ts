import { scorableResponses, type ExamItem, type ItemFeedback, type ItemObservation, type QuizDiagnosis, type QuizResponse,
  type TopicHypothesis } from "../../contracts/src/exam-prep.js";

// SK07.1 (memo SK07.D1, DiagnosticEvidenceGate): a deterministic, provisional diagnosis of the student's own stored
// quiz responses. A wrong answer can be an item defect, a typo, a hint effect or an isolated error, so:
// - only responses to an item still validated at the revision answered count (stale or invalid items are excluded);
// - only the first response per item is scored (a later retry is not a fresh, unaided observation);
// - one response supports only "review this item"; a skipped item is only an unanswered prompt, never evidence;
// - a hinted wrong answer stays item-level;
// - a topic hypothesis needs unhinted wrong answers in at least TOPIC_HYPOTHESIS_MIN_INDEPENDENT_QUIZZES distinct
//   quizzes (several near-identical items in one quiz are one observation), names its observations and shows its
//   uncertainty, threshold included; no responses means no diagnosis.
// Nothing here calls a model or proposes or writes learner memory (a durable claim follows propose→confirm elsewhere).

/** Calibration experiment SK07-C1: how many distinct quizzes with an unhinted wrong answer on a topic make a
 *  provisional hypothesis. A product threshold under review, not a scientific constant; it is shown to the student. */
export const TOPIC_HYPOTHESIS_MIN_INDEPENDENT_QUIZZES = 2;

const KIND = { incorrect: "wrong", correct: "correct", skipped: "skipped" } as const;

export function diagnoseResponses(responses: readonly QuizResponse[], items: readonly ExamItem[]): QuizDiagnosis {
  if (!responses.length) return { status: "no_responses" };
  const scorable = new Set(scorableResponses(responses.map(r => r.entry), items));
  const firsts = new Map<string, ItemObservation>();
  let excluded = 0;
  for (const { quizId, entry } of responses) {
    if (!scorable.has(entry)) { excluded++; continue; }
    const key = quizId + "\u0000" + entry.itemId;
    if (firsts.has(key)) continue;
    firsts.set(key, { quizId, itemId: entry.itemId, itemRevision: entry.itemRevision, topic: entry.topic,
      kind: KIND[entry.outcome], hinted: entry.hintShown, answeredAt: entry.answeredAt });
  }
  const observations = [...firsts.values()];
  const feedback: ItemFeedback[] = observations.filter(o => o.kind !== "correct").map(o => ({ quizId: o.quizId, itemId: o.itemId,
    topic: o.topic, feedback: o.kind === "skipped" ? "unanswered" : "review_item", observation: o }));
  const hypotheses: TopicHypothesis[] = [];
  for (const topic of [...new Set(observations.map(o => o.topic))]) {
    const onTopic = observations.filter(o => o.topic === topic);
    const unhintedWrongQuizzes = new Set(onTopic.filter(o => o.kind === "wrong" && !o.hinted).map(o => o.quizId)).size;
    if (unhintedWrongQuizzes < TOPIC_HYPOTHESIS_MIN_INDEPENDENT_QUIZZES) continue;
    hypotheses.push({ topic, status: "provisional", observations: onTopic.filter(o => o.kind === "wrong"),
      basis: { unhintedWrongQuizzes, hintedWrong: onTopic.filter(o => o.kind === "wrong" && o.hinted).length,
        skipped: onTopic.filter(o => o.kind === "skipped").length, correct: onTopic.filter(o => o.kind === "correct").length },
      uncertainty: `잠정 · 서로 다른 퀴즈 ${unhintedWrongQuizzes}개에서 힌트 없이 틀림 · 기준 ${TOPIC_HYPOTHESIS_MIN_INDEPENDENT_QUIZZES}개 (보정 실험)` });
  }
  return { status: "ok", items: feedback, hypotheses, excluded };
}
