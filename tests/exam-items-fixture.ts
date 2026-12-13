import type { ExamItem, ResponseLogEntry } from "../packages/contracts/src/exam-prep.js";

/** SK05.1 test fixture: a full response log entry (synthetic revisions) for a consumer test. */
export const responseEntry = (e: Pick<ResponseLogEntry, "itemId" | "outcome" | "answeredAt" | "topic" | "kind">): ResponseLogEntry =>
  ({ ...e, itemRevision: "rev-" + e.itemId, sourceRevision: "src-" + e.itemId, hintShown: false, attemptKey: "key-" + e.itemId + e.answeredAt });
/** The validated items those responses answered, so a consumer counts them (scorableResponses). */
export const validatedItemsFor = (log: readonly ResponseLogEntry[]): ExamItem[] => log.map(r => ({ id: r.itemId, revision: r.itemRevision,
  sourceRevision: r.sourceRevision, kind: r.kind, prompt: "synthetic", answer: "synthetic", acceptedAnswers: [], choices: null,
  correctChoice: null, topic: r.topic, anchors: [], validity: { status: "validated", reason: null } }));
