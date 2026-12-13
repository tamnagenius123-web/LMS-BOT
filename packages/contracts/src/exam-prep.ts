import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { ModelResult } from "./model.js";

// Exam-prep set (SK05) generated from an SK04 study summary. Every item keeps
// the source anchors of the summary points it was built from, so a predicted
// question or flashcard still leads back to the original page or lecture
// time span. The response log is defined here (per-item outcome, topic,
// timestamp); diagnosis over the log is SK07, not this unit.

export const EXAM_ITEM_KINDS = ["flashcard", "quiz", "predicted-question"] as const;
export type ExamItemKind = (typeof EXAM_ITEM_KINDS)[number];

// SK05.1 (memo SK05.C1, ItemValidityGate): an item is answered and scored only once validated. A proposed item waits for
// review (SK05.2); a rejected one (two valid choices but one accepted, an omitted source exception) is never shown for
// an attempt and never scored as student weakness.
export const ITEM_VALIDITY = ["proposed", "validated", "rejected"] as const;
/** Why the ItemValidityGate (SK05.2) rejected an item: an anchor that does not resolve to the declared source, or that
 *  points at an older revision of it; quiz choices that are not distinct, non-empty with one correct index; an answer
 *  or accepted alternative the anchored text does not support; another choice equally supported (ambiguous); or a
 *  prompt that already contains its answer. */
export const ITEM_REJECTIONS = ["anchor_unresolved", "stale_source", "invalid_choices", "answer_unsupported",
  "alternative_unsupported", "ambiguous", "answer_in_prompt"] as const;
export type ItemRejection = (typeof ITEM_REJECTIONS)[number];
export type ItemValidity = { status: "proposed" | "validated"; reason: string | null } | { status: "rejected"; reason: ItemRejection };

/** What an item says; its revision is derived from exactly this. */
export interface ExamItemContent {
  kind: ExamItemKind;
  prompt: string;
  answer: string;
  acceptedAnswers: readonly string[]; // other answers that are also correct, kept so a right answer is not marked wrong
  choices: readonly string[] | null; // quiz only
  correctChoice: number | null; // quiz only: index into choices
  topic: string;
  anchors: readonly EvidenceRef[];
}
export interface ExamItem extends ExamItemContent {
  id: string;
  revision: string; // sha-256 of the content: a changed answer, choice or anchor is a new revision
  sourceRevision: string; // sha-256 of the anchors' artifact@revision pairs: a new source revision changes it
  validity: ItemValidity;
}

const hex = async (value: unknown) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))))]
  .map(b => b.toString(16).padStart(2, "0")).join("");
export const examItemRevision = (c: ExamItemContent) => hex(["exam-item/v1", c.kind, c.prompt, c.answer, c.acceptedAnswers, c.choices,
  c.correctChoice, c.topic, c.anchors.map(a => [a.tenantId, a.artifactId, a.revisionId, a.anchor])]);
export const sourceRevisionOf = (anchors: readonly EvidenceRef[]) =>
  hex(["exam-source/v1", [...new Set(anchors.map(a => `${a.tenantId}/${a.artifactId}@${a.revisionId}`))].sort()]);
/** A new item from its content: revisions derived, proposed until reviewed. */
export async function proposeExamItem(id: string, content: ExamItemContent): Promise<ExamItem> {
  return { id, ...content, revision: await examItemRevision(content), sourceRevision: await sourceRevisionOf(content.anchors),
    validity: { status: "proposed", reason: null } };
}

function attemptable(item: ExamItem): void {
  if (item.validity.status === "rejected") throw new Error("a rejected item cannot be attempted");
  if (item.validity.status !== "validated") throw new Error("the item is not validated yet");
}
/** The attempt-facing view: the question without its answer, correct choice, alternatives or anchors. */
export type ExamAttemptItem = Pick<ExamItem, "id" | "revision" | "sourceRevision" | "kind" | "prompt" | "choices" | "topic">;
export function toAttemptItem(item: ExamItem): ExamAttemptItem {
  attemptable(item);
  return { id: item.id, revision: item.revision, sourceRevision: item.sourceRevision, kind: item.kind, prompt: item.prompt,
    choices: item.choices, topic: item.topic };
}

export interface ExamPrepSet {
  summarySource: ArtifactRef; // the artifact the SK04 summary was made from
  language: string;
  items: readonly ExamItem[];
  receipts: readonly ModelResult["receipt"][];
}

export const RESPONSE_OUTCOMES = ["correct", "incorrect", "skipped"] as const;
/** One answer, bound to the exact item and source revision it was given against, whether a hint was shown, and the
 *  client's attempt key (a retried submission carries the same key and is admitted once). */
