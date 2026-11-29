import type { GmailDraftMessage } from "../../contracts/src/gmail-drafts.js";

// Cover-letter draft (SK11). The posting supplies the questions. The
// body may quote only confirmed learner statements. The result is a
// Gmail draft, never a send.

export interface CoverExperience {
  entryId: string;
  lifecycle: string;
  statement: string;
}

export function draftCoverLetter(input: {
  posting: string;
  experiences: readonly CoverExperience[];
  to: readonly string[];
  subject: string;
}): GmailDraftMessage {
  const questions = input.posting.split(/\r?\n/).map(line => line.trim()).filter(line => line.includes("?") || line.includes("？"));
  if (!questions.length) throw new Error("posting has no requirement question");
  if (!input.experiences.length || input.experiences.some(item => item.lifecycle !== "confirmed" || !item.entryId.trim() || !item.statement.trim()))
    throw new Error("experience is not confirmed");
  if (!input.to.length || input.to.some(address => !address.trim())) throw new Error("draft needs a recipient");
  if (!input.subject.trim()) throw new Error("draft needs a subject");
  const body = [
    ...questions.map(question => `문항: ${question}`),
    ...input.experiences.map(item => `근거 ${item.entryId}: ${item.statement.trim()}`),
  ].join("\n");
  return { to: [...input.to], subject: input.subject.trim(), body, threadId: null };
}
