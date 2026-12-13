import { expiredBlock, isSessionExpired } from "../live/session-expired.js";
import { z } from "zod";
import { browserRefSchema as id } from "../../../../packages/contracts/src/browser.js";
import { studentNotebookPinSchema } from "../../../../packages/contracts/src/student-notebooks.js";
import { NOTEBOOK_SELECTION_EVENT } from "./notebooks.js";
import { mountSourceDetail } from "./source-detail.js";
import { askResponseSchema, fallbackNodes, renderGeneratedAnswer, savedAnswerSchema, type AnswerCitation } from "./notebook-answer-view.js";
import { paidActionFinished } from "../live/usage.js";

const selection = z.object({ notebookId: id, sourceSetRevisionId: id });
const ref = studentNotebookPinSchema.extend({ tenantId: id,
  anchor: z.object({ kind: z.literal("span"), start: z.int().min(0), end: z.int().positive() })
    .refine(a => a.start < a.end) });
const response = z.object({ mode: z.enum(["lexical", "dense"]), matches: z.array(z.object({
  ref, title: z.string().max(160), excerpt: z.string().max(240),
})).max(10), pagination: z.object({ page: z.int().nonnegative(), pageCount: z.int().nonnegative(),
  requiresSelectionNarrowing: z.literal(true).optional() }).optional() });

export type SearchPin = z.infer<typeof selection>;
export type SearchHit = z.infer<typeof response>["matches"][number];
export type Refusal = { kind: "denied"; status: 401 | 403 | 404 | 409 } | { kind: "failed"; cause: "server" | "timeout" | "offline" | "invalid" };
export type SearchOutcome = { kind: "results"; mode: "lexical" | "dense"; matches: SearchHit[];
  pagination?: { page: number; pageCount: number; requiresSelectionNarrowing?: true } } | Refusal;
export type AskOutcome = { kind: "generated"; answer: Extract<z.infer<typeof askResponseSchema>, { status: "generated" }> }
  | { kind: "passages_only"; reason: Extract<z.infer<typeof askResponseSchema>, { status: "passages_only" }>["reason"];
      retryAfterSeconds?: number; passages: AnswerCitation[] }
  // U101: the same request is still being answered (202), or it was closed without an answer (409 {status:"closed"})
  | { kind: "pending" } | { kind: "closed" }
  | Refusal;
const DENIED = [401, 403, 404, 409] as const;
type Failed = Extract<Refusal, { kind: "failed" }>;
/** U92: one wording for a request that failed, shared by 설정's notebook search and the ⌘K palette (palette-search.ts,
 *  overlays.ts): a lost connection and a timeout are named; anything else is a plain "could not". */
export const FAILED_SENTENCE: Record<"search" | "prepare" | "answer", Record<Failed["cause"], string>> = (() => {
  const offline = "오프라인이에요. 인터넷에 연결되면 다시 시도해 주세요.";
  const plain = (could: string, late: string) => ({ server: could, invalid: could, offline, timeout: late });
  return {
    search: plain("검색 결과를 가져오지 못했어요. 다시 시도해 주세요.", "응답이 늦어 검색을 멈췄어요. 다시 시도해 주세요."),
    prepare: plain("검색 결과를 가져오지 못했어요. 다시 시도해 주세요.", "응답이 늦어 색인 준비를 멈췄어요. 다시 시도해 주세요."),
    // U101: a retry re-sends the same request, so a slow answer is read back rather than paid for again.
    answer: plain("답변을 가져오지 못했어요. 다시 시도해 주세요.",
      "응답이 늦어 기다리기를 멈췄어요. 답변은 아직 만들어지고 있을 수 있어요 · 다시 누르면 같은 요청의 결과를 확인해요 (추가 비용 없음)."),
  };
})();
/** A thrown fetch is classified, never echoed: a timeout, a lost connection, or (anything else) an unusable answer. */
function failure(error: unknown): Failed {
  if (error instanceof DOMException && error.name === "TimeoutError") return { kind: "failed", cause: "timeout" };
  if (error instanceof TypeError) return { kind: "failed", cause: "offline" };
  return { kind: "failed", cause: "invalid" };
}
async function outcomeOf<T>(request: () => Promise<Response>, parse: (body: unknown) => T,
  first?: (res: Response) => Promise<T | null>): Promise<T | Refusal> {
  let res: Response;
  try { res = await request(); } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return failure(error);
  }
  const own = await first?.(res);
  if (own) return own;
  if ((DENIED as readonly number[]).includes(res.status)) return { kind: "denied", status: res.status as (typeof DENIED)[number] };
  if (!res.ok) return { kind: "failed", cause: "server" };
  try { return parse(await res.json()); } catch (error) { return error instanceof DOMException ? failure(error) : { kind: "failed", cause: "invalid" }; }
}