export interface ResponseInput {
  itemId: string; itemRevision: string; sourceRevision: string;
  outcome: (typeof RESPONSE_OUTCOMES)[number]; answeredAt: string; hintShown: boolean; attemptKey: string;
}
export interface ResponseLogEntry extends ResponseInput { topic: string; kind: ExamItemKind }

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// Admits one answer into the response log. A repeated attempt key returns the first entry for it (idempotent). The
// item must belong to the set, be validated (never rejected or merely proposed), and still be the revision and source
// revision the answer was given against; the outcome must be known, hint exposure stated and the timestamp an offset
// ISO time. Topic and kind are copied from the item, never taken from the caller.
export function admitResponse(set: ExamPrepSet, input: ResponseInput, log: readonly ResponseLogEntry[] = []): ResponseLogEntry {
  if (typeof input.attemptKey !== "string" || !input.attemptKey.trim() || input.attemptKey.length > 256) throw new Error("a response needs a client attempt key");
  const first = log.find(entry => entry.attemptKey === input.attemptKey);
  if (first) return first;
  const item = set.items.find(i => i.id === input.itemId);
  if (!item) throw new Error("the response names an item outside this set");
  attemptable(item);
  if (input.itemRevision !== item.revision) throw new Error("the response answers a stale item revision");
  if (input.sourceRevision !== item.sourceRevision) throw new Error("the response answers a stale source revision");
  if (!RESPONSE_OUTCOMES.includes(input.outcome)) throw new Error("unknown response outcome");
  if (typeof input.hintShown !== "boolean") throw new Error("a response must state hint exposure");
  if (!STAMP.test(input.answeredAt) || Number.isNaN(Date.parse(input.answeredAt))) throw new Error("answeredAt must be an ISO time with offset");
  return { itemId: item.id, itemRevision: item.revision, sourceRevision: item.sourceRevision, outcome: input.outcome,
    answeredAt: input.answeredAt, hintShown: input.hintShown, attemptKey: input.attemptKey, topic: item.topic, kind: item.kind };
}

/** The responses that may be scored: their item is known, still validated, and the revision they answered. A response
 *  to an item rejected since is dropped, so it is never counted as a student weakness. */
export function scorableResponses(responses: readonly ResponseLogEntry[], items: readonly ExamItem[]): ResponseLogEntry[] {
  return responses.filter(r => items.some(i => i.id === r.itemId && i.revision === r.itemRevision && i.validity.status === "validated"));
}

// ---------- SK05.3: an attempt on a stored quiz item, scored on the server ----------
/** What the student submits: the chosen option (null = skipped) against the exact revisions shown, never an outcome. */
export interface QuizAttemptInput {
  quizId: string; itemId: string; itemRevision: string; sourceRevision: string;
  choice: number | null; hintShown: boolean; attemptKey: string;
}
/** Shown only after the attempt: the outcome, the correct choice, the answer with its alternatives and the source. */
export interface QuizReveal {
  outcome: ResponseLogEntry["outcome"]; correctChoice: number | null; answer: string;
  acceptedAnswers: readonly string[]; anchors: readonly EvidenceRef[];
}
/** The outcome of a choice on a quiz item; null when the choice is not one of its options. */
export function scoreChoice(item: ExamItem, choice: number | null): ResponseLogEntry["outcome"] | null {
  if (choice === null) return "skipped";
  if (!item.choices || !Number.isSafeInteger(choice) || choice < 0 || choice >= item.choices.length) return null;
  return choice === item.correctChoice ? "correct" : "incorrect";
}
export const revealOf = (item: ExamItem, outcome: ResponseLogEntry["outcome"]): QuizReveal =>
  ({ outcome, correctChoice: item.correctChoice, answer: item.answer, acceptedAnswers: item.acceptedAnswers, anchors: item.anchors });

// ---------- SK07.1: a provisional, item-level diagnosis of the student's own stored quiz responses ----------
/** A stored response with the quiz it answered (independence is judged across quizzes). */
export interface QuizResponse { quizId: string; entry: ResponseLogEntry }
/** One scored response: wrong, correct or skipped, and whether a hint was shown. */
export interface ItemObservation {
  quizId: string; itemId: string; itemRevision: string; topic: string;
  kind: "wrong" | "correct" | "skipped"; hinted: boolean; answeredAt: string;
}
/** Item-level feedback only: review a wrong item, or an item left unanswered. Never a claim about the student. */
export interface ItemFeedback { quizId: string; itemId: string; topic: string; feedback: "review_item" | "unanswered"; observation: ItemObservation }
/** A provisional topic hypothesis with the observations it rests on, its counts and a visible uncertainty label. */
export interface TopicHypothesis {
  topic: string; status: "provisional"; observations: ItemObservation[];
  basis: { unhintedWrongQuizzes: number; hintedWrong: number; skipped: number; correct: number }; uncertainty: string;
}
export type QuizDiagnosis = { status: "no_responses" }
  | { status: "ok"; items: ItemFeedback[]; hypotheses: TopicHypothesis[]; excluded: number };
