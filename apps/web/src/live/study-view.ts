import { expiredBlock, SESSION_EXPIRED } from "./session-expired.js";
import { loadMappingSummary, type MappingSummaryLoad } from "./alignment-client.js";
import { sectionWords } from "./alignment-review.js";
import type { RecordingMappingSummary } from "../../../../packages/contracts/src/offline-mapping-wire.js";
import type { LiveSource, ViewModel } from "../core/types.js";
import { studyCourseName, studyRowWords } from "./study-words.js";
import { readStudySource, studyBlockLabel, studyExcerpt, studyMarkerLabel, type DraftPin, type StudyEvidence, type StudyMarkerKind } from "./study-drafts.js";
import { HIGHLIGHTER_KINDS, placeMarkers, type MarkerPlacement } from "../../../../packages/contracts/src/study-markers.js";

export function studyPageLink(vm: ViewModel): string {
  return vm.source === "live" && vm.availability.study.state !== "unavailable"
    ? '<a href="#notes/study">복습 노트 보기</a>' : "";
}

/** The same source-backed study page is available in every live notes layout. */
export function renderStudentDrafts(host: HTMLElement, source: LiveSource, announce: (value: string) => void, available: boolean) {
  const doc = host.ownerDocument, snap = source.snapshot(), page = available ? snap.studyDrafts : undefined;
  const overview = snap.overview?.status === "ready" ? snap.overview.courses : null;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string) => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const box = el("article", ""); box.className = "lms-study-drafts";
  box.append(el("h1", "복습 노트"));
  host.replaceChildren(box);
  box.append(offlineMappingBlock(doc, source));
  keepMappingFocus(doc, source);
  if (!page) {
    box.append(el("p", "지금은 복습 노트 초안을 확인할 수 없어요."));
  } else if (!page.drafts.length) {
    box.append(el("p", page.cursor ? "이 페이지에는 초안이 없어요." : "이 페이지에 표시할 복습 노트 초안이 없어요."));
  }
  for (const row of page?.drafts ?? []) {
    const card = el("section", "");
    // U115: the course's name and the week's dates, never the keys; the keys stay as evidence on the line
    const words = studyRowWords(row, overview), meta = el("p", "");
    meta.dataset.studyMeta = ""; meta.dataset.courseKey = row.courseKey; meta.dataset.weekKey = row.weekKey; meta.dataset.revisionId = row.draft.revisionId;
    const course = el("span", words.course);
    if (!words.courseKnown) course.title = row.courseKey;
    meta.append(course, ` · ${words.week} · ${words.status}`);
    card.append(el("h2", row.title), meta, el("p", row.overview));
    const trace = traceTo(doc, card, row.draft, announce);
    // U51.2: a visible legend for the marker kinds on this page (F5-R4: one kind, one meaning)
    const kinds = MARKER_ORDER.filter(k => row.units.some(u => u.markers.some(m => m.kind === k)));
    if (kinds.length) {
      const legend = el("p", "표시: "); legend.dataset.studyLegend = "";
      for (const kind of kinds) { const chip = markerElement(doc, kind, studyMarkerLabel(kind)); chip.removeAttribute("data-study-marker"); legend.append(chip, " "); }
      card.append(legend);
    }
    for (const unit of row.units) {
      const where = placeMarkers(unit.body, unit.markers);
      // U51.1: the whole unit in F5-R2 order, every block labelled by who said it and linked to its 원문
      const section = el("section", "");
      section.append(el("h3", unit.header));
      if (unit.cue) { const cue = el("p", unit.cue); cue.className = "lms-study-cue"; section.append(cue); }
      for (const block of unit.body) {
        const item = el("div", ""), kind = block.evidence ? block.kind : "generated-interpretation";
        item.dataset.studyBlock = ""; item.dataset.studyKind = kind;
        const label = el("small", studyBlockLabel(block));
        const spans = where.placed.filter(p => p.block === unit.body.indexOf(block));
        const text = markedText(doc, kind === "quote" ? "blockquote" : "p", block.text, spans, unit.markers);
        item.append(label, text, ...trace(block.evidence, studyBlockLabel(block)));
        for (const p of spans) if (unit.markers[p.marker]!.kind === "exam-point") {
          const note = el("p", "★ 시험 포인트 · " + unit.markers[p.marker]!.text); note.className = "lms-mk-margin"; note.dataset.markerKind = "exam-point";
          item.append(note);
        }
        section.append(item);
      }
      // every marker opens its evidence; one not found verbatim in the body is listed, never placed at a guess
      const markerItem = (i: number) => {
        const m = unit.markers[i]!, li = el("li", `${studyMarkerLabel(m.kind)} · ${m.text}`); li.dataset.studyMarkerItem = "";
        li.append(" ", ...trace(m.evidence, studyMarkerLabel(m.kind))); return li;
      };
      if (where.placed.length) {
        const list = el("details", ""), items = el("ul", ""); list.dataset.studyMarkerList = "";
        list.append(el("summary", `표시 ${where.placed.length}개의 원문`), items);
        items.append(...where.placed.map(p => markerItem(p.marker))); section.append(list);
      }
      if (where.unplaced.length) {
        const box = el("div", ""), items = el("ul", ""); box.dataset.studyMarkerUnplaced = "";
        box.append(el("p", "본문에서 같은 문장을 찾지 못한 표시예요 · 위치를 짐작해 표시하지 않았어요"), items);
        items.append(...where.unplaced.map(markerItem)); section.append(box);
      }
      section.append(el("p", unit.summary));
      if (unit.readCheck) { const check = el("p", "읽기 확인 · " + unit.readCheck); check.className = "lms-study-readcheck"; section.append(check); }
      for (const point of unit.checkpoints) {
        const item = el("div", ""); item.dataset.studyCheck = "";
        item.append(el("p", point.text), ...trace(point.evidence, "체크포인트")); section.append(item);
      }
      for (const quiz of unit.selfTest) {
        const detail = el("details", ""); detail.dataset.studyQuiz = "";
        detail.append(el("summary", quiz.question), el("p", quiz.answer), ...trace(quiz.evidence, "자기 점검")); section.append(detail);
      }
      card.append(section);
    }
    if (row.publication) card.append(el("p", "확정됨 · 이 초안의 복습 노트를 저장했어요."));
    else if (row.state === "failed" || row.violations.length) {
      card.append(el("p", "검토가 필요한 초안이에요."), ...row.violations.map(text => el("p", text)));
    } else {
      const button = el("button", "길게 눌러 확정"); button.type = "button";
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => { clearTimeout(timer); timer = undefined; };
      const start = (event: Event) => {
        event.preventDefault();
        if (timer !== undefined || button.disabled) return;
        timer = setTimeout(async () => {
          timer = undefined;
          if (!button.isConnected || doc.hidden || !source.confirmStudy) return;
          button.disabled = true;
          const ok = await source.confirmStudy(row.draft);
          button.disabled = false;
          card.querySelector(":scope > .lms-expired")?.remove();
          if (ok === "session_expired") { card.append(expiredBlock(doc)); announce(SESSION_EXPIRED.headline); return; }
          announce(ok ? "복습 노트를 확정했어요." : "확정 상태를 확인하지 못했어요. 현재 초안을 다시 확인해 주세요.");
        }, 900);
      };
      button.addEventListener("pointerdown", event => { if (event.button === 0) start(event); });
      for (const name of ["pointerup", "pointercancel", "pointerleave", "blur"]) button.addEventListener(name, stop);
      button.addEventListener("keydown", event => { if (!event.repeat && (event.key === " " || event.key === "Enter")) start(event); });
      button.addEventListener("keyup", stop);
      card.append(button);
    }
    box.append(card);
  }
  const first = el("button", "목록 처음부터 다시 읽기"); first.type = "button";
  first.onclick = () => { void source.pageStudy?.(); }; box.append(first);
  if (page?.cursor) {
    const more = el("button", "다음 초안 보기"); more.type = "button";
    more.onclick = () => { void source.pageStudy?.(page.cursor!); }; box.append(more);
  }
}