/** DP04.16: the one course-search client. The settings panel and option C's palette both call it; the server's mode
 *  is returned as it answered, and no response body reaches the caller for a refusal or failure. */
export function searchCourseMaterials(pin: SearchPin, request: { query: string; semantic?: boolean; page?: number },
  fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<SearchOutcome> {
  return outcomeOf(() => fetcher("/api/student/course-search", { method: "POST", credentials: "same-origin",
    cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(12_000)]),
    body: JSON.stringify({ ...pin, requestId: crypto.randomUUID(), query: request.query, limit: 10, includeExcerpts: true,
      ...(request.semantic ? { semantic: true } : { page: request.page ?? 0 }) }) }),
  body => ({ kind: "results" as const, ...response.parse(body) }));
}

/** U101: the pending and closed copy of the ask, shared by 설정 and the palette. */
export const ASK_SENTENCE = {
  pending: "답변을 아직 만들고 있어요. 잠시 뒤 다시 누르면 같은 요청의 결과를 확인해요 (추가 비용 없음).",
  closed: "이전 요청은 답변 없이 닫혔어요. 다시 누르면 새 요청으로 답변을 만들어요 (새 유료 호출).",
} as const;

/** U101: one request id per question (pin, question and hits) until it has a definitive outcome, so a retry after a
 *  timeout, a lost connection or a 202 re-reads the same request instead of paying for a second one. */
export function askRequestIds() {
  let key = "", id = "";
  return {
    for(pin: SearchPin, question: string, hits: readonly z.infer<typeof ref>[]): string {
      const next = JSON.stringify([pin.notebookId, pin.sourceSetRevisionId, question, hits.slice(0, 10).map(h =>
        [h.artifactId, h.revisionId, h.anchor.start, h.anchor.end])]);
      if (next !== key || !id) { key = next; id = crypto.randomUUID(); }
      return id;
    },
    /** Called on an outcome that ends the request: the next ask is a new request. */
    settle(outcome: AskOutcome) {
      if (outcome.kind !== "failed" && outcome.kind !== "pending") id = "";
    },
  };
}

/** MY07.3's ask over the hits on screen, through the existing notebook path; a passages-only reply stays a fallback. */
export function askNotebookQuestion(pin: SearchPin, question: string, hits: readonly z.infer<typeof ref>[],
  fetcher: typeof fetch = fetch, signal?: AbortSignal, requestId: string = crypto.randomUUID()): Promise<AskOutcome> {
  return outcomeOf<AskOutcome>(() => fetcher("/api/student/notebooks", { method: "POST", credentials: "same-origin", cache: "no-store",
    redirect: "error", headers: { "content-type": "application/json" },
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(60_000)]),
    body: JSON.stringify({ notebookId: pin.notebookId, sourceSetRevisionId: pin.sourceSetRevisionId, requestId,
      action: "ask", question, passages: hits.slice(0, 10).map(h =>
        ({ artifactId: h.artifactId, revisionId: h.revisionId, anchor: { kind: "span", start: h.anchor.start, end: h.anchor.end } })) }) }),
  body => {
    const answer = askResponseSchema.parse(body);
    return answer.status === "generated" ? { kind: "generated" as const, answer }
      : { kind: "passages_only" as const, reason: answer.reason, retryAfterSeconds: answer.retryAfterSeconds, passages: answer.passages };
  }, async res => res.status === 202 ? { kind: "pending" as const }
    : res.status === 409 && (await res.clone().json().catch(() => null))?.status === "closed" ? { kind: "closed" as const } : null,
  ).finally(() => paidActionFinished()); // U75: today's usage is read again, whatever the answer
}

