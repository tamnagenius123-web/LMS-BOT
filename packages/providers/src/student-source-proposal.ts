import { toAttemptItem, type ExamItem } from "../../contracts/src/exam-prep.js";
import { ModelFault, type ModelPort } from "../../contracts/src/model.js";
import { decodeStudentProposalSource } from "../../contracts/src/student-proposal-source.js";
import { hashValue } from "../../core/src/collection.js";
import { gateExamItems } from "../../core/src/item-validity-gate.js";
import { generateExamPrep } from "./exam-prep.js";
import { summarizeStudentText } from "./study-summary.js";

interface StudentSourceInput {
  tenantId: string;
  requestId: string;
  kind: "note-summary" | "board-quiz";
  sourceId: string;
  revisionId: string;
  title: string;
  body: string;
}

/** SK05.3: `saveQuiz` keeps a board quiz's validated items (with answers) in the student's own store before the quiz
 *  is returned; the cards themselves carry only the answer-free attempt view. */
export type SaveQuiz = (quizId: string, items: readonly ExamItem[]) => Promise<void>;

export async function generateStudentProposal(input: StudentSourceInput, model: ModelPort, saveQuiz?: SaveQuiz) {
  const { tenantId, requestId, kind, sourceId, revisionId, title, body } = input;
  const id = await hashValue(["student-agent-proposal", tenantId, requestId, kind, sourceId, revisionId]);
  const opts = { model, runId: id, language: "한국어" };
  const pin = decodeStudentProposalSource(sourceId);
  if (pin && pin.revisionId !== revisionId) throw new ModelFault("invalid_input", "student source revision mismatch");
  const declared = { tenantId, artifactId: pin?.artifactId ?? sourceId, revisionId };
  const notes = await summarizeStudentText(declared, body, opts);
  const summary = notes.points.map(point => point.text).join("\n");
  if (kind === "note-summary") {
    return { id, kind, title: title + " 요약", summary,
      steps: notes.points.map(point => ({ kind: "add-block" as const, sourceId, title, text: point.text })) };
  }
  const maxItems = 8;
  const prep = await generateExamPrep(notes, { ...opts, itemKind: "quiz", maxItems });
  if (prep.items.length > maxItems) throw new ModelFault("invalid_output", "too many quiz cards");
  // SK05.2 ItemValidityGate: only items answerable from this exact revision of the student's text are offered.
  const gate = gateExamItems(prep.items, [{ ...declared, text: body }]);
  if (!gate.validated.length) throw new ModelFault("invalid_output", "no quiz item passed validation");
  await saveQuiz?.(id, gate.validated);
  return { id, kind, title: title + " 퀴즈", summary,
    validation: { offered: gate.validated.length, rejected: prep.items.length - gate.validated.length, reasons: gate.reasons },
    steps: gate.validated.map(item => {
      if (!item.choices || item.correctChoice === null) throw new ModelFault("invalid_output", "quiz choices missing");
      const lines = item.choices.map((choice, i) => `${i + 1}. ${choice}`);
      const correct = item.choices[item.correctChoice];
      lines.push(`정답: ${item.correctChoice + 1}. ${correct}`);
      if (item.answer !== correct) lines.push(item.answer);
      return { kind: "add-card" as const, sourceId, title: item.prompt, text: lines.join("\n"), quizId: id, item: toAttemptItem(item) };
    }) };
}
