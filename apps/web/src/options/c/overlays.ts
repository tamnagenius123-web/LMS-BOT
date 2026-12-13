// Option C 「크롬」 — overlays from trial C js/overlays.js: the ⌘K command bar (M7: opacity-only on the keyboard,
// origin-aware from a button; the agent row thinks in place), the ⌘J agent panel (now · needs · fleet · activity
// with per-turn undo · usage · 연결), and the login hand-off sheet (M6). The sheet never shows or collects a
// credential: it explains, points at the school page and asks core to verify independently.
import type { ViewModel } from "../../core/types.js";
import type { AppC } from "./app.js";
import { afterOverlayPops, overlayClosed, overlayOpened } from "../../core/back.js";
import { $, $$, anim, cState, closest, done, E, esc, exitAnim, focusable, I, keepFocus, must, reduced, statusTag, wait } from "./kit.js";
import { agentNow, agentState, courseWord, headOf, lmsSession, measuredRatio, schoolSilent, usageHTML } from "./shell.js";
import { ASK_SENTENCE, askNotebookQuestion, askRequestIds, FAILED_SENTENCE, searchCourseMaterials, type SearchHit, type SearchOutcome } from "../../memory/course-search.js";
import { fallbackNodes, renderGeneratedAnswer } from "../../memory/notebook-answer-view.js";
import { mountSourceDetail } from "../../memory/source-detail.js";
import { expiredBlock } from "../../live/session-expired.js";
import { originalRefusedLine, PALETTE_QUERY_MAX, paletteSearchView, trackNotebookSelection, type PaletteSearchState } from "./palette-search.js";

interface Row { g: string; ic: string; lb: string; sub?: string; k: string; agent?: boolean; disabled?: boolean; run: (row: HTMLElement, label: string) => void;
  /** DP04.16 search rows: kept through the free-text filter (`keep`) and run without closing the palette (`stay`). */
  keep?: boolean; stay?: boolean; hit?: boolean; ask?: boolean }

/** Live ⌘K '에이전트에게 묻기': only the agent paths that exist on the normal URL — the board's note quiz
 *  (board-quiz.ts, [data-live-quiz]), the course-note summary proposal (설정 · 강의 노트) and the study-draft page.
 *  Each is enabled only when core says it can work; otherwise it stays listed, disabled, with core's reason. */
export interface AskRow { id: "quiz" | "note-summary" | "study"; lb: string; sub: string; enabled: boolean }
export function liveAskRows(vm: ViewModel): AskRow[] {
  const agent = agentState(vm), c = vm.availability.courses, st = vm.availability.study;
  const why = agent.tone !== "ok" ? agent.reason : c.state !== "ok" ? headOf(c.reason) || "시간표에서 과목을 확인한 뒤 쓸 수 있어요" : "";
  return [
    { id: "quiz", lb: "강의 노트로 보드 퀴즈 제안 받기", sub: why || "보드 · 저장한 노트를 골라 보내요 · 제안만", enabled: !why },
    { id: "note-summary", lb: "강의 노트 요약 제안 받기", sub: why || "설정 · 과목별 강의 노트에서 · 제안만", enabled: !why },
    { id: "study", lb: "복습 노트 초안 보기", sub: st.state === "unavailable" ? st.reason : "노트 · 확인한 리비전만 게시돼요", enabled: st.state !== "unavailable" },
  ];
}
const ic = {
  go: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  redo: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12.5 6.5A5 5 0 1 0 13 10" stroke-linecap="round"/><path d="M13 3v3.5H9.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  key: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>',
  board: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2.5" width="12" height="11" rx="2"/></svg>',
  link: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6.5 9.5 9.5 6.5M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" stroke-linecap="round"/></svg>',
  orb: '<span class="orb orb-ic"></span>',
  gear: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2" stroke-linecap="round"/></svg>',
};