export function mountCourseSearch(section: HTMLElement, fetcher: typeof fetch = fetch): () => void {
  const doc = section.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const panel = el("section"), form = el("form"), label = el("label", "공지·과제 검색");
  const input = el("input"), submit = el("button", "검색"), status = el("p"), list = el("ol");
  const semantic = el("input"), optIn = el("label", "의미 검색 사용"), details = el("div");
  semantic.type = "checkbox";
  optIn.prepend(semantic);
  const prepare = el("button", "선택 자료 색인 준비");
  prepare.type = "button";
  details.hidden = true;
  details.append(el("p", "의미 검색은 색인이 준비된 자료에서 찾습니다. 검색할 때는 검색어를, 색인을 준비할 때는 선택한 공지·과제의 본문 일부를 설정된 AI 제공자에게 보냅니다. 두 작업 모두 사용료가 발생할 수 있어요."), prepare);
  input.type = "search";
  input.maxLength = 512;
  input.required = true;
  input.autocomplete = "off";
  label.append(input);
  form.append(label, submit, optIn, details);
  status.setAttribute("role", "status");
  panel.setAttribute("aria-label", "선택한 노트북의 공지·과제 검색");
  panel.hidden = true;
  const pages = el("nav");
  pages.setAttribute("aria-label", "검색 결과 페이지");
  pages.hidden = true;
  const savedPanel = el("section"), savedList = el("ol"), savedStatus = el("p");
  const discover = el("button", "저장한 인용 목록"), more = el("button", "더 보기");
  discover.type = more.type = "button";
  more.hidden = true;
  savedPanel.setAttribute("aria-label", "저장한 인용 목록");
  savedStatus.setAttribute("role", "status");
  savedPanel.append(discover, savedStatus, savedList, more);
  const answerHost = el("div");
  panel.append(savedPanel, form, status, list, answerHost, pages);
  const detail = mountSourceDetail(panel, fetcher, invalidateSelection);
  section.append(panel);
  type SavedCitation = { evidence: z.infer<typeof ref>; quote: string; stale: boolean };
  /** Each saved quote opens its pinned original at the exact cited span; a stale one keeps its marker. */
  function openCited(pin: z.infer<typeof selection>, line: SavedCitation | AnswerCitation, opener: HTMLElement) {
    if (selected !== pin || doc.hidden) return;
    void detail.open({ ...pin, source: { artifactId: line.evidence.artifactId, revisionId: line.evidence.revisionId } }, opener,
      { start: line.evidence.anchor.start, end: line.evidence.anchor.end, quote: line.quote });
  }
  function appendCitations(target: HTMLElement, citations: readonly (SavedCitation | AnswerCitation)[], pin: z.infer<typeof selection>) {
    for (const line of citations) {
      const go = el("button", "인용 원문 열기");
      go.type = "button";
      go.addEventListener("click", () => openCited(pin, line, go));
      target.append(el("blockquote", line.quote), go);
      if (line.stale) target.append(el("p", "더 최신 원문이 있어요. 이 인용은 저장 당시 버전입니다."));
    }
  }

  let selected: z.infer<typeof selection> | null = null;
  let pending: AbortController | null = null;
  let noteRequests = new AbortController();
  function clearResults() {
    detail.clear();
    pending?.abort();
    pending = null;
    noteRequests.abort();
    noteRequests = new AbortController();
    list.replaceChildren();
    answerHost.replaceChildren();
    pages.replaceChildren();
    pages.hidden = true;
    status.textContent = "";
    submit.disabled = false;
    prepare.disabled = false;
  }
  let savedRequests = new AbortController();
  let cursor: string | null = null;
  function clearSaved() {
    savedRequests.abort();
    savedRequests = new AbortController();
    savedList.replaceChildren();
    savedStatus.textContent = "";
    more.hidden = true;
    discover.disabled = more.disabled = false;
    cursor = null;
  }
  function reset() {
    clearSaved();
    clearResults();
    selected = null;
    input.value = "";
    semantic.checked = false;
    details.hidden = true;
    panel.hidden = true;
  }
  function invalidateSelection(code: number) {
    clearSaved();
    discover.disabled = true;
    clearResults();
    input.value = "";
    selected = null;
    input.disabled = submit.disabled = prepare.disabled = true;
    semantic.checked = false;
    details.hidden = true;
    status.textContent = code === 401 || code === 403
      ? "계정 연결을 확인한 뒤 노트북을 다시 열어 주세요." : "자료 선택이 바뀌었어요. 노트북을 다시 열어 주세요.";
  }
  section.addEventListener(NOTEBOOK_SELECTION_EVENT, event => {
    reset();
    const next = selection.safeParse((event as CustomEvent<unknown>).detail);
    if (!next.success || doc.hidden) return;
    selected = next.data;
    input.disabled = false;
    panel.hidden = false;
  });
  async function loadSaved(append: boolean) {
    if (!selected || doc.hidden) return;
    if (!append) clearSaved();
    const pin = selected, signal = savedRequests.signal;
    const current = () => !signal.aborted && selected === pin && !doc.hidden;
    const send = (command: object) => fetcher("/api/student/notebooks", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      body: JSON.stringify({ notebookId: pin.notebookId, requestId: crypto.randomUUID(), ...command }),
    });
    discover.disabled = more.disabled = true;
    try {
      const res = await send({ action: "list-notes", ...(append && cursor ? { cursor } : {}) });
      if (!current()) return;
      if ([401, 403, 404, 409].includes(res.status)) { invalidateSelection(res.status); return; }
      if (!res.ok) throw new Error("note list unavailable");
      const page = z.strictObject({ noteIds: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(20),
        cursor: z.string().max(2048).nullable() }).parse(await res.json());
      if (!current()) return;
      cursor = page.cursor;
      more.hidden = !cursor;
      for (const noteId of page.noteIds) {
        const row = el("li"), open = el("button", "저장한 인용 열기"), quote = el("div");
        open.type = "button";
        quote.setAttribute("aria-label", "저장한 인용");
        row.append(open, quote);
        savedList.append(row);
        open.addEventListener("click", async () => {
          if (!current()) return;
          quote.replaceChildren();
          open.disabled = true;
          try {
            const response = await send({ action: "read-note", noteId });
            if (!current()) return;
            if ([401, 403, 404, 409].includes(response.status)) { invalidateSelection(response.status); return; }
            if (!response.ok) throw new Error("note unavailable");
            const result = z.object({ status: z.literal("prepared"), note: z.object({ notebookId: id, sourceSetRevisionId: id,
              citations: z.array(z.object({ evidence: ref, quote: z.string().max(2000), stale: z.boolean() })).min(1).max(20),
              answer: savedAnswerSchema.optional(),
            }) }).parse(await response.json());
            if (!current()) return;
            if (result.note.notebookId !== pin.notebookId || result.note.citations.some(line =>
                line.quote.length !== line.evidence.anchor.end - line.evidence.anchor.start)) {
              invalidateSelection(409); return;
            }
            if (result.note.answer) quote.append(renderGeneratedAnswer(doc, result.note.answer, (cited, chip) => openCited(pin, cited, chip)));
            else appendCitations(quote, result.note.citations, pin);
          } catch { if (current()) quote.textContent = "저장한 인용을 읽을 수 없어요."; }
          finally { if (current()) open.disabled = false; }
        });
      }
      savedStatus.textContent = savedList.children.length ? "저장한 인용을 선택해 주세요." : "저장한 인용이 없어요.";
    } catch { if (current()) savedStatus.textContent = "저장한 인용 목록을 읽을 수 없어요."; }
    finally { if (current()) discover.disabled = more.disabled = false; }
  }
  discover.addEventListener("click", () => void loadSaved(false));
  more.addEventListener("click", () => void loadSaved(true));
  input.addEventListener("input", clearResults);
  semantic.addEventListener("change", () => { clearResults(); details.hidden = !semantic.checked; });
  function appendNoteActions(row: HTMLElement, source: z.infer<typeof ref>, pin: z.infer<typeof selection>) {
    if (source.anchor.end - source.anchor.start > 2000) return;
    const { artifactId, revisionId, anchor } = source;
    const save = el("button", "인용 저장"), open = el("button", "저장한 인용 열기");
    save.type = open.type = "button";
    open.hidden = true;
    const message = el("span"), excerpt = el("div");
    message.setAttribute("aria-live", "polite");
    excerpt.setAttribute("aria-label", "저장한 인용");
    row.append(save, open, message, excerpt);
    const signal = noteRequests.signal;
    const current = () => !signal.aborted && selected === pin && row.isConnected && !doc.hidden;
    const send = (command: object) => fetcher("/api/student/notebooks", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      body: JSON.stringify({ notebookId: pin.notebookId, requestId: crypto.randomUUID(), ...command }),
    });
    let noteId: string | undefined;
    save.addEventListener("click", async () => {
      if (!current()) return;
      save.disabled = true;
      try {
        const res = await send({ action: "save-note", sourceSetRevisionId: pin.sourceSetRevisionId,
          citations: [{ artifactId, revisionId, anchor }] });
        if (!current()) return;
        // DP04.27: an expired session keeps the query, the results and this quote; saving again sends the same quote.
        if (isSessionExpired(res)) { message.replaceChildren(expiredBlock(doc)); return; }
        if ([403, 404, 409].includes(res.status)) { invalidateSelection(res.status); return; }
        if (!res.ok) throw new Error("note save unavailable");
        const saved = z.object({ noteId: z.string().regex(/^[a-f0-9]{64}$/) }).parse(await res.json());
        if (!current()) return;
        noteId = saved.noteId;
        open.hidden = false;
        message.textContent = "인용을 저장했어요.";
      } catch { if (current()) message.textContent = "인용을 저장하지 못했어요. 자료 선택을 확인해 주세요."; }
      finally { if (current()) save.disabled = false; }
    });
    open.addEventListener("click", async () => {
      if (!current() || !noteId) return;
      open.disabled = true;
      excerpt.replaceChildren();
      try {
        const res = await send({ action: "read-note", noteId });
        if (!current()) return;
        if ([401, 403, 404, 409].includes(res.status)) { invalidateSelection(res.status); return; }
        if (!res.ok) throw new Error("note read unavailable");
        const result = z.object({ status: z.literal("prepared"), note: z.object({ notebookId: id, sourceSetRevisionId: id,
          citations: z.array(z.object({ evidence: ref, quote: z.string().max(2000), stale: z.boolean() })).length(1),
        }) }).parse(await res.json());
        if (!current()) return;
        const cited = result.note.citations[0]!;
        if (result.note.notebookId !== pin.notebookId || result.note.sourceSetRevisionId !== pin.sourceSetRevisionId ||
            cited.evidence.tenantId !== source.tenantId || cited.evidence.artifactId !== artifactId ||
            cited.evidence.revisionId !== revisionId || cited.evidence.anchor.start !== anchor.start ||
            cited.evidence.anchor.end !== anchor.end || cited.quote.length !== anchor.end - anchor.start) {
          invalidateSelection(409); return;
        }
        appendCitations(excerpt, result.note.citations, pin);
      } catch { if (current()) message.textContent = "저장한 인용을 읽을 수 없어요."; }
      finally { if (current()) open.disabled = false; }
    });
  }
  // MY07.3: an explicit, per-click request for a generated answer over the hits on screen (never automatic).
  function mountAsk(question: string, hits: readonly z.infer<typeof ref>[], pin: z.infer<typeof selection>) {
    const ask = el("button", "이 결과로 답변 생성"), note = el("p"), result = el("div");
    ask.type = "button";
    note.setAttribute("role", "status");
    answerHost.replaceChildren(ask, note, result);
    const signal = noteRequests.signal;
    const current = () => !signal.aborted && selected === pin && !doc.hidden;
    const send = (command: object) => fetcher("/api/student/notebooks", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "content-type": "application/json" }, signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
      body: JSON.stringify({ notebookId: pin.notebookId, sourceSetRevisionId: pin.sourceSetRevisionId,
        requestId: crypto.randomUUID(), ...command }),
    });
    const pinOf = (c: AnswerCitation) => ({ artifactId: c.evidence.artifactId, revisionId: c.evidence.revisionId,
      anchor: { kind: "span" as const, start: c.evidence.anchor.start, end: c.evidence.anchor.end } });
    const ids = askRequestIds();
    ask.addEventListener("click", async () => {
      if (!current()) return;
      let held = false; // an own-key stop holds 이 결과로 답변 생성 itself (fallbackNodes)
      ask.disabled = true; result.replaceChildren(); note.textContent = "원문 인용으로 답변을 만들고 있어요…";
      try {
        const outcome = await askNotebookQuestion(pin, question, hits, fetcher, signal, ids.for(pin, question, hits));
        ids.settle(outcome);
        if (!current()) return;
        if (outcome.kind === "pending" || outcome.kind === "closed") { note.textContent = ASK_SENTENCE[outcome.kind]; return; }
        if (outcome.kind === "denied" && outcome.status === 401) { note.replaceChildren(expiredBlock(doc)); return; }
        if (outcome.kind === "denied") { invalidateSelection(outcome.status); return; }
        if (outcome.kind === "failed") { note.textContent = FAILED_SENTENCE.answer[outcome.cause]; return; }
        if (outcome.kind === "passages_only") {
          // DP04.27 / U88: an own-key stop is named with its action: the key settings (the button stays off until the key
          // or its credits change), or a bounded wait that holds the button and then gives it back.
          ask.disabled = false;
          note.replaceChildren(...fallbackNodes(doc, outcome.reason, outcome.retryAfterSeconds, ask));
          held = ask.disabled;
          appendCitations(result, outcome.passages, pin);
          return;
        }
        const answer = outcome.answer;
        note.textContent = "";
        const save = el("button", "답변 저장"), saved = el("span");
        save.type = "button";
        saved.setAttribute("aria-live", "polite");
        result.append(renderGeneratedAnswer(doc, answer.answer, (cited, chip) => openCited(pin, cited, chip)), save, saved);
        save.addEventListener("click", async () => {
          if (!current()) return;
          save.disabled = true;
          try {
            const r = await send({ action: "save-answer", model: answer.answer.model,
              sentences: answer.answer.sentences.map(x => ({ text: x.text, citations: x.citations.map(pinOf) })) });
            if (!current()) return;
            if (isSessionExpired(r)) { saved.replaceChildren(expiredBlock(doc)); return; }
            if ([403, 404, 409].includes(r.status)) { invalidateSelection(r.status); return; }
            if (!r.ok) throw new Error("answer save unavailable");
            saved.textContent = "답변을 저장했어요. 저장한 인용 목록에서 다시 열 수 있어요.";
          } catch { if (current()) saved.textContent = "답변을 저장하지 못했어요."; }
          finally { if (current()) save.disabled = false; }
        });
      } catch { if (current()) note.textContent = "답변을 가져오지 못했어요. 다시 시도해 주세요."; }
      finally { if (current() && !held) ask.disabled = false; }
    });
  }
  async function run(preparing: boolean, requestedPage = 0) {
    clearResults();
    const query = input.value.trim();
    if (!selected || doc.hidden || (preparing && !semantic.checked)) return;
    // U92: a query of only spaces passes the form's required check; say so instead of clearing the results silently
    if (!preparing && !query) { status.textContent = "검색어를 입력해 주세요."; input.focus(); return; }
    const controller = new AbortController();
    pending = controller;
    status.textContent = preparing ? "선택 자료를 준비하고 있어요…" : "검색 중…";
    submit.disabled = prepare.disabled = true;
    try {
      const active = selected;
      if (preparing) {
        const res = await fetcher("/api/student/course-search", { method: "POST", credentials: "same-origin",
          cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
          body: JSON.stringify({ ...active, requestId: crypto.randomUUID(), action: "prepare" }) });
        if (pending !== controller) return;
        if (!res.ok) {
          if ([401, 403, 404, 409].includes(res.status)) invalidateSelection(res.status);
          else status.textContent = FAILED_SENTENCE.prepare.server;
          return;
        }
        const body: unknown = await res.json();
        if (pending !== controller || doc.hidden) return;
        const { state } = z.object({ state: z.enum(["ready", "more", "unavailable"]) }).parse(body);
        status.textContent = { ready: "의미 검색 자료가 준비됐어요.", more: "자료가 더 있어요. 다음 묶음을 준비하려면 색인 준비를 다시 눌러 주세요.",
          unavailable: "지금은 색인을 준비할 수 없어요. 단어 검색을 이용할 수 있어요." }[state];
        return;
      }
      const outcome = await searchCourseMaterials(active, { query, ...(semantic.checked ? { semantic: true } : { page: requestedPage }) },
        fetcher, controller.signal);
      if (pending !== controller || doc.hidden) return;
      if (outcome.kind === "denied") { invalidateSelection(outcome.status); return; }
      if (outcome.kind === "failed") { status.textContent = FAILED_SENTENCE.search[outcome.cause]; return; }
      const page = outcome;
      for (const hit of page.matches) {
        const li = el("li"), title = el("button", hit.title || "제목 없는 자료");
        title.type = "button";
        title.setAttribute("aria-label", title.textContent + " 원문 열기");
        title.addEventListener("click", () => {
          if (selected && !doc.hidden) void detail.open({ ...selected,
            source: { artifactId: hit.ref.artifactId, revisionId: hit.ref.revisionId } }, title);
        });
        li.append(title, el("p", hit.excerpt));
        appendNoteActions(li, hit.ref, active);
        list.append(li);
      }
      if (page.matches.length) mountAsk(query, page.matches.map(hit => hit.ref), active);
      const method = page.mode === "dense" ? "의미 검색" : "단어 검색";
      status.textContent = page.matches.length ? `${method} 결과 ${page.matches.length}건` : `${method}에서 일치하는 공지나 과제가 없어요.`;
      if (page.pagination && page.pagination.pageCount > 1) {
        const { page: current, pageCount } = page.pagination;
        status.textContent += ` · ${current + 1}/${pageCount}페이지`;
        for (const [label, target] of [["이전 결과", current - 1], ["다음 결과", current + 1]] as const) {
          const button = el("button", label);
          button.type = "button";
          button.disabled = target < 0 || target >= pageCount;
          button.addEventListener("click", () => void run(false, target));
          pages.append(button);
        }
        pages.hidden = false;
      }
      if (page.pagination?.requiresSelectionNarrowing)
        status.textContent += " · 일치하는 자료가 많아 일부 근거만 표시했어요. 노트북의 선택 자료를 나눠 검색해 주세요.";
    } catch (error) {
      if (pending === controller) status.textContent = FAILED_SENTENCE[preparing ? "prepare" : "search"][failure(error).cause];
    } finally {
      if (pending === controller) { pending = null; submit.disabled = prepare.disabled = !selected; }
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); void run(false); });
  prepare.addEventListener("click", () => { void run(true); });
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) reset(); });
  doc.defaultView?.addEventListener("pagehide", reset);
  return reset;
}
