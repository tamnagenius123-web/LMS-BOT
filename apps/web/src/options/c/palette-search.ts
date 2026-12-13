// DP04.16: option C live palette search. The ⌘K free query searches the student's own collected notices and assignments
// through the shared memory client (POST /api/student/course-search) and asks cited questions through the notebook ask
// path; this module is the palette's Korean wording for each state and the latest notebook selection. It never turns on
// semantic search (that one costs money and is opted into in 설정), and never shows a server body, key or identifier.
import { NOTEBOOK_SELECTION_EVENT } from "../../memory/notebooks.js";
import type { SearchOutcome, SearchPin } from "../../memory/course-search.js";

export type PaletteSearchState =
  | { phase: "no-notebook"; query: string }
  | { phase: "idle"; query: string }
  | { phase: "searching"; query: string }
  | { phase: "done"; query: string; outcome: SearchOutcome; asking?: boolean };
export interface PaletteSearchRow { kind: "pick-notebook" | "search" | "hit" | "ask"; lb: string; sub?: string; index?: number; disabled: boolean }
export interface PaletteSearchView { status: string; rows: PaletteSearchRow[] }

const quoted = (q: string) => `‘${q.length > 24 ? q.slice(0, 24) + "…" : q}’`;
const REFUSED: Record<401 | 403 | 404 | 409, string> = {
  401: "로그인이 필요해요. 설정에서 학생 계정을 다시 연결해 주세요.",
  403: "이 노트북의 자료를 볼 권한이 없어요. 설정에서 계정을 확인해 주세요.",
  404: "선택한 노트북을 찾을 수 없어요. 설정에서 노트북을 다시 골라 주세요.",
  409: "노트북 선택이 바뀌었어요. 설정에서 노트북을 다시 골라 주세요.",
};
/** U70: the source-detail route answers 404 for one original it cannot read (not observed, not complete, no longer in
 *  the selection), so only that source is named; the other hits stay. The notebook itself is not blamed: only a 409
 *  says the selection changed. */
export const originalRefusedLine = (title: string | null) =>
  `${title ? `${quoted(title)} 원문을` : "이 자료의 원문을"} 지금 열 수 없어요. 다른 결과는 그대로 열 수 있어요.`;
const FAILED: Record<"server" | "timeout" | "offline" | "invalid", string> = {
  server: "검색 결과를 가져오지 못했어요. 다시 시도해 주세요.",
  invalid: "검색 결과를 가져오지 못했어요. 다시 시도해 주세요.",
  timeout: "응답이 늦어 검색을 멈췄어요. 다시 시도해 주세요.",
  offline: "오프라인이에요. 인터넷에 연결되면 다시 시도해 주세요.",
};

/** The gateway refuses a search or ask query over 512 characters (memory-broker.ts, notebook-semantic.ts); U69. */
export const PALETTE_QUERY_MAX = 512;

const PICK: PaletteSearchRow = { kind: "pick-notebook", lb: "노트북 고르기", sub: "설정 · 내 기억 · 노트북 자료 선택", disabled: false };

export function paletteSearchView(state: PaletteSearchState): PaletteSearchView {
  const search: PaletteSearchRow = { kind: "search", lb: `${quoted(state.query)} 공지·과제에서 찾기`, disabled: false };
  if (state.phase === "no-notebook") return { status: "노트북을 먼저 고르면 내 공지·과제에서 찾을 수 있어요.", rows: [PICK] };
  // U69: never offer a search the gateway would refuse; at the cap, say the input stops there.
  if (state.query.length > PALETTE_QUERY_MAX) return { status: `검색어가 너무 길어요 · ${PALETTE_QUERY_MAX}자 이하로 줄여 주세요.`, rows: [] };
  if (state.phase === "idle") return { status: state.query.length === PALETTE_QUERY_MAX ? `검색어는 ${PALETTE_QUERY_MAX}자까지 쓸 수 있어요.` : "", rows: [search] };
  if (state.phase === "searching") return { status: "내 공지·과제에서 찾는 중…", rows: [{ ...search, disabled: true }] };
  const o = state.outcome;
  // 404/409: the pinned selection is gone or moved on, so the way back to 설정 is offered; 401/403 are account matters.
  if (o.kind === "denied") return { status: REFUSED[o.status], rows: o.status === 404 || o.status === 409
    ? [{ ...PICK, lb: "노트북 다시 고르기" }] : [] };
  if (o.kind === "failed") return { status: FAILED[o.cause], rows: [search] };
  // The mode is the one the server says it used; the palette never asks for dense, so this is normally 단어 검색.
  const method = o.mode === "dense" ? "의미 검색" : "단어 검색";
  let status = o.matches.length ? `${method} 결과 ${o.matches.length}건` : `${method}에서 일치하는 공지나 과제가 없어요.`;
  if (o.pagination && o.pagination.pageCount > 1) status += ` · ${o.pagination.page + 1}/${o.pagination.pageCount}페이지`;
  if (o.pagination?.requiresSelectionNarrowing) status += " · 일치하는 자료가 많아 일부만 보여줘요. 노트북 선택 자료를 나눠 주세요.";
  const hits: PaletteSearchRow[] = o.matches.map((m, index) => ({ kind: "hit", lb: m.title || "제목 없는 자료", sub: m.excerpt, index, disabled: false }));
  // U69: one request per question; while its answer is pending the row says so and cannot be pressed again.
  const ask: PaletteSearchRow[] = !o.matches.length ? [] : state.asking
    ? [{ kind: "ask", lb: "답변 만드는 중", sub: "답변이 오면 다시 물을 수 있어요", disabled: true }]
    : [{ kind: "ask", lb: `${quoted(state.query)} 이 결과로 묻기`, sub: "인용 답변 · 원문 근거만", disabled: false }];
  return { status, rows: [...hits, ...ask] };
}

/** The student's current notebook pin, as 설정's notebook panel last announced it (null until one is opened). */
export function trackNotebookSelection(doc: Document, onChange?: () => void): { current(): SearchPin | null; stop(): void } {
  let pin: SearchPin | null = null;
  const listen = (event: Event) => {
    const detail = (event as CustomEvent<{ notebookId: string | null; sourceSetRevisionId: string | null }>).detail;
    pin = detail?.notebookId && detail.sourceSetRevisionId ? { notebookId: detail.notebookId, sourceSetRevisionId: detail.sourceSetRevisionId } : null;
    onChange?.();
  };
  doc.addEventListener(NOTEBOOK_SELECTION_EVENT, listen);
  return { current: () => pin, stop: () => doc.removeEventListener(NOTEBOOK_SELECTION_EVENT, listen) };
}