const MARKER_ORDER: readonly StudyMarkerKind[] = ["core-sentence", "memorization", "evidence", "emphasis", "keyword", "exam-point"];
/** One marked span: a highlighter is a <mark>, the underline, circle and star are a <span>; the class carries the colour. */
function markerElement(doc: Document, kind: StudyMarkerKind, text: string): HTMLElement {
  const node = doc.createElement(HIGHLIGHTER_KINDS.has(kind) ? "mark" : "span");
  node.className = `lms-mk lms-mk--${kind}`; node.dataset.studyMarker = ""; node.dataset.markerKind = kind; node.textContent = text;
  return node;
}
/** A block's text with its placed markers. Each marked span is followed by its label in words for assistive technology
 *  (colour is never the only signal; the legend shows the same words). */
function markedText(doc: Document, tag: "p" | "blockquote", text: string, spans: readonly MarkerPlacement[],
  markers: readonly { kind: StudyMarkerKind; text: string }[]): HTMLElement {
  const out = doc.createElement(tag);
  let at = 0;
  for (const p of [...spans].sort((a, b) => a.start - b.start)) {
    const kind = markers[p.marker]!.kind, said = doc.createElement("span");
    said.className = "lms-sr"; said.dataset.markerLabel = ""; said.textContent = `(${studyMarkerLabel(kind)})`;
    out.append(text.slice(at, p.start), markerElement(doc, kind, text.slice(p.start, p.end)), said);
    at = p.end;
  }
  out.append(text.slice(at));
  return out;
}

