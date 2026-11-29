import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { ModelResult } from "./model.js";

// Exam-prep set (SK05) generated from an SK04 study summary. Every item keeps
// the source anchors of the summary points it was built from, so a predicted
// question or flashcard still leads back to the original page or lecture
// time span. The response log is defined here (per-item outcome, topic,
// timestamp); diagnosis over the log is SK07, not this unit.

export const EXAM_ITEM_KINDS = ["flashcard", "quiz", "predicted-question"] as const;
export type ExamItemKind = (typeof EXAM_ITEM_KINDS)[number];

export interface ExamItem {
  id: string;
  kind: ExamItemKind;
  prompt: string;
  answer: string;
  choices: readonly string[] | null; // quiz only
  correctChoice: number | null; // quiz only: index into choices
  topic: string;
  anchors: readonly EvidenceRef[];
}

export interface ExamPrepSet {
  summarySource: ArtifactRef; // the artifact the SK04 summary was made from
  language: string;
  items: readonly ExamItem[];
  receipts: readonly ModelResult["receipt"][];
}

export const RESPONSE_OUTCOMES = ["correct", "incorrect", "skipped"] as const;
export interface ResponseInput { itemId: string; outcome: (typeof RESPONSE_OUTCOMES)[number]; answeredAt: string }
export interface ResponseLogEntry extends ResponseInput { topic: string; kind: ExamItemKind }

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

// Admits one answer into the response log: the item must belong to the set,
// the outcome must be known and the timestamp must be an offset ISO time.
// Topic and kind are copied from the item, never taken from the caller.
export function admitResponse(set: ExamPrepSet, input: ResponseInput): ResponseLogEntry {
  const item = set.items.find(i => i.id === input.itemId);
  if (!item) throw new Error("the response names an item outside this set");
  if (!RESPONSE_OUTCOMES.includes(input.outcome)) throw new Error("unknown response outcome");
  if (!STAMP.test(input.answeredAt) || Number.isNaN(Date.parse(input.answeredAt))) throw new Error("answeredAt must be an ISO time with offset");
  return { itemId: item.id, outcome: input.outcome, answeredAt: input.answeredAt, topic: item.topic, kind: item.kind };
}
