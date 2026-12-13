import { admitResponse, revealOf, scoreChoice, type ExamItem, type QuizAttemptInput, type QuizResponse, type QuizReveal, type ResponseLogEntry }
  from "../../contracts/src/exam-prep.js";
import type { SqlPort } from "./sql.js";

// SK05.3: the board quiz's attempts in the student's own per-user store. An offered quiz's validated items are saved
// with their answers (never sent to the page before an attempt); an attempt is scored here from the chosen option,
// admitted through admitResponse (one response per attempt key, refused for a moved item or source revision) and only
// then revealed. Nothing here calls a model or writes learner memory (diagnosis is SK07).

type Owner = { tenantId: string; userId: string };
export type QuizAnswerResult =
  | { status: "admitted" | "repeat"; entry: ResponseLogEntry; reveal: QuizReveal }
  | { status: "refused"; reason: "not_found" | "stale" | "invalid" };

const key = (o: Owner) => JSON.stringify([o.tenantId, o.userId]);

export class QuizAttempts {
  constructor(private readonly sql: SqlPort, private readonly now: () => number = Date.now) {
    sql.run(`CREATE TABLE IF NOT EXISTS quiz_items (owner TEXT NOT NULL, quiz_id TEXT NOT NULL, item_id TEXT NOT NULL,
      item_json TEXT NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY (owner, quiz_id, item_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS quiz_responses (owner TEXT NOT NULL, quiz_id TEXT NOT NULL, attempt_key TEXT NOT NULL,
      item_id TEXT NOT NULL, entry_json TEXT NOT NULL, PRIMARY KEY (owner, quiz_id, attempt_key))`);
  }

  /** Saves the validated items of an offered quiz; a saved item is never replaced. */
  save(owner: Owner, quizId: string, items: readonly ExamItem[]): void {
    for (const item of items) if (item.validity.status === "validated")
      this.sql.run("INSERT OR IGNORE INTO quiz_items VALUES (?,?,?,?,?)", key(owner), quizId, item.id, JSON.stringify(item), this.now());
  }

  private item(owner: Owner, quizId: string, itemId: string): ExamItem | null {
    const [row] = this.sql.rows("SELECT item_json FROM quiz_items WHERE owner=? AND quiz_id=? AND item_id=?", key(owner), quizId, itemId);
    return row ? JSON.parse(String(row.item_json)) as ExamItem : null;
  }

  responses(owner: Owner, quizId: string): ResponseLogEntry[] {
    return this.sql.rows("SELECT entry_json FROM quiz_responses WHERE owner=? AND quiz_id=? ORDER BY rowid", key(owner), quizId)
      .map(row => JSON.parse(String(row.entry_json)) as ResponseLogEntry);
  }

  /** SK07.1: every stored response of the owner with its quiz, and the items they answered (read only). */
  ownerResponses(owner: Owner): { responses: QuizResponse[]; items: ExamItem[] } {
    const responses = this.sql.rows("SELECT quiz_id, entry_json FROM quiz_responses WHERE owner=? ORDER BY rowid", key(owner))
      .map(row => ({ quizId: String(row.quiz_id), entry: JSON.parse(String(row.entry_json)) as ResponseLogEntry }));
    const items = this.sql.rows("SELECT item_json FROM quiz_items WHERE owner=?", key(owner)).map(row => JSON.parse(String(row.item_json)) as ExamItem);
    return { responses, items };
  }

  answer(owner: Owner, input: QuizAttemptInput): QuizAnswerResult {
    const item = this.item(owner, input.quizId, input.itemId);
    if (!item) return { status: "refused", reason: "not_found" };
    const log = this.responses(owner, input.quizId);
    const first = log.find(entry => entry.attemptKey === input.attemptKey);
    if (first) return { status: "repeat", entry: first, reveal: revealOf(item, first.outcome) };
    if (input.itemRevision !== item.revision || input.sourceRevision !== item.sourceRevision) return { status: "refused", reason: "stale" };
    const outcome = scoreChoice(item, input.choice);
    if (!outcome) return { status: "refused", reason: "invalid" };
    let entry: ResponseLogEntry;
    try {
      entry = admitResponse({ summarySource: item.anchors[0]!, language: "", items: [item], receipts: [] }, {
        itemId: item.id, itemRevision: input.itemRevision, sourceRevision: input.sourceRevision, outcome,
        answeredAt: new Date(this.now()).toISOString(), hintShown: input.hintShown, attemptKey: input.attemptKey }, log);
    } catch { return { status: "refused", reason: "invalid" }; }
    this.sql.run("INSERT OR IGNORE INTO quiz_responses VALUES (?,?,?,?,?)", key(owner), input.quizId, input.attemptKey, item.id, JSON.stringify(entry));
    return { status: "admitted", entry, reveal: revealOf(item, outcome) };
  }

  /** The reveal of an item only after the student attempted it. */
  reveal(owner: Owner, quizId: string, itemId: string): { status: "revealed"; reveal: QuizReveal } | { status: "not_attempted" } {
    const item = this.item(owner, quizId, itemId);
    const last = item && this.responses(owner, quizId).filter(r => r.itemId === itemId).at(-1);
    return item && last ? { status: "revealed", reveal: revealOf(item, last.outcome) } : { status: "not_attempted" };
  }
}