/** U51.1: the 원문 link of one block. A page anchor is named (교재 p.N) without a read; any other evidence opens one
 *  source region per draft card, read through the draft that cites it, with the cited span marked. Closing it returns
 *  focus to the block's button. A block without evidence gets no link. */
function traceTo(doc: Document, card: HTMLElement, draft: DraftPin, announce: (value: string) => void) {
  let region: HTMLElement | null = null, pending = 0;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => { const n = doc.createElement(tag); n.textContent = text; return n; };
  return (evidence: StudyEvidence, what: string): HTMLElement[] => {
    if (!evidence) return [];
    if (evidence.anchor.kind === "page") return [el("span", `교재 p.${evidence.anchor.page}`)];
    const open = el("button", "원문 보기"); open.type = "button";
    open.setAttribute("aria-label", `${what} 원문 보기`);
    open.addEventListener("click", async () => {
      const ticket = ++pending;
      region?.remove();
      const box = el("section"), heading = el("h4", "원문"), status = el("p", "원문을 불러오고 있어요…"), close = el("button", "원문 닫기");
      box.dataset.studySource = ""; box.setAttribute("role", "region"); box.setAttribute("aria-label", "선택한 블록의 원문");
      heading.tabIndex = -1; status.setAttribute("role", "status"); close.type = "button";
      close.addEventListener("click", () => { box.remove(); if (region === box) region = null; if (open.isConnected) open.focus(); });
      box.append(heading, status, close);
      (open.closest("[data-study-block], [data-study-check], [data-study-quiz], [data-study-marker-item]") ?? card).after(box);
      region = box; heading.focus();
      const source = await readStudySource(fetch, draft, evidence);
      if (ticket !== pending || !box.isConnected) return;
      if (source === "session_expired") { status.replaceWith(expiredBlock(doc)); announce(SESSION_EXPIRED.headline); return; }
      if (!source) { status.textContent = "이 원문을 지금 열 수 없어요. 저장된 원문이 바뀌었거나 지워졌을 수 있어요."; return; }
      const part = studyExcerpt(source, evidence.anchor)!;
      heading.textContent = `원문 · ${source.title}`;
      const quote = el("p"); quote.append(part.before);
      if (part.mark) quote.append(el("mark", part.mark));
      quote.append(part.after);
      status.replaceWith(quote);
    });
    return [open];
  };
}

// U48.1: 교재 위치 · 오프라인 매핑, one line per attributed recording. The review
// button carries data-align-review, which the option C notes view opens as the
// existing alignment review dialog. Read only.
//
// The notes page re-renders many times as live data arrives, and each render
// rebuilds the drafts host. The block is therefore one element per live source,
// moved into each new render rather than rebuilt, and its rows are updated in
// place by recording: the 매핑 검토 button a student opened the review from
// stays the same connected element, so focus can return to it on close. The
// summary is read once and refreshed only when a render finds it older than
// REFRESH_MS, not on every render.
const REFRESH_MS = 30_000;
interface MappingBlock {
  block: HTMLElement; status: HTMLElement; list: HTMLElement; rows: Map<string, HTMLLIElement>;
  fetchedAt: number; last: MappingSummaryLoad | null;
  /** U123: the ready overview's courses, or null when it cannot be read (studyCourseName names a course from it). */
  courses: readonly { id: string; name: string }[] | null;
  /** The control focused inside the block, until the student puts focus or a pointer elsewhere on the page. */
  focused: HTMLElement | null;
}
const blocks = new WeakMap<LiveSource, MappingBlock>();
const loadWords: Record<Exclude<MappingSummaryLoad["state"], "ready">, string> = {
  offline: "오프라인이에요. 연결되면 교재 위치를 다시 불러와요.",
  reauth_required: "다시 로그인해야 교재 위치를 볼 수 있어요.",
  unavailable: "교재 위치를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.",
};
const stateWords: Record<Exclude<RecordingMappingSummary["state"], "mapped">, string> = {
  "awaiting-transcript": "전사가 끝나면 교재 위치를 찾아요.",
  pending: "교재 위치를 찾고 있어요.",
  "no-material": "이 과목에서 수집한 교재 자료가 아직 없어 위치를 찾지 못했어요.",
  failed: "교재 위치를 찾지 못했어요. 녹음의 과목·수업 지정을 확인해 주세요.",
};

