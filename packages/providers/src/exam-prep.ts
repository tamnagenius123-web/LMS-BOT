import { EXAM_ITEM_KINDS, proposeExamItem, type ExamItemContent, type ExamItemKind, type ExamPrepSet } from "../../contracts/src/exam-prep.js";
import { ModelFault, ROUTES, type ModelPort } from "../../contracts/src/model.js";
import type { StudySummary } from "../../contracts/src/study-summary.js";

// Unit SK05, exam-prep set generation from an SK04 summary (contract:
// contracts/exam-prep.ts). The model sees the numbered summary points and
// answers a JSON array of items, each listing the point numbers it rests on;
// those numbers become the points' anchors. An item without valid sources,
// with empty text, an unknown kind, or a malformed quiz is refused.
//
// Anki interoperability is Anki's plain-text note importer: tab separator,
// header lines, CSV-style quoting. Any Anki desktop or AnkiDroid
// install reads into a deck; it is an export, not an embed of Anki.

export interface ExamPrepOptions { model: ModelPort; runId: string; language: string; maxItems?: number; itemKind?: ExamItemKind }
type Raw = { kind?: unknown; prompt?: unknown; answer?: unknown; choices?: unknown; correctChoice?: unknown; topic?: unknown; sources?: unknown };
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

function admitItem(raw: Raw, index: number, summary: StudySummary): ExamItemContent {
  const bad = (why: string) => new ModelFault("invalid_output", `item ${index}: ${why}`);
  if (!EXAM_ITEM_KINDS.includes(raw?.kind as ExamItemKind)) throw bad("unknown kind");
  if (!text(raw.prompt) || !text(raw.answer) || !text(raw.topic)) throw bad("empty prompt, answer or topic");
  const sources = Array.isArray(raw.sources) ? raw.sources : [];
  if (!sources.length || sources.some(s => !Number.isSafeInteger(s) || (s as number) < 0 || (s as number) >= summary.points.length))
    throw bad("no valid summary sources");
  const kind = raw.kind as ExamItemKind;
  let choices: string[] | null = null;
  let correctChoice: number | null = null;
  if (kind === "quiz") {
    const c = Array.isArray(raw.choices) ? raw.choices : [];
    if (c.length < 2 || !c.every(text) || new Set(c.map(x => (x as string).trim())).size !== c.length) throw bad("a quiz needs two or more distinct choices");
    if (!Number.isSafeInteger(raw.correctChoice) || (raw.correctChoice as number) < 0 || (raw.correctChoice as number) >= c.length) throw bad("correctChoice out of range");
    choices = c.map(x => (x as string).trim());
    correctChoice = raw.correctChoice as number;
  } else if (raw.choices !== undefined || raw.correctChoice !== undefined) throw bad("only a quiz has choices");
  const anchors = [...new Set(sources as number[])].flatMap(s => summary.points[s]!.anchors);
  // accepted alternatives come with validation (SK05.2); a generated item is only proposed (SK05.1)
  return { kind, prompt: raw.prompt.trim(), answer: raw.answer.trim(), acceptedAnswers: [], choices, correctChoice, topic: raw.topic.trim(), anchors };
}

export async function generateExamPrep(summary: StudySummary, opts: ExamPrepOptions): Promise<ExamPrepSet> {
  if (!summary.points.length) throw new ModelFault("invalid_input", "the summary has no points to build questions from");
  const result = await opts.model.generate({
    tenantId: summary.source.tenantId, requestId: `${opts.runId}/exam-prep`, task: "exam-prep", effort: ROUTES["exam-prep"],
    instructions: `From the numbered study points, write up to ${opts.maxItems ?? 20} exam-prep items in ${opts.language}: ${opts.itemKind ? `only items of kind ${opts.itemKind}` : "flashcards, multiple-choice quizzes and predicted exam questions"}. Answer with a JSON array of objects {"kind": "flashcard"|"quiz"|"predicted-question", "prompt": string, "answer": string, "topic": string, "sources": number[], "choices"?: string[], "correctChoice"?: number}; "choices" and "correctChoice" only for a quiz. Every item must list the point ids it is based on and must not go beyond them.`,
    input: JSON.stringify({ points: summary.points.map((p, id) => ({ id, text: p.text })) }), maxOutputTokens: 4000,
  });
  let answer: unknown;
  try { answer = JSON.parse(result.text); } catch { answer = null; }
  if (!Array.isArray(answer) || !answer.length) throw new ModelFault("invalid_output", "expected a non-empty JSON array of items");
  const contents = (answer as Raw[]).map((raw, i) => admitItem(raw, i, summary));
  const items = await Promise.all(contents.map((content, i) => proposeExamItem(`${opts.runId}/${i}`, content)));
  if (opts.itemKind && items.some(item => item.kind !== opts.itemKind))
    throw new ModelFault("invalid_output", "the response did not contain the requested item kind");
  return { summarySource: summary.source, language: opts.language, items, receipts: [result.receipt] };
}

const field = (v: string) => /[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, "\"\"")}"` : v;
const tag = (v: string) => v.trim().replace(/\s+/g, "_");

export function toAnkiText(set: ExamPrepSet): string {
  const lines = ["#separator:tab", "#html:false", "#tags column:3"];
  for (const item of set.items) {
    const front = item.choices ? [item.prompt, ...item.choices.map((c, i) => `${i + 1}. ${c}`)].join("\n") : item.prompt;
    lines.push([field(front), field(item.answer), `${tag(item.topic)} sk05_${item.kind}`].join("\t"));
  }
  return `${lines.join("\n")}\n`;
}