export function initOverlays(app: AppC) {
  const { ctx, life } = app;
  const m = () => app.m();

  // ---------------- ⌘K ----------------
  let cmd: HTMLElement | null = null, sel = 0, filtered: (Row & { i: number; free?: boolean })[] = [];
  let opener: HTMLElement | null = null; // focus goes back here on every close (#859)
  let cmdEntry = 0; // the palette's history entry (back.ts)
  // DP04.16 live search: the latest notebook pin from 설정, this query's search, and its in-palette original/answer host.
  const notebook = trackNotebookSelection(document);
  let search: { query: string; state: PaletteSearchState; hits: SearchHit[] } | null = null;
  let searchCtl: AbortController | null = null;
  let detail: ReturnType<typeof mountSourceDetail> | null = null;
  // U70: originals the server would not open for this search (404), and the status line that names the last one.
  let unopenable = new Set<string>(), notice: string | null = null;
  const refKey = (r: { artifactId: string; revisionId: string }) => `${r.artifactId}\n${r.revisionId}`;
  const out = () => $("#c-cmdk-out");
  function searchState(q: string): PaletteSearchState {
    if (!notebook.current()) return { phase: "no-notebook", query: q };
    return search?.query === q ? search.state : { phase: "idle", query: q };
  }
  function searchRows(q: string): Row[] {
    return paletteSearchView(searchState(q)).rows.map(r => r.kind === "hit" && search?.hits[r.index ?? -1] &&
      unopenable.has(refKey(search.hits[r.index ?? -1]!.ref)) ? { ...r, sub: "원문을 열 수 없어요", disabled: true } : r).map(r => ({
      g: "내 공지·과제", ic: r.kind === "ask" ? ic.orb : I.search, lb: r.lb, sub: r.sub, k: r.disabled ? "" : "↵", disabled: r.disabled,
      keep: true, stay: r.kind !== "pick-notebook", hit: r.kind === "hit", ask: r.kind === "ask",
      run: r.kind === "pick-notebook" ? () => { ctx.go("settings"); life.timeout(() => {
        const s = [...document.querySelectorAll<HTMLElement>("summary")].find(x => x.textContent === "노트북 자료 선택");
        s?.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); s?.focus({ preventScroll: true }); }, 360); }
        : r.kind === "search" ? () => void runSearch(q) : r.kind === "ask" ? () => void runAsk(q) : () => openHit(r.index ?? 0) }));
  }
  function resetSearch() {
    searchCtl?.abort(); searchCtl = null; search = null; detail?.clear(); unopenable = new Set(); notice = null;
    out()?.replaceChildren();
  }
  async function runSearch(q: string) {
    const pin = notebook.current(); if (!pin) return;
    resetSearch();
    const ctl = searchCtl = new AbortController();
    search = { query: q, state: { phase: "searching", query: q }, hits: [] }; renderRows(false);
    let outcome: SearchOutcome;
    try { outcome = await searchCourseMaterials(pin, { query: q }, fetch, ctl.signal); } catch { return; } // closed or replaced
    if (ctl !== searchCtl || !cmd) return;
    search = { query: q, state: { phase: "done", query: q, outcome }, hits: outcome.kind === "results" ? outcome.matches : [] };
    renderRows(false);
    const first = filtered.findIndex(r => r.hit); if (first >= 0) setSel(first);
  }
  function openHit(index: number) {
    const pin = notebook.current(), hit = search?.hits[index], input = $<HTMLInputElement>("#c-cmdk-q");
    if (!pin || !hit || !detail || !input) return;
    if (notice) { notice = null; renderRows(false); }
    void detail.open({ ...pin, source: { artifactId: hit.ref.artifactId, revisionId: hit.ref.revisionId } }, input);
  }
  function refused(outcome: Exclude<SearchOutcome, { kind: "results" }>, q: string) {
    if (searchCtl) { search = { query: q, state: { phase: "done", query: q, outcome }, hits: [] }; renderRows(false); }
  }
  /** U70: an original the server refused. Its pane has already closed. 404 is that one source (named, its row off, the
   *  other hits kept); 401 is the shared expired block, hits and answer kept for after 다시 로그인; 403 and 409 are about
   *  the account or the notebook selection, so the search itself ends in that sentence. */
  function originalRefused(status: number, src: { artifactId: string; revisionId: string }) {
    if (!searchCtl || !search) return;
    if (status === 404) {
      const hit = search.hits.find(h => refKey(h.ref) === refKey(src));
      unopenable.add(refKey(src)); notice = originalRefusedLine(hit ? hit.title || "제목 없는 자료" : null);
      renderRows(false); return;
    }
    const host = out();
    if (status === 401) {
      const block = expiredBlock(document); block.querySelector("button")?.classList.add("btn", "btn-xs"); // as 설정's AI key does
      host?.querySelector(".lms-expired")?.remove(); host?.prepend(block); return;
    }
    host?.replaceChildren();
    refused({ kind: "denied", status: status === 409 ? 409 : 403 }, search.query);
  }
  // U101: one request id per question across the palette's retries, so a slow answer is read back, never paid twice
  const askIds = askRequestIds();
  /** MY07.3 ask over the hits on screen: a generated answer shows its citations; a passages-only reply says it is one. */
  async function runAsk(q: string) {
    const pin = notebook.current(), host = out(), hits = search?.hits ?? [], ctl = searchCtl, done = search?.state;
    if (!pin || !host || !hits.length || !ctl || done?.phase !== "done" || done.asking) return;
    const note = document.createElement("p"); note.className = "cmdk-status"; note.setAttribute("role", "status");
    note.textContent = "원문 인용으로 답변을 만들고 있어요…"; host.replaceChildren(note);
    // U69: the ask row is disabled (답변 만드는 중) until this answer settles, so a question is sent once
    const asking = (on: boolean) => {
      if (ctl !== searchCtl || !cmd || search?.state.phase !== "done") return;
      search = { ...search, state: { ...search.state, asking: on } }; renderRows(false);
      const k = filtered.findIndex(r => r.ask); if (k >= 0) setSel(k);
    };
    asking(true);
    const refs = hits.map(h => h.ref);
    const outcome = await askNotebookQuestion(pin, q, refs, fetch, ctl.signal, askIds.for(pin, q, refs)).catch(() => null);
    if (outcome) askIds.settle(outcome);
    asking(false);
    if (!outcome || ctl !== searchCtl || !cmd) return;
    if (outcome.kind === "pending" || outcome.kind === "closed") { note.textContent = ASK_SENTENCE[outcome.kind]; return; }
    const openCited = (c: { evidence: { artifactId: string; revisionId: string; anchor: { start: number; end: number } }; quote: string }, chip: HTMLElement) => {
      if (notice) { notice = null; renderRows(false); }
      void detail?.open({ ...pin, source: { artifactId: c.evidence.artifactId, revisionId: c.evidence.revisionId } }, chip,
        { start: c.evidence.anchor.start, end: c.evidence.anchor.end, quote: c.quote });
    };
    if (outcome.kind === "generated") { note.textContent = "원문 인용으로 만든 답변이에요. 문장마다 근거 원문을 열 수 있어요. Tab으로 근거로 이동해요.";
      host.append(renderGeneratedAnswer(document, outcome.answer.answer, openCited)); return; }
    if (outcome.kind === "passages_only") {
      // U88: an own-key stop says which (BK11.1's line with 키 설정 열기 or its wait), never the daily cap.
      note.replaceChildren(...fallbackNodes(document, outcome.reason, outcome.retryAfterSeconds), " Tab으로 인용 원문으로 이동해요.");
      for (const p of outcome.passages) {
        const quote = document.createElement("blockquote"), go = document.createElement("button");
        quote.textContent = p.quote; go.type = "button"; go.className = "btn-link"; go.textContent = "인용 원문 열기";
        go.addEventListener("click", () => openCited(p, go)); host.append(quote, go);
      }
      return;
    }
    if (outcome.kind === "denied") { note.textContent = paletteSearchView({ phase: "done", query: q, outcome }).status; return; }
    note.textContent = FAILED_SENTENCE.answer[outcome.cause];
  }
  function rows(): Row[] {
    const vm = m(), go = (v: Parameters<typeof ctx.go>[0], sub?: string) => () => ctx.go(v, sub ?? null);
    const failed = vm.courses.find(c => c.status === "failed"), live = vm.source === "live";
    const first = live ? vm.notes.pages[vm.notes.defaultId] : undefined;
    const out: Row[] = [
      // live: only the student's own pages (none until notes can be made); preview: the story's lecture and review notes
      ...(live ? first ? [{ g: "최근", ic: I.file, lb: first.title, sub: first.kind, k: "↵", run: go("notes", first.id) }] : []
        : [{ g: "최근", ic: I.file, lb: vm.notes.pages["lec13"]?.title ?? "강의 노트", sub: "강의 노트", k: "↵", run: go("notes", "lec13") },
          // V-13: with no draft this run the row says so (the page shows the empty state, never a draft to confirm)
          { g: "최근", ic: I.file, lb: vm.notes.pages[vm.study.noteId]?.title ?? "복습 노트", sub: `복습 노트 · ${vm.study.state === "none" ? "초안 아직 없음" : vm.study.confirmed ? "확정" : "초안"}`, k: "↵", run: go("notes", "study") }]),
      { g: "최근", ic: ic.board, lb: vm.board.title, sub: vm.board.subtitle, k: "↵", run: go("board") },
      { g: "이동", ic: ic.go, lb: "오늘", k: "G T", run: go("today") },
      { g: "이동", ic: ic.go, lb: "보드", k: "G B", run: go("board") },
      { g: "이동", ic: ic.go, lb: "노트", k: "G N", run: go("notes") },
      { g: "이동", ic: ic.go, lb: "캘린더", k: "G C", run: go("calendar") },
      { g: "이동", ic: ic.go, lb: "과목", k: "G K", run: go("courses") },
      { g: "이동", ic: ic.go, lb: "설정", sub: live ? "학생 계정 · 세션 · 화면" : "세션 · 권한 · 화면", k: "G S", run: go("settings") },
      { g: "실행", ic: I.plus, lb: "자료 추가", sub: "공지·강의노트 붙여넣기", k: "", run: () => ctx.actions.materials.openAdd() },
      { g: "실행", ic: I.file, lb: "자료함", sub: `이 브라우저에 저장한 자료 ${vm.materials.length}`, k: "", run: () => ctx.actions.materials.open("") },
      { g: "실행", ic: I.plus, lb: "새 스티키", sub: "보드", k: "S", run: () => { ctx.go("board"); life.timeout(() => app.cmds.addSticky?.(), 360); } },
    ];
    if (vm.run.handoff.phase === "waiting") out.push({ g: "실행", ic: ic.key, lb: "로그인 이어받기", sub: vm.courses.filter(c => c.status === "awaiting-auth").map(c => c.name).join(" · "), k: "L", run: () => app.overlays.takeover.open() });
    // the row goes where the need goes: an account need opens the connection gate in place, a retry need 설정
    if (live && vm.needs[0]) { const top = vm.needs[0], t = top.target; out.splice(0, 0, { g: "지금 필요해요", ic: top.key === "retry" ? ic.redo : ic.key, lb: top.title, sub: top.primary, k: "",
      run: t.kind === "connect" ? () => ctx.ui.openConnect() : t.kind === "view" ? go(t.view, t.sub) : go("settings") }); }
    if (failed) out.push({ g: "실행", ic: ic.redo, lb: "다시 수집", sub: live ? `실패한 과목 · 설정에서` : `${failed.name}만`, k: "R", run: () => ctx.actions.run.retry(failed.id) });
    out.push({ g: "실행", ic: ic.link, lb: "연결", sub: live ? "학생 계정 연결 · 설정에서" : "LMS 연결 · 세션 · 경로", k: "", run: () => ctx.ui.openConnections() });
    if (live) {
      // live: the real proposal paths (no scripted thinking, no made-up evidence); unusable ones stay, disabled, with why
      const runAsk: Record<AskRow["id"], () => void> = {
        quiz: () => { ctx.go("board"); life.timeout(() => $<HTMLButtonElement>("[data-live-quiz]")?.click(), 360); },
        "note-summary": () => { ctx.go("settings"); life.timeout(() => { const n = $(".course-notes"); n?.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); n?.querySelector<HTMLElement>("select, button")?.focus({ preventScroll: true }); }, 360); },
        study: () => ctx.go("notes", "study"),
      };
      for (const a of liveAskRows(vm)) out.push({ g: "에이전트에게 묻기", ic: ic.orb, agent: true, disabled: !a.enabled, lb: a.lb, sub: a.sub, k: a.id === "quiz" ? "⌘↵" : "", run: runAsk[a.id] });
      return out;
    }
    out.push({ g: "실행", ic: ic.gear, lb: "설정 패널", sub: "⌘J · 세션 · 권한 · 화면", k: "", run: () => app.overlays.panel.toggle(true, "conn") });
    out.push({ g: "에이전트에게 묻기", ic: ic.orb, agent: true, lb: "퀴즈 3 범위로 연습문제 3개 만들어 줘", sub: "보드에 카드로 · 제안", k: "⌘↵", run: (row, label) => void agentRun(row, label) });
    out.push({ g: "에이전트에게 묻기", ic: ic.orb, agent: true, lb: "이 보드 주제별로 묶어 줘", sub: "보드 정리 · 제안", k: "", run: () => close(() => { ctx.go("board"); life.timeout(() => app.cmds.tidy?.(), 480); }) });
    return out;
  }
  function open(o: { from?: HTMLElement | null; q?: string } = {}) {
    if (cmd) return;
    const active = document.activeElement;
    opener = o.from ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    const scrim = must("#c-cmdk"); scrim.hidden = false; scrim.inert = false;
    scrim.innerHTML = `<div class="cmdk" role="dialog" aria-modal="true" aria-label="찾기 · 실행 · 묻기">
      <div class="cmdk-in">${I.search}<input id="c-cmdk-q" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-label="찾기 · 실행 · 묻기" placeholder="무엇이든 물어보세요, / 로 기능" autocomplete="off" aria-controls="c-cmdk-list" maxlength="${PALETTE_QUERY_MAX}" value="${esc((o.q ?? "").slice(0, PALETTE_QUERY_MAX))}"><kbd>esc</kbd></div>
      <p class="cmdk-status" id="c-cmdk-status" role="status"></p>
      <div class="cmdk-list" id="c-cmdk-list" role="listbox" aria-label="결과"><div class="cmdk-hl" id="c-cmdk-hl"></div></div>
      <div class="cmdk-out" id="c-cmdk-out" aria-live="polite"></div><div class="cmdk-detail" id="c-cmdk-detail"></div>
      <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 고르기</span><span><kbd>↵</kbd> 실행</span><span><kbd>⌘↵</kbd> 에이전트에게</span><span class="cmdk-note">에이전트는 제출하지 않아요</span></div></div>`;
    cmd = must(".cmdk", scrim);
    cmdEntry = overlayOpened(() => close(undefined, true)); // Back closes the palette and keeps the view
    detail = mountSourceDetail(must("#c-cmdk-detail", cmd), fetch, originalRefused);
    cmd.addEventListener("keydown", e => {
      if (e.target === $("#c-cmdk-q")) return; // the input's own keys() handles it
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") tabWithin(e);
    });
    if (!o.from) anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: E.linear }); // keyboard: opacity only
    else {
      const r = o.from.getBoundingClientRect(), c = cmd.getBoundingClientRect();
      cmd.style.transformOrigin = `${r.left + r.width / 2 - c.left}px ${r.top + r.height / 2 - c.top}px`;
      anim(cmd, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: 200, ease: E.sheet });
      anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 200 });
    }
    const inp = must<HTMLInputElement>("#c-cmdk-q"); inp.focus();
    inp.addEventListener("input", () => { if (search && search.query !== inp.value.trim()) resetSearch(); renderRows(true); });
    inp.addEventListener("keydown", keys);
    scrim.onpointerdown = e => { if (e.target === scrim) close(); };
    scrim.onmousedown = e => { if (e.target === scrim) e.preventDefault(); }; // the scrim's own click must not blur the restored opener
    renderRows(false);
  }
  function renderRows(animate: boolean) {
    const list = $("#c-cmdk-list"), inp = $<HTMLInputElement>("#c-cmdk-q"); if (!list || !inp) return;
    const q = inp.value.trim(), live = m().source === "live", all = [...(live && q ? searchRows(q) : []), ...rows()];
    const before = new Map($$(".cmdk-row", list).map(r => [r.dataset.lb ?? "", r.getBoundingClientRect()]));
    filtered = all.map((r, i) => ({ ...r, i })).filter(r => !q || r.keep || (r.agent && !live) || (r.lb + (r.sub ?? "")).includes(q));
    // preview: a free question becomes the first agent row; the tidy row only shows without a query. Live has no
    // free-question path, so its ask rows filter like any other row and keep their own labels.
    if (q && !live) filtered = filtered.map(r => r.agent && r.k === "⌘↵" && q.length > 1 ? { ...r, lb: q, free: true } : r).filter(r => !(r.agent && r.k === ""));
    let g = "", out = "";
    filtered.forEach((r, k) => {
      if (r.g !== g) { g = r.g; out += `<div class="cmdk-g">${esc(g)}</div>`; }
      out += `<button class="cmdk-row${r.disabled ? " off" : ""}" role="option" id="c-cmdk-o${k}" tabindex="-1" data-k="${k}" data-lb="${esc(r.lb)}" type="button"${r.disabled ? ' aria-disabled="true"' : ""}><span class="ic ${r.agent ? "agent" : ""}">${r.ic}</span><span class="lb">${esc(r.lb)}${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span>${r.k && !r.disabled ? `<kbd>${esc(r.k)}</kbd>` : ""}</button>`;
      if (r.agent && k === filtered.findIndex(x => x.agent) && m().source !== "live") out += `<div class="cmdk-preview"><span class="ci-chip"><span class="ci-dots"><b></b><b></b><b class="off"></b></span>건드리는 것 <span class="num">보드 1</span> · 예상 <span class="num">US$0.02</span> · 근거 <span class="num">퀴즈 3 공지 + 전사 31:05</span></span></div>`;
    });
    // one persistent live region outside the listbox (a listbox owns options only); text set only when it changes
    const said = live && q ? notice ?? paletteSearchView(searchState(q)).status : "", line = $("#c-cmdk-status");
    if (line && line.textContent !== said) line.textContent = said;
    list.innerHTML = `<div class="cmdk-hl" id="c-cmdk-hl"></div>` + out;
    $$(".cmdk-row", list).forEach(b => {
      b.addEventListener("pointermove", () => setSel(Number(b.dataset.k)));
      b.addEventListener("mousedown", e => e.preventDefault()); // combobox: pressing an option keeps focus on the input
      b.addEventListener("click", () => choose(Number(b.dataset.k)));
    });
    if (animate && !reduced()) $$(".cmdk-row", list).forEach(r => { const a = before.get(r.dataset.lb ?? ""); if (!a) return; const dy = a.top - r.getBoundingClientRect().top; if (Math.abs(dy) > 1) anim(r, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { dur: 280, ease: E.io }); });
    if (!filtered.length) list.insertAdjacentHTML("beforeend", '<p class="cmdk-empty" role="status">맞는 항목이 없어요</p>');
    const firstPlain = filtered.findIndex(r => !r.agent);
    setSel(q && firstPlain >= 0 ? firstPlain : 0, true);
  }
  function setSel(k: number, instant = false) {
    sel = Math.max(0, Math.min(k, filtered.length - 1));
    const rs = $$(".cmdk-row"); rs.forEach((r, i) => r.setAttribute("aria-selected", String(i === sel)));
    const r = rs[sel], hl = $("#c-cmdk-hl"), inp = $("#c-cmdk-q");
    if (r) inp?.setAttribute("aria-activedescendant", r.id); else inp?.removeAttribute("aria-activedescendant");
    if (!r || !hl) return;
    if (instant) hl.style.transition = "none";
    hl.style.transform = `translateY(${r.offsetTop}px)`;
    if (instant) { void hl.offsetWidth; hl.style.transition = ""; }
    r.scrollIntoView({ block: "nearest" });
  }
  /** U71: the answer's citation buttons and the opened original's controls, in page order after the input. */
  const answerStops = () => cmd ? [...cmd.querySelectorAll<HTMLElement>("#c-cmdk-out button, #c-cmdk-out a[href], #c-cmdk-detail button, #c-cmdk-detail a[href]")]
    .filter(b => !(b as HTMLButtonElement).disabled && b.getClientRects().length > 0) : [];
  /** The palette is modal: Tab cycles the input and an answer's citations (the rows stay options of the input, reached by
   *  the arrow keys). With no answer on screen focus stays on the input. */
  function tabWithin(e: KeyboardEvent) {
    e.preventDefault();
    const input = $<HTMLInputElement>("#c-cmdk-q"), all = [...(input ? [input] : []), ...answerStops()];
    if (all.length < 2) { input?.focus(); return; }
    const at = Math.max(0, all.indexOf(document.activeElement as HTMLElement));
    all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]!.focus();
  }
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") tabWithin(e);
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel(sel + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel(sel - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (e.metaKey || e.ctrlKey) { const k = filtered.findIndex(r => r.agent && !r.disabled); choose(k >= 0 ? k : sel); } else choose(sel); }
  }
  function choose(k: number) {
    const r = filtered[k], row = $$(".cmdk-row")[k]; if (!r || !row) return;
    if (r.disabled) { setSel(k); ctx.ui.announce(r.sub ?? ""); return; }
    if (r.agent && !app.live()) { r.run(row, r.lb); return; }
    if (r.stay) { $<HTMLInputElement>("#c-cmdk-q")?.focus({ preventScroll: true }); r.run(row, r.lb); return; } // stays open: no history pop
    close(() => r.run(row, r.lb)); // the row's action (often a navigation) runs once the palette's history entry is popped
  }
  /** Closes and gives focus back to the control that opened it (Esc, outside click, a chosen row: the row's action
   *  runs after this, so a dialog it opens takes focus from there). The fading scrim is inert at once. */
  function close(then?: () => void, fromHistory = false) {
    const scrim = $("#c-cmdk"); if (!cmd || !scrim) { then?.(); return; } cmd = null;
    resetSearch(); detail = null;
    const entry = cmdEntry; cmdEntry = 0;
    if (!fromHistory) overlayClosed(entry, then); else then?.();
    scrim.inert = true;
    const back = opener; opener = null;
    if (back?.isConnected && !back.closest("[inert]")) back.focus({ preventScroll: true }); else must("#c-views").focus({ preventScroll: true });
    void done(exitAnim(scrim, [{ opacity: 1 }, { opacity: 0 }], 200)).then(() => { if (cmd) return; scrim.hidden = true; scrim.innerHTML = ""; });
  }
  /** The agent row becomes a thinking pill in place → close → the proposal's cards drop onto the board. */
  async function agentRun(row: HTMLElement, text: string) {
    const inp = $<HTMLInputElement>("#c-cmdk-q"); if (inp) inp.disabled = true;
    row.classList.add("thinking");
    const lb = $(".lb", row); if (!lb) return;
    const t0 = performance.now();
    lb.innerHTML = `<span class="think-in"><span class="orb working"></span><span id="c-ar-l">퀴즈 3 공지 본문 읽는 중</span><span class="t-mono ar-t" id="c-ar-t">0:00</span></span>`;
    anim($(".think-in", row), [{ clipPath: "inset(0 100% 0 0 round 14px)" }, { clipPath: "inset(0 0 0 0 round 14px)" }], { dur: 320 });
    const tick = life.interval(() => { const el = $("#c-ar-t"); if (el) el.textContent = `0:0${Math.floor((performance.now() - t0) / 1000)}`; }, 250);
    await wait(700); const l = $("#c-ar-l"); if (l) l.textContent = "전사 31:05에서 계산 문제 찾는 중";
    await wait(700);
    clearInterval(tick);
    const p = ctx.actions.agent.propose({ kind: "board-quiz" });
    const l2 = $("#c-ar-l"); if (l2) l2.textContent = p ? `보드에 카드 ${p.steps.length}장 제안함` : "이미 제안한 카드가 보드에 있어요";
    app.log(`⌘K · “${text}” → ${p ? `보드 ‘${m().board.title}’에 제안 카드 ${p.steps.length}장 (근거 2)` : "이미 같은 제안이 있어요"}`);
    await wait(380); close(() => { if (app.view !== "board") ctx.go("board"); });
  }
  app.overlays.cmdk = { open, close, isOpen: () => !!cmd };

  // ---------------- ⌘J agent panel ----------------
  let mode: "agent" | "conn" = "agent";
  const panelEl = must("#c-apanel");
  function panelHTML(vm: ViewModel): string {
    // 연결 (main's Connections dialog) is one tap from either panel mode; c's own session/permission page is 설정.
    const conn = `<button class="btn btn-ghost btn-xs ap-conn" type="button" data-c-conn data-lms-connections title="LMS 연결 · 세션 · 경로">${ic.link}연결</button>`;
    const head = (title: string, sub: string, lead: string, other: string) => `<div class="ap-h">${lead}<b>${title}</b><span class="t-cap muted">${sub}</span><div class="r">${conn}${other}<button class="icon-btn" data-close aria-label="닫기" type="button">${I.x}</button></div></div>`;
    if (vm.source === "live") return livePanelHTML(vm, head);
    if (mode === "conn") {
      const sess = lmsSession(vm), silent = schoolSilent(vm);
      const tag = (x: { tone: string; word: string }) => x.tone === "ok" ? statusTag("ok", x.word) : x.tone === "need" ? statusTag("need", `${x.word} · 이어받기`) : x.tone === "run" ? statusTag("run", x.word) : `<span class="tag line">${esc(x.word)}</span>`;
      return head("설정", "세션 · 권한 · 화면", '<span class="avatar-px">하</span>', `<button class="icon-btn" data-pmode="agent" aria-label="에이전트 보기" title="에이전트" type="button">${ic.orb}</button>`) + `
      <div class="ap-body">
        <div class="ap-sec"><h3>학교 계정</h3><div class="cred">${I.lock}<span><b>암호화 저장됨</b> · 값은 표시하지 않음</span></div><p class="t-cap muted ap-note">데모는 실제 계정과 연결되지 않아요. 로그인은 학교 사이트에서만 해요.</p></div>
        <div class="ap-sec"><h3>세션</h3>
          <div class="sess-row"><span class="grow">LMS</span>${tag(sess)}</div>
          <div class="sess-row"><span class="grow">유세인트 시간표</span>${tag(silent ? { tone: "unknown", word: "확인 못 함" } : vm.run.session.state === "valid" ? { tone: "ok", word: "유효" } : { tone: "unknown", word: "확인 전" })}</div>
          ${silent ? '<p class="t-cap muted ap-note">학교 서버가 응답하지 않아 이번 수집으로는 세션을 확인하지 못했어요.</p>' : ""}
          <button class="btn-link ap-conn-link" type="button" data-c-conn data-lms-connections>연결 창에서 경로와 세션 보기</button></div>
        <div class="ap-sec"><h3>에이전트가 할 수 있는 것</h3><div class="tool-map"><div class="tool-col">
          ${vm.tools.map(t => `<div class="tool ${t.allowed ? "" : "none"}">${t.allowed ? "" : I.lock + " "}${esc(t.name)}<span class="sub tag ${t.allowed ? (t.detail === "제안만" ? "line" : "ok") : "ink"}">${t.allowed ? (t.detail === "제안만" ? "제안" : I.ok + "허용 · " + esc(t.detail)) : I.x + "금지 · 잠김"}</span></div>`).join("")}</div></div></div>
        <div class="ap-sec"><h3>자동 규칙</h3><div class="rules">
          <div class="rule"><span class="andor">언제</span><span class="token">공지 본문</span>에 <span class="token">휴강</span> → <span class="andor">그러면</span> 캘린더 수업을 휴강으로</div>
          <div class="rule"><span class="andor">언제</span><span class="token">영상에서만</span> 나온 날짜 → <span class="andor">그러면</span> 후보로만 올리기</div></div></div>
        <div class="ap-sec"><h3>화면</h3>
          <label class="sess-row"><span class="grow">테마</span><select data-pref="theme">${(["system", "light", "dark"] as const).map(t => `<option value="${t}" ${vm.prefs.theme === t ? "selected" : ""}>${{ system: "시스템", light: "라이트", dark: "다크" }[t]}</option>`).join("")}</select></label>
          <label class="sess-row"><span class="grow">모션 줄이기</span><input type="checkbox" data-pref="motion" ${vm.prefs.motion === "reduced" ? "checked" : ""}></label></div>
      </div>`;
    }
    const now = agentNow(vm);
    const steps = vm.fleet.subWorkers.map(w => `<div class="step ${w.status === "wait" || w.status === "review" ? "on" : ""}"><span class="st-glyph ${w.status === "done" ? "ok" : w.status === "wait" ? "need" : "run"}">${w.status === "done" ? I.ok : w.status === "wait" ? I.lock : w.status === "review" ? I.spark : I.wait}</span>${esc(w.name)} · ${esc(w.word)}<span class="t-mono">${esc(w.time)}</span></div>`).join("");
    const acts = [...app.logs.map(l => ({ time: l.time, text: l.text, turn: null as number | null, undone: false })), ...vm.activity];
    return head("에이전트", "이름 없는 일꾼 · ⌘J", `<span class="orb ${now.working ? "working" : ""}"></span>`, `<button class="icon-btn" data-pmode="conn" aria-label="설정 보기" title="설정" type="button">${ic.gear}</button>`) + `
      <div class="ap-body">
        <div class="ap-sec"><h3>지금</h3><span class="think think-static"><span class="orb ${now.working ? "working" : ""}"></span><span>${esc(now.label)}</span><span class="t-mono">${esc(now.t)}</span></span><div class="steps">${steps}</div></div>
        <div class="ap-sec"><h3>필요해요 <span class="t-mono" data-lms-count="needs">${esc(vm.needsCount.badge)}</span></h3>${vm.needs.length ? vm.needs.map((n, i) => `<div class="qrow ${i === 0 ? "top" : ""}"><span class="rk">${n.rank}</span><span class="tx">${esc(n.title)}<small>${esc(n.chip)} · 순위 로그인 > 한도 > 초안 > 후보</small></span><button class="btn ${i === 0 ? "" : "btn-ghost"} btn-xs" type="button" data-q="${esc(n.id)}">${n.key === "login" ? "이어받기" : n.key === "draft" ? "열기" : "고르기"}</button></div>`).join("") : '<p class="t-cap muted ap-note">기다리는 게 없어요.</p>'}</div>
        <div class="ap-sec"><h3>수집 <span class="t-mono">run ${esc(vm.run.id)}</span></h3><div class="mini-fleet">${vm.courses.map(c => `<div class="mf c-${c.swatch}"><span class="sw"></span><span>${esc(c.name)}</span>${statusTag(cState(c), c.statusWord)}<span class="t-mono">${esc(c.collectedAt.slice(0, 5))}</span></div>`).join("")}</div></div>
        <div class="ap-sec"><h3>활동 <span class="t-mono">턴마다 되돌리기</span></h3><div class="log">${acts.map(a => `<div class="log-row"><span class="t-mono">${esc(a.time)}</span><span>${esc(a.text)}</span>${a.turn != null ? (a.undone ? '<span class="t-cap muted">되돌림</span>' : `<button class="btn-link" type="button" data-undo="${a.turn}">되돌리기</button>`) : "<span></span>"}</div>`).join("")}</div></div>
        <div class="ap-sec"><h3>사용량 <span class="t-mono">하루 한도</span></h3>${usageHTML(vm)}</div>
        <div class="ap-sec"><h3>수집 시연 <span class="t-mono">합성 기록</span></h3><details class="rb-wrap"><summary class="btn btn-ghost btn-xs">기록 펼치기</summary><div class="rb-host"></div></details></div>
      </div>
      <div class="ap-compose"><div class="composer"><textarea rows="2" placeholder="에이전트에게 이어서 묻기 — 예: 금융시장론 왜 실패했어?" aria-label="에이전트에게 묻기"></textarea><div class="bar"><span class="ci-chip"><span class="ci-dots"><b></b><b class="off"></b><b class="off"></b></span>읽기만 · 예상 <span class="num">US$0.01</span></span><span class="grow"></span><button class="send" type="button" aria-label="보내기">${I.arrow}</button></div></div></div>`;
  }
  /** Live ⌘J: what core knows now (needs, the timetable's courses, the student's own turns), and in each area with no
   *  source yet its reason; no sub-workers, usage figures, scripted readback or answer that the agent did not give. */
  function livePanelHTML(vm: ViewModel, head: (title: string, sub: string, lead: string, other: string) => string): string {
    const now = agentNow(vm), av = vm.availability;
    const acts = [...app.logs.map(l => ({ time: l.time, text: l.text, turn: null as number | null, undone: false })), ...vm.activity];
    const courses = av.courses.state === "ok"
      ? `<div class="mini-fleet">${vm.courses.map(c => `<div class="mf c-${c.swatch}" title="${esc(c.caption)}"><span class="sw"></span><span>${esc(c.name)}</span>${statusTag(cState(c), courseWord(vm, c))}<span class="t-mono">${esc(c.next)}</span></div>`).join("")}</div>`
      : `<p class="t-cap muted ap-note">${esc(av.courses.reason)}</p>`;
    const ratio = measuredRatio(vm);
    return head("에이전트", "실제 데이터 · ⌘J", `<span class="orb ${now.working ? "working" : ""}"></span>`, `<button class="icon-btn" data-go-settings aria-label="설정 열기" title="설정" type="button">${ic.gear}</button>`) + `
      <div class="ap-body">
        <div class="ap-sec"><h3>지금 <span class="t-mono">${esc(agentState(vm).word)}</span></h3><span class="think think-static"><span class="orb ${now.working ? "working" : ""}"></span><span>${esc(now.label)}</span></span><p class="t-cap muted ap-note">${esc(agentState(vm).reason)}</p></div>
        <div class="ap-sec"><h3>필요해요 <span class="t-mono" data-lms-count="needs">${esc(vm.needsCount.badge)}</span></h3>${vm.needs.length ? vm.needs.map((n, i) => `<div class="qrow ${i === 0 ? "top" : ""}"><span class="rk">${n.rank}</span><span class="tx">${esc(n.title)}<small>${esc(n.chip)} · ${esc(n.meta)}</small></span><button class="btn ${i === 0 ? "" : "btn-ghost"} btn-xs" type="button" data-q="${esc(n.id)}">${n.target.kind === "connect" ? esc(n.primary) : "설정 열기"}</button></div>`).join("") : `<p class="t-cap muted ap-note">${esc(av.needs.reason || "지금 기다리는 게 없어요.")}</p>`}</div>
        <div class="ap-sec"><h3>수집 <span class="t-mono">${esc(vm.run.verdict)}</span>${ratio ? ` <span class="num">${esc(ratio)}</span>` : ""}</h3>${courses}<p class="t-cap muted ap-note">${esc(av.run.reason)}</p></div>
        <div class="ap-sec"><h3>활동 <span class="t-mono">턴마다 되돌리기</span></h3>${acts.length ? `<div class="log">${acts.map(a => `<div class="log-row"><span class="t-mono">${esc(a.time)}</span><span>${esc(a.text)}</span>${a.turn != null ? (a.undone ? '<span class="t-cap muted">되돌림</span>' : `<button class="btn-link" type="button" data-undo="${a.turn}">되돌리기</button>`) : "<span></span>"}</div>`).join("")}</div>` : '<p class="t-cap muted ap-note">에이전트가 한 일이 아직 없어요.</p>'}</div>
        <div class="ap-sec"><h3>사용량 <span class="t-mono">오늘 · 하루 한도</span></h3>${usageHTML(vm)}</div>
        <div class="ap-sec"><h3>수집 기록</h3><details class="rb-wrap"><summary class="btn btn-ghost btn-xs">기록 펼치기</summary><div class="rb-host"></div></details></div>
      </div>`;
  }
  function renderPanel() {
    keepFocus(panelEl, () => { panelEl.innerHTML = panelHTML(m()); });
    const rb = $<HTMLDetailsElement>(".rb-wrap", panelEl);
    rb?.addEventListener("toggle", () => { const host = $(".rb-host", rb); if (rb.open && host && !host.childElementCount) ctx.ui.renderReadback(host); });
  }
  panelEl.addEventListener("keydown", e => {
    if (e.key !== "Tab" || !sheetMode() || !must("#c-app").classList.contains("panel-open")) return;
    const f = focusable(panelEl); if (!f.length) return;
    const first = f[0]!, last = f[f.length - 1]!;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  life.on(window, "resize", panelRole);
  panelEl.addEventListener("click", e => {
    if (closest(e, "[data-close]")) { toggle(false); return; }
    if (closest(e, "[data-go-settings]")) { toggle(false); afterOverlayPops(() => ctx.go("settings")); return; }
    const pm = closest(e, "[data-pmode]"); if (pm) { mode = pm.dataset.pmode === "conn" ? "conn" : "agent"; renderPanel(); return; }
    const q = closest(e, "[data-q]");
    if (q) {
      const n = m().needs.find(x => x.id === q.dataset.q); if (!n) return;
      if (n.target.kind === "handoff") app.overlays.takeover.open();
      else if (n.target.kind === "view") { const t = n.target; if (m().source === "live") toggle(false); afterOverlayPops(() => ctx.go(t.view, t.sub ?? null)); }
      else if (n.target.kind === "connect") { toggle(false); ctx.ui.openConnect(); }
      return;
    }
    const un = closest(e, "[data-undo]");
    if (un) { const ok = ctx.actions.agent.undo(Number(un.dataset.undo)); app.toast(ok ? "그 턴을 통째로 되돌렸어요" : "이미 되돌린 턴이에요", { mono: "턴 단위" }); return; }
    if (closest(e, ".send")) {
      const ta = $<HTMLTextAreaElement>("textarea", panelEl), text = ta?.value.trim(); if (!ta || !text) return;
      const vm = m(), hit = vm.courses.find(c => text.includes(c.name.slice(0, 2)));
      const w = hit && vm.fleet.subWorkers.find(x => x.parent === hit.id);
      app.log(`질문 · “${text}” → ${hit ? `${hit.name} · ${hit.statusWord} · ${hit.caption}${w ? ` · ${w.name}: ${w.detail}` : ""}` : vm.run.summary}`);
      ta.value = ""; renderPanel();
    }
  });
  panelEl.addEventListener("change", e => {
    const t = e.target;
    if (t instanceof HTMLSelectElement && t.dataset.pref === "theme") ctx.actions.prefs.setTheme(t.value === "dark" ? "dark" : t.value === "light" ? "light" : "system");
    if (t instanceof HTMLInputElement && t.dataset.pref === "motion") ctx.actions.prefs.setMotion(t.checked ? "reduced" : "system");
  });
  // #859: the panel remembers who opened it, takes focus on open, and gives it back on close (Esc, 닫기, a row that
  // leaves); on a phone it is a modal bottom sheet (dialog, Tab stays inside), at 1440 a side panel beside the page.
  let panelOpener: HTMLElement | null = null, panelEntry = 0; // the phone sheet's history entry; the docked desktop panel takes none
  const sheetMode = () => matchMedia("(max-width: 760px)").matches;
  function panelRole() {
    const open = must("#c-app").classList.contains("panel-open");
    if (open && sheetMode()) { panelEl.setAttribute("role", "dialog"); panelEl.setAttribute("aria-modal", "true"); }
    else { panelEl.removeAttribute("role"); panelEl.removeAttribute("aria-modal"); }
  }
  function toggle(force?: boolean, md?: "agent" | "conn", fromHistory = false) {
    const appEl = must("#c-app"), wasOpen = appEl.classList.contains("panel-open"), openNow = force ?? !wasOpen;
    if (openNow && !wasOpen && sheetMode()) panelEntry = overlayOpened(() => toggle(false, undefined, true));
    if (!openNow && wasOpen && panelEntry) { const id = panelEntry; panelEntry = 0; if (!fromHistory) overlayClosed(id); }
    if (md) mode = md; else if (openNow && force == null) mode = "agent";
    const active = document.activeElement;
    if (openNow && !wasOpen) panelOpener = active instanceof HTMLElement && active !== document.body && !panelEl.contains(active) ? active : null;
    const hadFocus = panelEl.contains(active);
    if (openNow) { renderPanel(); panelEl.inert = false; } else panelEl.inert = true;
    appEl.classList.toggle("panel-open", openNow);
    panelRole();
    if (openNow && !wasOpen) $<HTMLElement>("[data-close]", panelEl)?.focus({ preventScroll: true });
    if (!openNow && wasOpen) {
      const back = panelOpener; panelOpener = null;
      // a row that went elsewhere (설정, the connection gate) already moved focus; only a panel that held it gives it back
      if (hadFocus || document.activeElement === document.body) {
        if (back?.isConnected && !back.closest("[inert]") && back.getClientRects().length) back.focus({ preventScroll: true });
        else must("#c-think").focus({ preventScroll: true });
      }
    }
    if (openNow) $$(".ap-sec", panelEl).forEach((s, i) => anim(s, [{ opacity: 0, transform: "translateX(12px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: 60 + i * 40, fill: "backwards" }));
    life.timeout(() => window.dispatchEvent(new Event("resize")), 360);
  }
  app.overlays.panel = { toggle, isOpen: () => must("#c-app").classList.contains("panel-open"), refresh: () => { if (must("#c-app").classList.contains("panel-open")) renderPanel(); } };

  // ---------------- login hand-off sheet (M6) ----------------
  let sheet: HTMLElement | null = null, expT = 0, phaseSeen = "", tkEntry = 0;
  /** The control that opened the takeover sheet: focus goes back to it (or to its re-rendered twin by id) on close. */
  let tkOpener: HTMLElement | null = null;
  const mobile = () => innerWidth <= 760;
  function scopeLabel(vm: ViewModel) {
    const ids = vm.run.handoff.courseIds;
    return vm.run.handoff.scope === "all" ? `${ids.length}과목 모두` : ids.map(id => vm.courses.find(c => c.id === id)?.name ?? id).join(" · ");
  }
  function openTk() {
    const vm = m();
    if (sheet || vm.run.handoff.phase === "resumed" || vm.run.handoff.phase === "none") return;
    const scrim = must("#c-takeover"); scrim.hidden = false;
    const act = document.activeElement;
    tkOpener = act instanceof HTMLElement && act !== document.body ? act : null;
    tkEntry = overlayOpened(() => closeTk(true, false, true));
    scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="c-tk-h">
      <div class="sheet-h"><span class="needs-chip">${I.lock}지금 필요해요</span><h2 id="c-tk-h">로그인 이어받기 · ${esc(scopeLabel(vm))}</h2><div class="r"><button class="icon-btn" data-tk-close aria-label="닫기 (멈춘 채로 두기)" type="button">${I.x}</button></div></div>
      <div class="sheet-b">
        <div class="steps3" id="c-tk-steps"></div>
        <div class="expiry lcd"><span class="lcd-num" id="c-tk-exp">${esc(vm.run.handoff.expires)}</span><span class="cap">남은 시간</span><span class="grow">서버 브라우저가 열려 있는 동안만 로그인할 수 있어요. 시간이 지나면 브라우저를 닫고 수집은 멈춘 채로 둬요.</span></div>
        <div class="browser"><div class="bbar"><i></i><i></i><i></i><span class="url">${I.lock}학교 통합 로그인 · 서버 브라우저 · 격리됨</span></div>
          <div class="page"><div class="form" aria-hidden="true"><span class="gl"></span><span class="t-cap muted">학교 사이트 화면</span><span class="fld">아이디<span class="caret"></span></span><span class="fld">비밀번호</span><span class="sbtn"></span></div><span class="live tag ink"><span class="orb orb-mini"></span>실시간 화면 자리</span></div></div>
        <div class="privacy"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1.5 13 3.5v4c0 3-2.2 5.4-5 6.5-2.8-1.1-5-3.5-5-6.5v-4z"/><path d="M5.8 8 7.3 9.5 10.3 6.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span><b>입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 받거나 기록하지 않아요.</b><br>로그인이 끝나면 서버가 따로 세션을 확인해요. 이 화면의 ‘끝났어요’만으로는 재개하지 않아요.</span></div>
        <div class="probe" id="c-tk-probe" hidden></div>
      </div>
      <div class="sheet-f"><span class="grow">${esc(vm.run.handoff.consequence)}</span><button class="btn btn-ghost" data-tk-close type="button">닫기</button><button class="btn" id="c-tk-done" type="button">로그인 끝났어요</button></div></div>`;
    sheet = must(".sheet", scrim);
    anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 200, ease: E.linear });
    anim(sheet, [{ transform: mobile() ? "translateY(100%)" : "translateX(calc(100% + 24px))" }, { transform: "none" }], { dur: mobile() ? 500 : 350, ease: mobile() ? E.settle : E.sheet });
    $$("[data-tk-close]", scrim).forEach(b => b.addEventListener("click", () => closeTk(true)));
    scrim.onpointerdown = e => { if (e.target === scrim) closeTk(true); };
    // aria-modal: Tab and Shift+Tab wrap inside the sheet instead of walking into the page behind it
    scrim.onkeydown = e => {
      if (e.key !== "Tab" || !sheet) return;
      const f = focusable(sheet); if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!, at = document.activeElement;
      if (e.shiftKey && (at === first || !sheet.contains(at))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !sheet.contains(at))) { e.preventDefault(); first.focus(); }
    };
    must("#c-tk-done").addEventListener("click", () => ctx.actions.run.confirmLogin());
    const [mm, ss] = vm.run.handoff.expires.split(":").map(Number);
    let s = (mm ?? 4) * 60 + (ss ?? 59);
    expT = life.interval(() => { s--; const e = $("#c-tk-exp"); if (e) e.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; if (s <= 0) closeTk(true, true); }, 1000);
    must("#c-tk-done").focus();
    phaseSeen = ""; sync();
    app.log(`이어받기 시트 열림 · ${scopeLabel(vm)} (서버 브라우저 ${vm.run.handoff.expires})`);
  }
  /** Follows core's hand-off phase: waiting → verifying (independent probe) → resumed. */
  function sync() {
    if (!sheet) return;
    const vm = m(), ph = vm.run.handoff.phase;
    const steps = $("#c-tk-steps");
    if (steps) steps.innerHTML = vm.run.handoff.steps.map((x, i) => `${i ? "<span>→</span>" : ""}<span class="${x.state === "on" ? "on" : x.state === "done" ? "done" : ""}">${i + 1} ${esc(x.label)}</span>`).join("");
    if (ph === phaseSeen) return;
    phaseSeen = ph;
    const pr = $("#c-tk-probe"), btn = $<HTMLButtonElement>("#c-tk-done");
    if (ph === "verifying" && pr && btn) {
      pr.hidden = false; btn.disabled = true; btn.textContent = "확인 중…";
      // core reports one verifying phase for the whole probe, so both sessions read 확인 중 until it says resumed:
      // a timer never decides that a session is confirmed (the UI's done is not proof).
      pr.innerHTML = ["LMS 세션", "강의 영상 서버 세션"].map(n => `<div class="p"><span class="grow">${n}</span><span class="t-cap muted">서버 확인 중…</span><span class="spin"></span></div>`).join("");
      $$(".p", pr).forEach((p, i) => anim(p, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: i * 60, fill: "backwards" }));
    }
    if (ph === "resumed" && pr && btn) {
      pr.hidden = false;
      pr.innerHTML = `<div class="p"><span class="grow">LMS 세션</span>${statusTag("ok", "확인됨")}</div><div class="p"><span class="grow">강의 영상 서버 세션</span>${statusTag("ok", "확인됨")}</div>`;
      btn.textContent = "재개됨";
      life.timeout(() => {
        closeTk(false);
        app.toast("재개됨 · 멈춘 지점부터 수집을 이어서 해요", { mono: "독립 확인 2/2" });
        afterOverlayPops(() => { if (app.view !== "today") ctx.go("today"); });
      }, reduced() ? 120 : 420);
    }
  }
  function closeTk(paused: boolean, expired = false, fromHistory = false) {
    clearInterval(expT);
    const scrim = $("#c-takeover"); if (!sheet || !scrim) return;
    const entry = tkEntry; tkEntry = 0; if (!fromHistory) overlayClosed(entry);
    const sh = sheet; sheet = null;
    const a = exitAnim(sh, [{ transform: "none" }, { transform: mobile() ? "translateY(100%)" : "translateX(calc(100% + 24px))" }], 350);
    exitAnim(scrim, [{ opacity: 1 }, { opacity: 0 }], 350);
    void done(a).then(() => { scrim.hidden = true; scrim.innerHTML = ""; });
    // the sheet's focused control is gone: hand focus back to the opener, which the needs band may have re-rendered
    const from = tkOpener; tkOpener = null;
    const back = from?.isConnected ? from : from?.id ? document.getElementById(from.id) : null;
    (back && !back.closest("[inert], [hidden]") ? back : $<HTMLElement>("#c-think"))?.focus({ preventScroll: true });
    if (paused) app.toast(expired ? "시간이 지나 브라우저를 닫았어요 · 수집은 멈춘 채로 둬요" : "멈춘 채로 뒀어요 · 언제든 이어받을 수 있어요");
  }
  app.overlays.takeover = { open: openTk, close: closeTk, isOpen: () => !!sheet, sync };

  life.on(window, "keydown", e => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (sheet) closeTk(true);
    else if (!cmd && must("#c-app").classList.contains("panel-open")) { e.preventDefault(); toggle(false); }
  });
  return {
    onChange() { sync(); if (app.overlays.panel.isOpen() && !document.activeElement?.closest(".ap-compose, select, input")) renderPanel(); },
    dispose() { clearInterval(expT); },
  };
}
