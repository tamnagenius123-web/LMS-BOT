import { isSessionExpired } from "./session-expired.js";
import { z } from "zod";
import { displayRange, htmlText } from "../core/html-text.js";

const pin = z.object({ artifactId: z.string().min(1), revisionId: z.string().min(1) });
const seconds = z.number().nonnegative(), offset = z.int().nonnegative();
const anchor = z.discriminatedUnion("kind", [z.object({ kind: z.literal("body") }),
  z.object({ kind: z.literal("time"), startSeconds: seconds, endSeconds: seconds }),
  z.object({ kind: z.literal("page"), page: z.int().positive() }), z.object({ kind: z.literal("span"), start: offset, end: offset })]);
// U51.1: every block names the source it came from; a block without one is shown as generated, never as a quote.
const evidence = pin.extend({ anchor }).nullable().default(null);
const markerKind = z.enum(["core-sentence", "memorization", "evidence", "emphasis", "keyword", "exam-point"]);
const blockKind = z.enum(["quote", "professor-interpretation", "generated-interpretation", "body"]);
const row = z.object({ draft: pin, title: z.string(), overview: z.string(), courseKey: z.string(), weekKey: z.string(),
  state: z.enum(["draft", "failed"]), observedAt: z.iso.datetime({ offset: true }), publication: pin.nullable(),
  units: z.array(z.object({ unitId: z.string(), header: z.string(), cue: z.string().default(""),
    body: z.array(z.object({ kind: blockKind, text: z.string(), evidence })).default([]),
    summary: z.string(), readCheck: z.string().default(""),
    selfTest: z.array(z.object({ question: z.string(), answer: z.string(), evidence })),
    checkpoints: z.array(z.object({ text: z.string(), evidence })),
    markers: z.array(z.object({ kind: markerKind, text: z.string(), evidence })).default([]) })), violations: z.array(z.string()) });
const list = z.object({ drafts: z.array(row).max(20), cursor: z.string().min(1).nullable() });
export type DraftPage = z.infer<typeof list>;
export type DraftPin = z.infer<typeof pin>;
export type StudyEvidence = z.infer<typeof evidence>;
export type StudyAnchor = z.infer<typeof anchor>;
const sourceSchema = z.object({ kind: z.string(), title: z.string(), text: z.string(), observedAt: z.string(),
  segments: z.array(z.object({ startSeconds: seconds, endSeconds: seconds, text: z.string() })) });
export type StudySource = z.infer<typeof sourceSchema>;

async function send(fetcher: typeof fetch, value: object) {
  return fetcher("/api/student/study-drafts", { method: "POST", credentials: "same-origin", cache: "no-store",
    redirect: "error", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(12000),
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...value }) });
}

export async function readDraftPage(fetcher: typeof fetch, cursor?: string): Promise<DraftPage | null> {
  try {
    const r = await send(fetcher, { action: "list", ...(cursor ? { cursor } : {}) });
    return r.ok ? list.parse(await r.json()) : null;
  } catch { return null; }
}

/** "session_expired": the app session ended before the confirm (DP04.27); nothing was confirmed. */
export async function publishStudentDraft(fetcher: typeof fetch, draft: DraftPin): Promise<DraftPin | null | "session_expired"> {
  try {
    const r = await send(fetcher, { action: "confirm", draft });
    if (isSessionExpired(r)) return "session_expired";
    return r.ok ? z.object({ publication: pin }).parse(await r.json()).publication : null;
  } catch { return null; }
}

/** U51.1: the 원문 behind one block, read through the draft that cites it (only its own sources are readable). */
export async function readStudySource(fetcher: typeof fetch, draft: DraftPin, cited: NonNullable<StudyEvidence>):
  Promise<StudySource | null | "session_expired"> {
  try {
    const r = await send(fetcher, { action: "source", draft, evidence: { artifactId: cited.artifactId, revisionId: cited.revisionId } });
    if (isSessionExpired(r)) return "session_expired";
    return r.ok ? sourceSchema.parse(await r.json()) : null;
  } catch { return null; }
}

const LABEL = { quote: "인용 · 교수 발언 그대로", "professor-interpretation": "교수 해석 · 원문 그대로",
  "generated-interpretation": "생성된 해설", body: "본문 정리" } as const;
/** Who said it (F5-R6). Without evidence nothing is dressed as the professor's words. */
export function studyBlockLabel(block: { kind: keyof typeof LABEL; evidence: StudyEvidence }): string {
  return block.evidence ? LABEL[block.kind] : "생성된 해설 · 근거 없음";
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** The part of the original the anchor points at: a marked span with context, the cited transcript time, or the start of
 *  the body. A page anchor has no text here (교재 p.N is named by the caller). */
export function studyExcerpt(source: StudySource | null, at: StudyAnchor): { before: string; mark: string; after: string } | null {
  if (!source || at.kind === "page") return null;
  // U59: an HTML original reads as its text projection; the span, judged on the stored text, maps onto it.
  const view = htmlText(source.text), text = view.text, CONTEXT = 80, LEAD = 600;
  const span = at.kind === "span" && at.start < at.end && at.end <= source.text.length ? displayRange(view, at.start, at.end) : null;
  if (span) {
    const from = Math.max(0, span.start - CONTEXT), to = Math.min(text.length, span.end + CONTEXT);
    return { before: (from ? "…" : "") + text.slice(from, span.start), mark: text.slice(span.start, span.end),
      after: text.slice(span.end, to) + (to < text.length ? "…" : "") };
  }
  if (at.kind === "time") {
    const hit = source.segments.filter(s => s.endSeconds > at.startSeconds && s.startSeconds < at.endSeconds);
    if (hit.length) return { before: `${mmss(hit[0]!.startSeconds)}–${mmss(hit[hit.length - 1]!.endSeconds)} `,
      mark: hit.map(s => s.text).join(" "), after: "" };
  }
  return { before: "", mark: "", after: text.slice(0, LEAD) + (text.length > LEAD ? "…" : "") };
}

const MARKER = { "core-sentence": "핵심 문장", memorization: "암기 어휘", evidence: "근거·예시", emphasis: "교수 강조",
  keyword: "대표 키워드", "exam-point": "시험 포인트" } as const;
export type StudyMarkerKind = keyof typeof MARKER;
/** U51.2: F5-R4's one meaning per marker kind, said in words so colour is never the only signal. */
export function studyMarkerLabel(kind: StudyMarkerKind): string { return MARKER[kind]; }