function show(b: MappingBlock, result: MappingSummaryLoad): void {
  const doc = b.block.ownerDocument;
  b.last = result;
  if (result.state !== "ready") { b.status.textContent = loadWords[result.state]; b.list.replaceChildren(); b.rows.clear(); return; }
  b.status.textContent = result.recordings.length ? `과목·수업을 지정한 녹음 ${result.recordings.length}개` : "과목·수업을 지정한 녹음이 아직 없어요.";
  const keep = new Set(result.recordings.map(r => r.recording));
  for (const [key, row] of b.rows) if (!keep.has(key)) { row.remove(); b.rows.delete(key); }
  for (const r of result.recordings) {
    let row = b.rows.get(r.recording);
    if (!row) {
      row = doc.createElement("li");
      row.append(doc.createElement("b"), doc.createElement("div"));
      b.rows.set(r.recording, row);
    }
    // U123: the course's name, 지금 시간표에 없는 과목 once dropped, or 과목 이름 모름; never its key
    row.querySelector("b")!.textContent = `${studyCourseName(r.courseKey, b.courses)} · ${r.date}`;
    row.querySelector("div")!.textContent = r.state === "mapped"
      ? [r.page === null ? "교재 위치 (쪽 정보 없음)" : "교재 p." + r.page, sectionWords(r.section), `미해결 ${r.unresolved}`]
        .filter(Boolean).join(" · ") : stateWords[r.state];
    const review = row.querySelector<HTMLButtonElement>("button[data-align-review]");
    if (r.state === "mapped" && !review) {
      const button = doc.createElement("button");
      button.type = "button"; button.className = "tag line"; button.textContent = "매핑 검토";
      button.setAttribute("data-align-review", "");
      row.append(button);
    } else if (r.state !== "mapped") review?.remove();
    b.list.append(row); // re-appending keeps the summary's order without replacing the row
  }
}

/** U123: a re-render moves the kept block into a new host, and moving an element drops its focus to <body>. When that
 *  happened to a control inside the block (the 매핑 검토 opener focus returned to), it gets its focus back. */
function keepMappingFocus(doc: Document, source: LiveSource): void {
  const b = blocks.get(source), target = b?.focused;
  if (target?.isConnected && b!.block.contains(target) && (doc.activeElement === null || doc.activeElement === doc.body))
    target.focus({ preventScroll: true });
}

function offlineMappingBlock(doc: Document, source: LiveSource): HTMLElement {
  let b = blocks.get(source);
  if (!b || b.block.ownerDocument !== doc) {
    const block = doc.createElement("section"), title = doc.createElement("h2"), status = doc.createElement("p"), list = doc.createElement("ul");
    block.className = "lms-offline-map"; title.id = "lms-offline-map-title"; title.textContent = "교재 위치 · 오프라인 매핑";
    block.setAttribute("aria-labelledby", title.id);
    status.setAttribute("role", "status"); status.textContent = "교재 위치를 불러오고 있어요.";
    block.append(title, status, list);
    const kept: MappingBlock = b = { block, status, list, rows: new Map(), fetchedAt: 0, last: null, courses: null, focused: null };
    blocks.set(source, b);
    block.addEventListener("focusin", e => { kept.focused = e.target as HTMLElement; });
    const away = (e: Event) => { if (!block.contains(e.target as Node)) kept.focused = null; };
    doc.addEventListener("focusin", away); doc.addEventListener("pointerdown", away);
  }
  const overview = source.snapshot().overview;
  b.courses = overview?.status === "ready" ? overview.courses : null;
  if (b.last) show(b, b.last);
  if (Date.now() - b.fetchedAt >= REFRESH_MS) {
    const current = b;
    current.fetchedAt = Date.now();
    void loadMappingSummary(fetch.bind(globalThis)).then(result => show(current, result),
      () => show(current, { state: "unavailable" }));
  }
  return b.block;
}
