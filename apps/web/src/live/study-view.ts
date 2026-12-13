import { expiredBlock, SESSION_EXPIRED } from "./session-expired.js";
import { loadMappingSummary, type MappingSummaryLoad } from "./alignment-client.js";
import { sectionWords } from "./alignment-review.js";
import type { RecordingMappingSummary } from "../../../../packages/contracts/src/offline-mapping-wire.js";
import type { LiveSource, ViewModel } from "../core/types.js";

export function studyPageLink(vm: ViewModel): string {
  return vm.source === "live" && vm.availability.study.state !== "unavailable"
    ? '<a href="#notes/study">복습 노트 보기</a>' : "";
}

/** The same source-backed study page is available in every live notes layout. */
export function renderStudentDrafts(host: HTMLElement, source: LiveSource, announce: (value: string) => void, available: boolean) {
  const doc = host.ownerDocument, page = available ? source.snapshot().studyDrafts : undefined;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string) => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const box = el("article", ""); box.className = "lms-study-drafts";
  box.append(el("h1", "복습 노트"));
  host.replaceChildren(box);
  box.append(offlineMappingBlock(doc, source));
  if (!page) {
    box.append(el("p", "지금은 복습 노트 초안을 확인할 수 없어요."));
  } else if (!page.drafts.length) {
    box.append(el("p", page.cursor ? "이 페이지에는 초안이 없어요." : "이 페이지에 표시할 복습 노트 초안이 없어요."));
  }
  for (const row of page?.drafts ?? []) {
    const card = el("section", "");
    card.append(el("h2", row.title), el("p", row.courseKey + " · " + row.weekKey),
      el("p", row.overview), el("small", "초안 " + row.draft.revisionId));
    for (const unit of row.units) {
      const section = el("section", "");
      section.append(el("h3", unit.header), el("p", unit.summary));
      for (const point of unit.checkpoints) section.append(el("p", point.text));
      for (const quiz of unit.selfTest) {
        const detail = el("details", ""); detail.append(el("summary", quiz.question), el("p", quiz.answer)); section.append(detail);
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
  fetchedAt: number; last: MappingSummaryLoad | null; names: ReadonlyMap<string, string>;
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
    row.querySelector("b")!.textContent = `${b.names.get(r.courseKey) ?? r.courseKey} · ${r.date}`;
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

function offlineMappingBlock(doc: Document, source: LiveSource): HTMLElement {
  let b = blocks.get(source);
  if (!b || b.block.ownerDocument !== doc) {
    const block = doc.createElement("section"), title = doc.createElement("h2"), status = doc.createElement("p"), list = doc.createElement("ul");
    block.className = "lms-offline-map"; title.id = "lms-offline-map-title"; title.textContent = "교재 위치 · 오프라인 매핑";
    block.setAttribute("aria-labelledby", title.id);
    status.setAttribute("role", "status"); status.textContent = "교재 위치를 불러오고 있어요.";
    block.append(title, status, list);
    b = { block, status, list, rows: new Map(), fetchedAt: 0, last: null, names: new Map() };
    blocks.set(source, b);
  }
  const overview = source.snapshot().overview;
  b.names = new Map(overview?.status === "ready" ? overview.courses.map(c => [c.id, c.name]) : []);
  if (b.last) show(b, b.last);
  if (Date.now() - b.fetchedAt >= REFRESH_MS) {
    const current = b;
    current.fetchedAt = Date.now();
    void loadMappingSummary(fetch.bind(globalThis)).then(result => show(current, result),
      () => show(current, { state: "unavailable" }));
  }
  return b.block;
}
