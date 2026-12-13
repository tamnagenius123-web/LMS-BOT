// 노트 — Notion-like block pages (slash menu, to-dos, toggles, callout, transcript segment, LMS clip, textbook
// location, AI block written in place with 수락 ↵ / 거절 Esc, inline ghost text with Tab, ⋮⋮ drag), the
// 복습 노트 study template with hold-to-confirm bound to the draft hash (M9), and the student's own materials
// as reading pages with read marks. Ported from trial D js/notes.js; pages come from ctx.model.notes and every
// edit is ctx.actions.notes / study / materials / agent.
import { PASSED_GHOST_HINT } from "../../core/store.js";
import { studyPageLink } from "../../live/study-view.js";
import type { Block, BlockType, NotePageView, ProposalKind, ViewModel } from "../../core/types.js";
import type { AppD, ViewMod } from "./app.js";
import {
  $, $$, anim, cc, closest, done, E, enterActivates, esc, h, icon, materialQuote, must, orb, quoteHtml, reduced, reel, srcLine, srcRef, toast, wait,
} from "./kit.js";

type Slash = [BlockType | "ai", string, string, string];
const SLASH: Slash[] = [
  ["p", "text", "텍스트", "그냥 쓰기"], ["h1", "h", "제목 1", "#"], ["h2", "h", "제목 2", "##"], ["h3", "h", "제목 3", "###"], ["todo", "todo", "할 일", "[]"],
  ["toggle", "toggle", "토글", ">"], ["callout", "callout", "콜아웃", ""], ["quote", "quote", "인용", '"'], ["divider", "div", "구분선", "---"], ["math", "math", "수식", "$$"],
  ["clip", "note", "LMS 클립", "원문 줄 포함"], ["segment", "film", "전사 구간", "타임코드"], ["textbook", "book", "교재 위치", "자료에만 있는 정의"], ["ai", "orb", "AI 블록", "Space"], ["embed", "board", "보드 임베드", ""],
];
const SEED_SOURCE: Partial<Record<BlockType, string>> = { clip: "n-ec-quiz", segment: "v-ec-13", textbook: "t-ec-142" };
/** Blocks that need a collected original or the agent: not offered on the normal URL until those are connected. */
const LIVE_OFF = new Set<Slash[0]>(["clip", "segment", "textbook", "ai"]);
/** The story's inline agent suggestion (preview only: the agent is not connected on the normal URL). */
const GHOST_HINT = " 탄력성이 1보다 크면 ‘탄력적’이라고 해요.";

export function initNotes(app: AppD): ViewMod {
  const { ctx, life } = app;
  let host: HTMLElement;
  let page = "";
  /** Passing on the ghost is durable: core keeps it in AppState.passed (persisted, synced across tabs). The agent's
   *  sentence itself is never stored. `passedNow` covers this mount until the model says so. */
  let passedNow = false;
  const ghostPassed = () => passedNow || m().passed.includes(PASSED_GHOST_HINT);
  function passGhost() { passedNow = true; ctx.actions.agent.pass(PASSED_GHOST_HINT); }
  const saveT = new Map<string, number>();
  const m = () => app.m();
  const cur = (): NotePageView | undefined => m().notes.pages[page];
  /** The study page only exists when core names one (never the empty live id). */
  const isStudy = (id: string) => !!id && id === m().study.noteId;
  /** V-13 (and live): there is no draft to read or confirm. */
  const noDraft = (vm: ViewModel) => vm.study.state === "none";

  // ---------- tree ----------
  function treeHTML(vm: ViewModel) {
    const live = vm.source === "live";
    const smart = live ? studyPageLink(vm) || `<div class="nt-smart nt-none" role="note">${icon("retry", "s")}복습 <span class="chip st-wait">확인할 수 없음</span></div>`
      : `<button type="button" class="nt-smart" data-open="${esc(vm.study.noteId)}">${icon("retry", "s")}복습 <span class="chip ${vm.study.confirmed ? "st-ok" : noDraft(vm) ? "st-wait" : "st-draft"}">${vm.study.confirmed ? "확정" : noDraft(vm) ? "초안 없음" : "1 초안"}</span></button>`;
    return `<div class="nt-h"><b class="t-ui">노트</b></div>
      ${smart}
      <div class="nt-g">내 노트</div>
      ${live && !vm.notes.tree.length ? `<p class="nt-e nt-why">${esc(vm.availability.notes.reason)}</p><button type="button" class="nt-i" data-go="settings">${icon("link", "s")}<span class="nt-l">설정에서 강의 노트 쓰기</span></button>` : ""}
      ${vm.notes.tree.map(g => `<details class="nt-f" ${g.open || g.notes.some(n => n.id === page) ? "open" : ""}><summary><span class="sw ${cc(g.course)}"></span>${esc(g.course.name)}</summary>
        ${g.notes.length ? g.notes.map(n => `<button type="button" class="nt-i" data-open="${esc(n.id)}">${icon(n.kind === "복습" ? "retry" : "note", "s")}<span class="nt-l">${esc(n.title)}</span>${n.id === vm.study.noteId && vm.study.state === "draft" ? '<span class="dot-d" title="확인 필요"></span>' : n.progress ? `<span class="nt-p num">${esc(n.progress)}</span>` : ""}</button>`).join("") : '<span class="nt-e">아직 노트가 없어요</span>'}</details>`).join("")}
      <div class="nt-g">내 자료 <span class="num">${vm.materials.length}</span></div>
      ${vm.materials.map(x => `<button type="button" class="nt-i" data-open="mat-${esc(x.id)}">${icon("file", "s")}<span class="nt-l">${esc(x.material.title)}</span><span class="nt-p num">${x.read.length}/${x.analysis.units.length}</span></button>`).join("")}
      <button type="button" class="nt-i nt-add" data-mat-add>${icon("plus", "s")}자료 추가</button>`;
  }
  function markTree() { $$<HTMLElement>(".nt-i, .nt-smart", host).forEach(b => b.classList.toggle("on", b.dataset.open === page)); }

  // ---------- blocks ----------
  const ce = (cls: string, txt: string, ph: string) => `<div class="${cls}" contenteditable="true" data-ph="${esc(ph)}" spellcheck="false">${esc(txt)}</div>`;
  function blockInner(b: Block & { pending: { proposalId: string; stepId: string } | null }, p: NotePageView): string {
    const src = b.sourceIds?.[0] ? m().sources[b.sourceIds[0]] : undefined;
    switch (b.type) {
      case "h1": return ce("bt h1", b.text, "제목 1");
      case "h2": return ce("bt h2", b.text, "제목 2");
      case "h3": return ce("bt h3", b.text, "제목 3");
      case "p": return ce("bt p", b.text, "‘/’ 로 블록 · 빈 줄에서 Space로 에이전트");
      case "quote": return `<div class="bq">${ce("bt p", b.text, "인용")}</div>`;
      case "divider": return '<hr class="bhr">';
      case "todo": return `<label class="btodo ${b.checked ? "done" : ""}"><input type="checkbox" class="sr" ${b.checked ? "checked" : ""} aria-label="할 일 완료"><span class="box">${icon("check", "s")}</span></label>${ce("bt p", b.text, "할 일")}`;
      case "toggle": return `<div class="btg ${b.open ? "open" : ""}"><button type="button" class="tg-b" aria-expanded="${!!b.open}" aria-label="펼치기">${icon("toggle", "s")}</button>${ce("bt p tg-t", b.text, "토글")}<div class="tg-body">${ce("bt p tg-in", b.caption ?? "", "안쪽 내용")}</div></div>`;
      case "callout": return `<div class="bcall"><span class="bc-i">${icon("clock")}</span>${ce("bt p", b.text, "콜아웃")}${b.emphasis ? `<span class="bc-em"><span class="chip">${esc(b.emphasis)}</span>${b.text.includes("LMS") ? '<span class="t-cap muted">제출은 LMS에서 직접 · 에이전트는 초안까지만</span>' : ""}</span>` : ""}</div>`;
      case "math": if (m().source === "live") return ce("bt p bmath-t", b.text, "수식");
        return `<div class="bmath" aria-label="가격탄력성 공식"><span class="mv">ε<sub>d</sub></span> <span class="eq">=</span> <span class="frac"><span>ΔQ / Q</span><span>ΔP / P</span></span> <span class="eq">=</span> <span class="frac"><span>수요량 변화율</span><span>가격 변화율</span></span></div>`;
      case "clip": return `<div class="bclip" data-ev="${esc((b.sourceIds ?? []).join(","))}"><span class="wc-k">${icon("note", "s")}LMS 클립 · 공지<span class="sw ${cc(p.course)}"></span>${esc(p.course.name)}</span>${src ? `<b class="t-title">${esc(src.title)}</b><div class="quote">${quoteHtml(src)}</div>${srcLine(src.label, srcRef(src.id))}` : `<div class="quote">${esc(b.text)}</div>`}</div>`;
      case "segment": {
        const tc = src?.timecode ?? "", lines = src ? src.body.split("\n").filter(l => l.includes(b.text.slice(0, 12)) || l.startsWith("[" + tc)).slice(0, 2) : [];
        const shown = lines.length ? lines.map(l => ({ t: l.match(/^\[(\d+:\d+)\]/)?.[1] ?? tc, x: l.replace(/^\[\d+:\d+\]\s*/, "") })) : [{ t: tc, x: b.text }];
        return `<div class="bseg" data-ev="${esc((b.sourceIds ?? []).join(","))}"><div class="sg-frame"><svg viewBox="0 0 120 64"><path d="M14 10 V54 H110"/><path d="M22 16 C40 30 64 44 104 50"/></svg><button type="button" class="sg-play" aria-label="${esc(tc)}부터 재생">${icon("play")}</button><span class="sg-bar"><i></i></span></div>
          <div class="sg-tx"><span class="wc-k">${icon("film", "s")}전사 구간 · <span class="num">${esc(b.caption?.split(" · ")[1] ?? tc)}</span></span>${shown.map((l, i) => `<p class="sg-l ${i === 0 ? "cur" : ""}"><button type="button" class="tc num" ${src ? srcRef(src.id) : ""}>${esc(l.t)}</button>${esc(l.x)}</p>`).join("")}${src ? srcLine(b.caption ?? src.label, srcRef(src.id)) : ""}</div></div>`;
      }
      case "textbook": return `<div class="bbook" data-ev="${esc((b.sourceIds ?? []).join(","))}"><span class="wc-k">${icon("book", "s")}교재 위치 · 자료에만 있는 정의</span><b class="t-title">${esc(src?.title ?? "교재")}</b><div class="bk-row"><span class="bk-tag mt">교재 자료</span>${esc(b.text)}</div>${src?.note ? `<div class="bk-row"><span class="bk-tag sp">메모</span>${esc(src.note)}</div>` : ""}${src ? srcLine(b.caption ?? src.label, srcRef(src.id)) : ""}</div>`;
      case "ai": {
        const ghost = !!b.pending, ev = (b.sourceIds ?? []);
        return `<div class="bai ${ghost ? "ghost" : ""}"><div class="ai-h"><span class="drv ${ghost ? "ghost" : ""}">${orb()}파생 · <button type="button" class="ev-b" data-ev="${esc(ev.join(","))}">근거 ${ev.length}</button></span><span class="t-cap muted">${ghost ? "제안 · ↵ 수락 · Esc 거절" : "에이전트 블록 · 수락함"}</span></div><div class="ai-t">${esc(b.text)}</div>
          <div class="ai-src">${ev.map(id => { const s = m().sources[id]; return s ? `<button type="button" class="chip" ${srcRef(id)}>${icon(s.kind === "video" ? "play" : s.kind === "textbook" ? "book" : "note", "s")}${esc(s.chip)}</button>` : ""; }).join("")}</div>
          ${ghost && b.pending ? `<div class="ai-act"><button type="button" class="btn sm volt" data-ai="ok" data-pid="${esc(b.pending.proposalId)}" data-step="${esc(b.pending.stepId)}">수락 <kbd>↵</kbd></button><button type="button" class="btn sm quiet" data-ai="no" data-pid="${esc(b.pending.proposalId)}" data-step="${esc(b.pending.stepId)}">거절 <kbd>Esc</kbd></button></div>` : ""}</div>`;
      }
      case "embed": {
        const bd = m().board;
        return `<a class="bembed" href="#board" data-go="board"><span class="mini-board big" aria-hidden="true"><i class="mb-f"></i><i class="mb-c a"></i><i class="mb-c b"></i><i class="mb-s"></i><i class="mb-s s2"></i><svg viewBox="0 0 200 110"><path d="M70 40 C100 40 104 70 132 70"/></svg></span><span><b class="t-title">${esc(bd.title)}</b><small class="t-cap muted">보드 임베드 · 카드 ${bd.items.length} · 화살표 ${bd.arrows.length}</small></span><span class="lnk">보드 열기 ${icon("chev", "s")}</span></a>`;
      }
    }
  }
  function blockHTML(b: NotePageView["blocks"][number], p: NotePageView) {
    return `<div class="blk b-${b.type}${b.pending ? " pending" : ""}" data-id="${esc(b.id)}" data-src-ids="${esc((b.sourceIds ?? []).join(","))}"><button type="button" class="bh" aria-label="블록 옮기기" title="끌어서 옮기기">${icon("grip")}</button><div class="bin">${blockInner(b, p)}</div></div>`;
  }
  const bsig = (b: NotePageView["blocks"][number]) => JSON.stringify(b);

  // ---------- page ----------
  function pageHTML(p: NotePageView) {
    const vm = m(), sp = vm.study.noteId ? vm.notes.pages[vm.study.noteId] : undefined, live = vm.source === "live";
    const link = sp && p.id !== sp.id && p.courseId === sp.courseId && p.week === sp.week
      ? noDraft(vm)
        ? `<button type="button" class="bpage" data-open="${esc(sp.id)}" style="view-transition-name: note-card"><span class="bp-ic">${icon("note")}</span><span class="bp-t"><b style="view-transition-name: note-title">${esc(sp.title)}</b><small>복습 노트 · 초안 아직 없음</small></span><span class="chip st-wait">초안 없음</span><span class="lnk">페이지로 ${icon("chev", "s")}</span></button>`
        : `<button type="button" class="bpage" data-open="${esc(sp.id)}" style="view-transition-name: note-card"><span class="bp-ic">${icon("note")}</span><span class="bp-t"><b style="view-transition-name: note-title">${esc(sp.title)}</b><small>복습 노트 · ${vm.study.confirmed ? "확정" : "초안"} · 해시 ${esc(vm.study.draftHash)} · 근거 ${sp.sourceCount}</small></span><span class="chip ${vm.study.confirmed ? "st-ok" : "st-draft"}">${vm.study.confirmed ? "확정됨" : "초안 · 확인 필요"}</span><span class="lnk">페이지로 펼치기 ${icon("chev", "s")}</span></button>` : "";
    // the story's margin (a classmate's note, the agent's p.142 remark) is preview only
    const margin = live ? `<aside class="nmargin"><div class="mnote ag">${orb()}<div><b>에이전트</b><span class="t-cap muted">연결 전</span><p>${esc(vm.availability.agent.reason)}</p></div></div></aside>`
      : `<aside class="nmargin"><div class="mnote"><span class="av">하</span><div><b>나</b><span class="t-cap muted">09:12</span><p>31:05 구간 퀴즈에 그대로 나올 듯. 계산 두 번!</p></div></div>
          <div class="mnote ag">${orb()}<div><b>에이전트</b><span class="t-cap muted">제안</span><p>교재 p.142 정의는 강의에서 말하지 않았어요. <button type="button" class="lnk" data-ai-kind="note-quiz">퀴즈 블록으로 제안</button></p></div></div></aside>`;
    return `<article class="ndoc">
      <div class="ncover ${cc(p.course)}"><span class="nc-pat"></span></div>
      <div class="nhead"><span class="nicon t-num-m" aria-hidden="true">${esc(p.week)}</span>
        <h1 class="t-page" contenteditable="true" id="d-ntitle" data-ph="제목 없음" spellcheck="false">${esc(p.title)}</h1>
        <div class="nprops"><span class="np"><span class="k">과목</span><span class="chip"><span class="sw ${cc(p.course)}"></span>${esc(p.course.name)}</span></span><span class="np"><span class="k">주차</span><b class="num">${p.week}</b></span><span class="np"><span class="k">종류</span>${esc(p.kind)}</span><span class="np"><span class="k">근거</span><b class="num">${p.sourceCount}</b></span><span class="np save"><span class="k">${icon("done", "s")}</span><span id="d-save">저장됨 · ${esc(p.savedAt)}</span><button type="button" class="lnk" id="d-ver">버전 ${p.version}</button></span></div>
      </div>
      <div class="ngrid"><div class="blocks-col"><div class="blocks" id="d-blocks">${p.blocks.map(b => blockHTML(b, p)).join("")}</div>${link ? `<div class="n-linked">${link}</div>` : ""}</div>
        ${margin}</div>
    </article>`;
  }
  function reconcileBlocks() {
    const p = cur(), box = $("#d-blocks", host);
    if (!p || !box) return;
    const want = p.blocks.map(b => ({ b, s: bsig(b) }));
    const ids = new Set(want.map(w => w.b.id));
    for (const el of $$<HTMLElement>(".blk", box)) if (!ids.has(el.dataset.id ?? "") && !el.classList.contains("leaving")) el.remove();
    want.forEach(({ b, s }, i) => {
      let el = $<HTMLElement>(`.blk[data-id="${CSS.escape(b.id)}"]`, box);
      if (el && el.dataset.sig !== s) {
        // keep the DOM only while the student is typing in it; a focused button (수락/거절) must not freeze the block
        const fo = document.activeElement;
        if (fo instanceof HTMLElement && fo.isContentEditable && el.contains(fo)) el.dataset.sig = s;
        else { const fresh = h(blockHTML(b, p)); fresh.dataset.sig = s; el.replaceWith(fresh); el = fresh; }
      } else if (!el) { el = h(blockHTML(b, p)); el.dataset.sig = s; }
      const at = box.children[i];
      if (at !== el) box.insertBefore(el, at ?? null);
    });
    ghostHint();
  }
  function setSave(text: string) { const s = $("#d-save", host); if (s) s.textContent = text; }
  function apply(op: Parameters<AppD["ctx"]["actions"]["notes"]["apply"]>[0]) { return app.act("notes", () => ctx.actions.notes.apply(op)); }

  // ---------- open ----------
  function open(id: string, instant: boolean) {
    const go = () => {
      page = id;
      const box = must("#d-npage", host);
      if (ctx.ui.renderStudyDrafts?.(box)) return;
      if (id.startsWith("mat-")) box.innerHTML = materialHTML(id.slice(4));
      else if (isStudy(id)) box.innerHTML = studyHTML();
      else if (!id && app.live()) box.innerHTML = liveEmptyHTML();
      else { const p = cur(); box.innerHTML = p ? pageHTML(p) : `<div class="n-missing"><p class="t-title">이 노트를 찾지 못했어요</p><a class="btn sm ghost" href="#notes" data-go="notes">기본 노트로</a></div>`; }
      $$<HTMLElement>(".blk", box).forEach(b => { const p = cur(), blk = p?.blocks.find(x => x.id === b.dataset.id); if (blk) b.dataset.sig = bsig(blk); });
      markTree();
      if (isStudy(id)) bindStudy();
      ghostHint();
      if (!instant) window.scrollTo(0, 0);
    };
    const toStudy = isStudy(id), fromCard = !!$(".bpage", host);
    if (instant || reduced() || typeof document.startViewTransition !== "function" || !(toStudy && fromCard || isStudy(page))) {
      go();
      if (!instant) anim($("#d-npage", host), [{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: "none" });
      return;
    }
    document.documentElement.classList.toggle("vt-back", !toStudy);
    const vt = document.startViewTransition(go);
    void vt.finished.finally(() => document.documentElement.classList.remove("vt-back"));
  }

  // ---------- block editing ----------
  const blkOf = (el: Element) => el.closest<HTMLElement>(".blk");
  const dataOf = (el: Element) => { const id = blkOf(el)?.dataset.id; return cur()?.blocks.find(b => b.id === id); };
  /** The block's own words. The agent's inline ghost is never part of them until the student accepts it. */
  function ownText(t: HTMLElement): string {
    const gs = $$<HTMLElement>(".ghost-tx", t);
    gs.forEach(g => { g.hidden = true; });
    const s = t.innerText;
    gs.forEach(g => { g.hidden = false; });
    return s.replace(/\u00a0/g, " ");
  }
  function acceptGhost(ghost: HTMLElement) {
    const t = ghost.parentElement?.closest<HTMLElement>("[contenteditable]:not([contenteditable='false'])");
    ghost.replaceWith(document.createTextNode(GHOST_HINT));
    passGhost();
    const b = t ? dataOf(t) : undefined;
    if (t && b) apply({ op: "update", noteId: page, blockId: b.id, patch: { text: ownText(t) } });
    toast("제안을 받아 썼어요 · 이제 내 문장이에요", { ms: 1800 });
  }
  /** Esc, ✕ or simply typing on: the suggestion goes away and is never saved. */
  function dismissGhost(ghost: HTMLElement, said: boolean) {
    ghost.remove();
    passGhost();
    if (said) ctx.ui.announce("에이전트 제안을 거절했어요");
  }
  function onInput(e: Event) {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t?.matches("[contenteditable]") || t.id === "d-ntitle") return;
    const b = dataOf(t);
    if (!b) return;
    // a paste or an IME keystroke that slipped past keydown still counts as passing on the ghost
    const g = $<HTMLElement>(".ghost-tx", t);
    if (g) dismissGhost(g, false);
    const txt = ownText(t);
    if (txt === "/" || (txt.startsWith("/") && slashOpen)) openSlash(t, txt.slice(1)); else closeSlash();
    const field = t.classList.contains("tg-in") ? "caption" : "text";
    setSave("저장 중…");
    const key = b.id + field;
    clearTimeout(saveT.get(key));
    saveT.set(key, window.setTimeout(() => { saveT.delete(key); apply({ op: "update", noteId: page, blockId: b.id, patch: { [field]: txt.replace(/^\/.*$/, "") } }); setSave("저장됨 · 방금"); }, 450));
  }
  function flush(t: HTMLElement) {
    const b = dataOf(t);
    if (!b) return;
    for (const f of ["text", "caption"]) { const k = b.id + f, id = saveT.get(k); if (id !== undefined) { clearTimeout(id); saveT.delete(k); apply({ op: "update", noteId: page, blockId: b.id, patch: { [f]: ownText(t) } }); } }
  }
  function focusBlock(id: string, atEnd: boolean) {
    const el = $<HTMLElement>(`.blk[data-id="${CSS.escape(id)}"] [contenteditable]`, host);
    if (!el) return;
    el.focus();
    if (atEnd) { const s = getSelection(); s?.selectAllChildren(el); s?.collapseToEnd(); }
  }
  function onKeyDown(e: KeyboardEvent) {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t) return;
    if (slashOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); slashSel = (slashSel + (e.key === "ArrowDown" ? 1 : -1) + slashItems.length) % slashItems.length; paintSlash(); return; }
      if (e.key === "Enter") { e.preventDefault(); pickSlash(slashItems[slashSel]); return; }
      if (e.key === "Escape") { e.preventDefault(); closeSlash(); return; }
    }
    if (t.id === "d-ntitle") { if (e.key === "Enter") { e.preventDefault(); const first = cur()?.blocks.find(b => b.type === "p" || b.type.startsWith("h")); t.blur(); if (first) focusBlock(first.id, false); } return; }
    if (!t.matches("[contenteditable]")) return;
    const ghost = $<HTMLElement>(".ghost-tx", t);
    if (ghost && (e.key === "Tab" || e.key === "Enter") && !e.shiftKey && !e.isComposing) { e.preventDefault(); acceptGhost(ghost); return; }
    if (ghost && e.key === "Escape") { e.preventDefault(); dismissGhost(ghost, true); return; }
    // the first real keystroke (a character, an IME key, a deletion) passes on the suggestion: it is never saved as the student's text
    if (ghost && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete" || e.key === "Process" || e.isComposing)) dismissGhost(ghost, false);
    const b = dataOf(t);
    if (!b) return;
    if (e.key === " " && ownText(t).trim() === "" && b.type === "p") { e.preventDefault(); ai("note-continue", b.id); return; }
    if (e.key === "Enter" && !e.shiftKey && !t.classList.contains("tg-in")) {
      e.preventDefault();
      flush(t);
      const nb: Block = { id: "b" + Date.now().toString(36), type: b.type === "todo" ? "todo" : "p", text: "", checked: b.type === "todo" ? false : undefined, by: "student", provenance: "user-authored" };
      apply({ op: "insert", noteId: page, afterId: b.id, block: nb });
      reconcileBlocks();
      const ne = $(`.blk[data-id="${nb.id}"]`, host);
      anim(ne, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 180, fill: "none" });
      focusBlock(nb.id, false);
      return;
    }
    if (e.key === "Backspace" && ownText(t) === "" && (cur()?.blocks.length ?? 0) > 1) {
      e.preventDefault();
      const p = cur(), i = p?.blocks.findIndex(x => x.id === b.id) ?? -1, prev = i > 0 ? p?.blocks[i - 1] : undefined;
      apply({ op: "remove", noteId: page, blockId: b.id });
      reconcileBlocks();
      if (prev) focusBlock(prev.id, true);
    }
  }
  function onChange(e: Event) {
    const cb = e.target instanceof HTMLInputElement ? e.target : null;
    if (!cb?.closest(".btodo")) return;
    const b = dataOf(cb);
    if (!b) return;
    const lab = cb.closest(".btodo");
    lab?.classList.toggle("done", cb.checked);
    if (cb.checked) anim(lab?.querySelector(".box"), [{ transform: "scale(.82)" }, { transform: "none" }], { duration: 420, easing: E.success, fill: "none" });
    apply({ op: "update", noteId: page, blockId: b.id, patch: { checked: cb.checked } });
  }
  function onFocusOut(e: FocusEvent) {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t) return;
    if (t.id === "d-ntitle") { const v = t.innerText.trim(); if (v && v !== cur()?.title) apply({ op: "rename", noteId: page, title: v }); return; }
    if (t.matches("[contenteditable]")) { flush(t); life.timeout(() => { if (!host.contains(document.activeElement)) reconcileBlocks(); }, 0); }
  }
  function onClick(e: MouseEvent) {
    const b = closest<HTMLElement>(e, "button, [data-open]");
    if (!b || b.matches("[data-go], [data-mat-add], [data-mat-lib], [data-mat-src]")) return;
    if (b.dataset.ghost) { const g = b.closest<HTMLElement>(".ghost-tx"); if (g) { if (b.dataset.ghost === "ok") acceptGhost(g); else dismissGhost(g, true); } return; }
    if (b.dataset.open) { app.go("notes", b.dataset.open); return; }
    if (b.dataset.src) { app.openSource(b.dataset.src); return; }
    if (b.classList.contains("tg-b")) {
      const d = dataOf(b), tg = b.closest(".btg");
      if (!d || !tg) return;
      const openNow = !d.open;
      tg.classList.toggle("open", openNow); b.setAttribute("aria-expanded", String(openNow));
      if (openNow) anim(tg.querySelector(".tg-body"), [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 200, fill: "none" });
      apply({ op: "update", noteId: page, blockId: d.id, patch: { open: openNow } });
      return;
    }
    if (b.dataset.ai) { void decideAi(b, b.dataset.ai === "ok"); return; }
    if (b.dataset.aiKind) { ai(b.dataset.aiKind as ProposalKind, null); return; }
    if (b.classList.contains("sg-play")) { playSeg(b.closest(".bseg")); return; }
    if (b.classList.contains("slash-i")) { pickSlash(slashItems[Number(b.dataset.i)]); return; }
    if (b.id === "d-ver") { const p = cur(); toast(`버전 ${p?.version ?? 1} · 저장 ${esc(p?.savedAt ?? "")} · 블록마다 누가 썼는지 남아요`, { ms: 3200 }); return; }
    if (b.dataset.read !== undefined) { ctx.actions.study.toggleRead(Number(b.dataset.read)); return; }
    if (b.dataset.check !== undefined) { const q = b.closest(".u-check")?.querySelector(".u-q"); q?.setAttribute("aria-expanded", "true"); ctx.actions.study.toggleCheck(Number(b.dataset.check)); return; }
    if (b.classList.contains("u-q")) { b.setAttribute("aria-expanded", String(b.getAttribute("aria-expanded") !== "true")); return; }
    if (b.id === "d-share") { toast("공유 사본을 만들었어요 · 진도(읽음 체크)는 따라가지 않아요 (데모)", { ms: 3200 }); return; }
    if (b.dataset.unitQuote !== undefined) { const u = m().study.units[Number(b.dataset.unitQuote)]; if (u?.quote) ctx.actions.openSource({ sourceId: u.quote.sourceId, span: u.quote.span ?? undefined }); return; }
    if (b.dataset.matOpen) { ctx.actions.materials.open(b.dataset.matOpen); return; }
    if (b.dataset.matPublish) { ctx.actions.materials.publish(b.dataset.matPublish); return; }
    if (b.dataset.matRemove) { ctx.actions.materials.remove(b.dataset.matRemove); return; }
  }
  function onToc(e: MouseEvent) {
    const a = closest<HTMLAnchorElement>(e, ".st-toc a");
    if (!a) return;
    e.preventDefault();
    $(`#d-u${a.dataset.u}`, host)?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
  }

  // slash menu
  let slashOpen = false, slashSel = 0, slashItems: Slash[] = [], slashFor: HTMLElement | null = null;
  function openSlash(t: HTMLElement, q: string) {
    slashFor = t; slashItems = SLASH.filter(s => (!app.live() || !LIVE_OFF.has(s[0])) && (!q || s[2].includes(q) || s[0].startsWith(q)));
    if (!slashItems.length) { closeSlash(); return; }
    let menu = $("#d-slash", host);
    const fresh = !menu;
    if (!menu) { menu = h('<div class="slash" id="d-slash" role="listbox" aria-label="블록 종류"></div>'); must("#d-npage", host).appendChild(menu); }
    slashOpen = true; slashSel = Math.min(slashSel, slashItems.length - 1);
    paintSlash();
    const r = t.getBoundingClientRect(), pr = must("#d-npage", host).getBoundingClientRect();
    menu.style.left = Math.min(r.left - pr.left, pr.width - 310) + "px"; menu.style.top = r.bottom - pr.top + 6 + "px";
    if (fresh) anim(menu, [{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 150, easing: E.sheet, fill: "none" });
  }
  function paintSlash() {
    const menu = $("#d-slash", host);
    if (!menu) return;
    menu.innerHTML = '<div class="sl-g">기본 블록 · LMS · 에이전트</div>' + slashItems.map((s, i) => `<button type="button" class="slash-i ${i === slashSel ? "on" : ""}" data-i="${i}" role="option"><span class="tile ${s[0] === "ai" ? "volt" : ""}">${s[1] === "orb" ? orb() : icon(s[1])}</span><span>${s[2]}</span><span class="t-cap muted">${esc(s[3])}</span></button>`).join("");
    menu.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }
  function closeSlash() { slashOpen = false; slashSel = 0; $("#d-slash", host)?.remove(); }
  function pickSlash(s: Slash | undefined) {
    if (!s || !slashFor) return;
    const b = dataOf(slashFor);
    closeSlash();
    if (!b) return;
    clearTimeout(saveT.get(b.id + "text")); saveT.delete(b.id + "text");
    if (s[0] === "ai") { apply({ op: "update", noteId: page, blockId: b.id, patch: { text: "" } }); ai("note-continue", b.id); return; }
    const type = s[0], sid = SEED_SOURCE[type], src = sid ? m().sources[sid] : undefined;
    const patch: Partial<Omit<Block, "id">> = { type, text: "" };
    if (src) {
      const line = src.highlight ? src.body.slice(src.highlight.start, src.highlight.end) : src.body;
      patch.text = (src.body.split("\n").find(l => l.includes(line)) ?? line).replace(/^\[\d+:\d+\]\s*/, "");
      patch.sourceIds = [src.id]; patch.caption = src.label; patch.provenance = "original";
    }
    if (type === "todo") patch.checked = false;
    apply({ op: "update", noteId: page, blockId: b.id, patch });
    reconcileBlocks();
    const ne = $(`.blk[data-id="${CSS.escape(b.id)}"]`, host);
    anim(ne, [{ opacity: 0, transform: "scale(.99)" }, { opacity: 1, transform: "none" }], { duration: 180, fill: "none" });
    ne?.querySelector<HTMLElement>("[contenteditable]")?.focus();
  }

  // ---------- AI block written in place: thinking → streamed words → ghost (↵ accept / Esc reject) ----------
  function ai(kind: ProposalKind, afterBlockId: string | null) {
    // live: the agent is not connected yet; say so instead of '이미 같은 제안이 있어요'
    if (app.live()) { toast(esc(m().availability.agent.reason || "에이전트는 아직 연결 전이에요"), { orb: true }); return; }
    if (!page || page.startsWith("mat-") || isStudy(page)) { app.go("notes", m().notes.defaultId); life.timeout(() => ai(kind, null), 80); return; }
    const existing = m().proposals.find(p => p.kind === kind && p.pending > 0 && p.steps.some(s => "noteId" in s.op && s.op.noteId === page));
    const prop = existing ? null : app.act("notes", () => ctx.actions.agent.propose({ kind, noteId: page, afterBlockId: afterBlockId ?? undefined }));
    const step = (existing ?? prop)?.steps[0];
    const id = step && step.op.op === "insert" && "block" in step.op ? step.op.block.id : null;
    if (!id) { toast("이 노트에는 이미 같은 제안이 있어요"); return; }
    reconcileBlocks();
    const el = $<HTMLElement>(`.blk[data-id="${CSS.escape(id)}"]`, host);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    if (existing) { anim(el.querySelector(".bai"), [{ boxShadow: "0 0 0 3px var(--volt)" }, { boxShadow: "0 0 0 0 transparent" }], { duration: 700, fill: "none" }); return; }
    void stream(el);
  }
  /** Set on unmount: a block still being written stops instead of writing into the next mount's think pill. */
  let dead = false;
  life.add(() => { dead = true; });
  async function stream(el: HTMLElement) {
    const out = el.querySelector<HTMLElement>(".ai-t"), act = el.querySelector<HTMLElement>(".ai-act"), src = el.querySelector<HTMLElement>(".ai-src"), hd = el.querySelector<HTMLElement>(".ai-h");
    if (!out || !hd) return;
    const text = out.textContent ?? "";
    anim(el, [{ opacity: 0, clipPath: "inset(0 0 100% 0)" }, { opacity: 1, clipPath: "inset(0 0 0 0)" }], { duration: 260, fill: "none" });
    if (reduced()) return;
    const head = hd.innerHTML;
    hd.innerHTML = `<span class="think working">${orb()}<span class="lbl">13주차 전사 읽는 중</span></span>`;
    out.textContent = ""; if (act) act.hidden = true; if (src) src.hidden = true;
    app.think("13주차 전사 읽는 중", true);
    await wait(700);
    if (dead) return;
    const lbl = hd.querySelector(".lbl"); if (lbl) lbl.textContent = "쓰는 중"; app.think("노트 블록 쓰는 중", true);
    for (const w of text.split(" ")) {
      if (!el.isConnected) break;
      const s = document.createElement("span"); s.textContent = w + " "; out.appendChild(s);
      s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: "forwards" });
      await wait(18);
      if (dead) return;
    }
    out.textContent = text; hd.innerHTML = head;
    if (act) { act.hidden = false; anim(act, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 280, fill: "none" }); act.querySelector<HTMLElement>("[data-ai='ok']")?.focus({ preventScroll: true }); }
    if (src) src.hidden = false;
    app.think("제안 준비됨 · 확인 필요", false);
  }
  async function decideAi(btn: HTMLElement, ok: boolean) {
    const pid = btn.dataset.pid ?? "", step = btn.dataset.step ?? "", el = btn.closest<HTMLElement>(".blk");
    if (ok) {
      app.act("notes", () => ctx.actions.agent.accept(pid, step));
      reconcileBlocks();
      const ne = el?.dataset.id ? $(`.blk[data-id="${CSS.escape(el.dataset.id)}"] .bai`, host) : null;
      anim(ne, [{ boxShadow: "0 0 0 3px var(--volt)" }, { boxShadow: "0 0 0 0 transparent" }], { duration: 700, fill: "none" });
      const turn = m().undo?.turn;
      toast("수락함 · 파생 블록으로 남아요", { action: "되돌리기", key: "⌘Z", orb: true, onAction: () => { if (turn !== undefined) ctx.actions.agent.undo(turn); } });
    } else {
      if (el) { el.classList.add("leaving"); await done(anim(el, [{ opacity: 1 }, { opacity: 0, transform: "translateX(8px)" }], { duration: 200 })); el.remove(); }
      app.act("notes", () => ctx.actions.agent.reject(pid, step));
      reconcileBlocks();
      toast("제안을 버렸어요 · 내 노트는 그대로예요");
    }
  }
  function onDocKey(e: KeyboardEvent) {
    if (app.view !== "notes" || document.querySelector("dialog[open]") || !must("#d-cmd").hidden) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("[contenteditable='true'], input, textarea")) return;
    const g = $<HTMLElement>(".bai.ghost [data-ai='ok']", host);
    if (!g) return;
    // ↵ = 수락 only when no control has focus: on a focused 거절 (or any other button) Enter presses that button
    if (e.key === "Enter" && !enterActivates(t)) { e.preventDefault(); void decideAi(g, true); }
    if (e.key === "Escape") { const no = g.parentElement?.querySelector<HTMLElement>("[data-ai='no']"); if (no) { e.preventDefault(); void decideAi(no, false); } }
  }
  // hovering 근거 highlights the blocks that cite the same originals
  function onEvHover(e: PointerEvent) {
    const b = closest<HTMLElement>(e, ".ev-b");
    if (!b) return;
    const on = e.type === "pointerover", ids = (b.dataset.ev ?? "").split(",").filter(Boolean);
    $$<HTMLElement>(".blk", host).forEach(x => { const own = (x.dataset.srcIds ?? "").split(","); if (!x.querySelector(".bai") && own.some(i => ids.includes(i))) x.classList.toggle("ev-hi", on); });
  }
  function playSeg(seg: Element | null) {
    if (!seg) return;
    const bar = seg.querySelector(".sg-bar i"), btn = seg.querySelector(".sg-play");
    if (!bar || !btn) return;
    if (seg.classList.toggle("playing")) {
      btn.innerHTML = icon("pause");
      const a = reduced() ? null : bar.animate([{ transform: "scaleX(.08)" }, { transform: "scaleX(1)" }], { duration: 9500, easing: "linear", fill: "forwards" });
      if (a) a.onfinish = () => { seg.classList.remove("playing"); btn.innerHTML = icon("play"); };
      life.timeout(() => { if (!seg.classList.contains("playing")) { a?.pause(); btn.innerHTML = icon("play"); } }, 9600);
    } else { bar.getAnimations().forEach(a => a.pause()); btn.innerHTML = icon("play"); }
  }
  // ⋮⋮ drag to reorder (FLIP); the order is saved with one move op
  function onHandleDown(e: PointerEvent) {
    const hd = closest<HTMLElement>(e, ".bh");
    if (!hd) return;
    e.preventDefault();
    const el = blkOf(hd), list = $("#d-blocks", host);
    if (!el || !list) return;
    const y0 = e.clientY;
    let moved = false;
    el.classList.add("dragging");
    const mv = (ev: PointerEvent) => {
      const dy = ev.clientY - y0;
      if (Math.abs(dy) > 3) moved = true;
      el.style.transform = `translateY(${dy}px) rotate(${Math.max(-1.5, Math.min(1.5, dy * 0.01))}deg)`;
      const others = $$<HTMLElement>(".blk", list).filter(x => x !== el);
      const tgt = others.find(x => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; }) ?? null;
      if (tgt !== el.nextElementSibling) {
        const firstR = new Map(others.map(o => [o, o.getBoundingClientRect()]));
        list.insertBefore(el, tgt);
        if (!reduced()) others.forEach(o => { const a = firstR.get(o), b = o.getBoundingClientRect(); if (a && Math.abs(a.top - b.top) > 1) o.animate([{ transform: `translateY(${a.top - b.top}px)` }, { transform: "none" }], { duration: 200, easing: E.io }); });
      }
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
      el.classList.remove("dragging"); el.style.transform = "";
      if (!moved) { toast("위·아래로 끌어서 옮기기 · / 로 블록 바꾸기", { ms: 2200 }); return; }
      const index = $$<HTMLElement>(".blk", list).indexOf(el);
      anim(el, [{ transform: "scale(1.01)" }, { transform: "none" }], { duration: 280, easing: E.settle, fill: "none" });
      apply({ op: "move", noteId: page, blockId: el.dataset.id ?? "", index });
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  /** Inline ghost suggestion on the first paragraph of the lecture note: Tab or ↵ accepts, Esc rejects (✓ / ✕ on touch).
   *  Typing on passes on it; until it is accepted it is never part of the saved text (ownText). */
  function ghostHint() {
    if (app.live() || ghostPassed() || !page || page !== m().notes.defaultId) return;
    const first = cur()?.blocks.find(b => b.type === "p" && b.text.trim());
    if (!first || first.text.includes(GHOST_HINT.trim())) return;
    const p = $<HTMLElement>(`.blk[data-id="${CSS.escape(first.id)}"] [contenteditable]`, host);
    if (p && !$(".ghost-tx", p)) { p.insertAdjacentHTML("beforeend", `<span class="ghost-tx" contenteditable="false">${esc(GHOST_HINT)}<span class="gt-acts"><button type="button" class="gt-b ok" data-ghost="ok" aria-label="에이전트 제안 수락">✓</button><button type="button" class="gt-b" data-ghost="no" aria-label="에이전트 제안 거절">✕</button></span></span>`); anim($(".ghost-tx", p), [{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay: 500, fill: "backwards" }); }
  }

  // ---------- 복습 노트 (locked study template) ----------
  /** Live with no note page yet: say why (core's reason), point at the real course notes in 설정, keep 내 자료 reachable. */
  function liveEmptyHTML() {
    const vm = m();
    return `<article class="ndoc n-live-empty">
      <div class="nhead"><h1 class="t-page">노트</h1></div>
      <div class="td-unavail"><span class="td-q" aria-hidden="true">${icon("note")}</span><div><b class="t-title">아직 노트 페이지가 없어요</b><p class="t-label soft">${esc(vm.availability.notes.reason)}</p>
        <p class="n-acts"><a class="btn sm" href="#settings" data-go="settings">${icon("link", "s")}설정에서 강의 노트 쓰기</a><button type="button" class="btn sm ghost" data-mat-add>${icon("plus", "s")}자료 붙여넣기</button></p></div></div>
      ${vm.materials.length ? `<h2 class="t-section mat-sec">내 자료 <span class="t-cap muted">이 브라우저에만 저장</span></h2><div class="mat-grid">${vm.materials.map(x => `<a class="mat-card" href="#notes/mat-${esc(x.id)}" data-go="notes" data-sub="mat-${esc(x.id)}"><b class="t-title">${esc(x.material.title)}</b><span class="t-cap muted">${esc(x.material.course)} · 날짜 ${x.analysis.dates.length} · 읽음 ${x.read.length}/${x.analysis.units.length}</span></a>`).join("")}</div>` : ""}
      <p class="t-cap muted">${esc(vm.availability.study.reason)}</p>
    </article>`;
  }
  /** V-13: no draft exists this run — an honest empty page, no hash, no hold-to-confirm, no units to tick. */
  function studyEmptyHTML() {
    const vm = m(), p = vm.notes.pages[vm.study.noteId];
    const course = p?.course ?? app.course("ec");
    const why = vm.source === "live" ? vm.availability.study.reason : `${course.name} 수업 자료를 이번 수집에서 읽지 못해 복습 노트 초안을 만들지 않았어요 · ${course.statusWord}`;
    return `<article class="study study-none" style="view-transition-name: note-card">
      <header class="st-head"><div><span class="wc-k">${icon("retry", "s")}복습 노트<span class="sw ${cc(course)}"></span>${esc(course.name)}${p ? ` · ${p.week}주차` : ""}</span><h1 class="t-page" style="view-transition-name: note-title">${esc(p?.title ?? "복습 노트")}</h1>
        <div class="nprops"><span class="np"><span class="k">상태</span><span class="chip st-wait" id="d-st-state">초안 아직 없음</span></span></div></div>
        <div class="st-act"><span class="st-btns"><button type="button" class="btn sm quiet" data-open="${esc(vm.notes.defaultId)}">${icon("chev", "s flip")}강의 노트로</button></span></div></header>
      <div class="td-unavail st-empty"><span class="td-q t-num-m" aria-hidden="true">?</span><div><b class="t-title">확인할 초안이 없어요</b><p class="t-label soft">${esc(why)}</p><p class="t-cap muted">초안이 생기면 여기서 읽고, 꾹 눌러 확인해야 확정돼요. 에이전트는 초안까지만 만들어요.</p></div></div>
    </article>`;
  }
  function studyHTML() {
    const vm = m(), s = vm.study, p = vm.notes.pages[s.noteId];
    if (s.state === "none") return studyEmptyHTML();
    const course = p?.course ?? app.course("ec");
    const exam = vm.segments.filter(x => x.why.includes("시험"));
    return `<article class="study ${s.confirmed ? "confirmed" : ""}" style="view-transition-name: note-card">
      <header class="st-head">
        <div><span class="wc-k">${icon("retry", "s")}복습 노트<span class="sw ${cc(course)}"></span>${esc(course.name)} · ${p?.week ?? ""}주차</span><h1 class="t-page" style="view-transition-name: note-title">${esc(p?.title ?? "복습 노트")}</h1>
          <div class="nprops"><span class="np"><span class="k">상태</span><span class="chip ${s.confirmed ? "st-ok" : "st-draft"}" id="d-st-state">${s.confirmed ? `확정 · 해시 ${esc(s.draftHash)}` : `초안 · 해시 ${esc(s.draftHash)}`}</span></span><span class="np"><span class="k">진도</span><b class="num" id="d-st-prog">읽음 ${s.label}</b></span><span class="np"><span class="k">확인 질문</span><b class="num">${s.checked.length}/${s.questions.length}</b></span><span class="np"><span class="drv">${orb()}파생 · 근거 ${p?.sourceCount ?? 0}</span></span></div></div>
        <div class="st-act">${s.confirmed ? `<span class="chip st-ok">${icon("check", "s")}확정됨</span>` : `<button type="button" class="hold" id="d-hold" aria-label="꾹 눌러 확인하고 저장 (0.9초)"><svg class="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="fill" cx="18" cy="18" r="15"/></svg><span class="hl-t">확인하고 저장</span><small>꾹 누르기</small></button>`}
          <span class="st-btns"><button type="button" class="btn sm quiet" id="d-share">${icon("share", "s")}공유 사본</button><button type="button" class="btn sm quiet" data-open="${esc(vm.notes.defaultId)}">${icon("chev", "s flip")}강의 노트로</button></span></div>
      </header>
      <p class="st-note t-label">${s.confirmed ? "확정했어요. 이제부터 고치는 건 내 수정본으로 남고 다시 승인할 필요는 없어요." : `에이전트가 강의 전사와 공지에서 ${esc(s.drafted)}에 만든 초안이에요. 지금 보는 초안(해시 ${esc(s.draftHash)})을 확인해야 확정돼요.`}</p>
      <div class="st-grid">
        <nav class="st-toc" aria-label="목차">${s.units.map((u, i) => `<a href="#notes/study" data-u="${i}" class="${s.read.includes(i) ? "read" : ""}"><span class="num">${i + 1}</span>${esc(u.title)}${s.read.includes(i) ? icon("check", "s") : ""}</a>`).join("")}
          <details class="st-int"><summary>무결성 · 세부</summary><p class="t-cap">${esc(s.integrity)}</p></details></nav>
        <div class="st-body">${s.units.map((u, i) => `<section class="unit" id="d-u${i}">
          <div class="u-h"><span class="u-n num">${i + 1}</span><h2>${esc(u.title)}</h2><span class="src"><span class="src-k">원문</span>${esc(u.locator)}</span></div>
          <p class="u-pre"><b>읽기 전 질문</b>${esc(u.question)}</p>
          <p class="u-p">${esc(u.body)}</p>
          ${u.quote ? `<blockquote class="u-quote"><button type="button" class="tc num" data-unit-quote="${i}">${icon("play", "s")}${esc(u.quote.timecode)}</button>“${esc(u.quote.text)}”</blockquote>` : ""}
          <div class="u-check"><span class="t-cap muted">${s.read.includes(i) ? "읽었어요 · 진도에 반영" : "다 읽었으면 체크해요"}</span><button type="button" class="btn sm ${s.read.includes(i) ? "ghost" : ""}" data-read="${i}">${s.read.includes(i) ? `${icon("check", "s")}읽었어요` : "읽음 체크"}</button></div>
        </section>`).join("")}
          <section class="unit qs"><div class="u-h"><span class="u-n num">?</span><h2>확인 질문</h2><span class="src"><span class="src-k">원문</span>퀴즈 3 공지 · 13주차 전사</span></div>
          ${s.questions.map((q, i) => `<div class="u-check"><button type="button" class="u-q" aria-expanded="${s.checked.includes(i)}"><b>Q${i + 1}</b>${esc(q.q)}<span class="u-a">${esc(q.a)}</span></button><button type="button" class="btn sm ${s.checked.includes(i) ? "ghost" : ""}" data-check="${i}">${s.checked.includes(i) ? `${icon("check", "s")}풀었어요` : "풀었어요"}</button></div>`).join("")}</section></div>
        <aside class="st-margin">${exam.map(x => `<div class="mcard"><b>시험 포인트</b><p><button type="button" class="tc num" ${srcRef(x.sourceId)}>${icon("play", "s")}${esc(x.timecode)}</button>${esc(x.title)} · ${esc(x.why)}</p></div>`).join("")}<div class="mcard"><b>제출</b><p>퀴즈 3은 LMS에서 직접 내요 · 에이전트는 초안까지만 만들어요</p></div><div class="mcard mine"><b>내 메모</b><p>계산 두 번 풀기. 중점 공식부터.</p></div></aside>
      </div>
    </article>`;
  }
  function bindStudy() {
    const btn = $<HTMLButtonElement>("#d-hold", host);
    if (btn) holdToConfirm(btn, () => {
      const ok = ctx.actions.study.confirm(m().study.draftHash);
      toast(ok ? `확정 · 지금 본 초안(${esc(m().study.draftHash)})을 저장했어요` : "초안이 바뀌어서 다시 확인해야 해요", { orb: ok });
    });
  }
  /** Hold-to-confirm (M9): the ring fills linearly over 900 ms; an early release rewinds in 220 ms. */
  function holdToConfirm(btn: HTMLButtonElement, fire: () => void) {
    let a: Animation | null = null, fin = false;
    const fill = btn.querySelector<SVGCircleElement>(".fill"), C = 2 * Math.PI * 15;
    if (!fill) return;
    fill.style.strokeDasharray = String(C); fill.style.strokeDashoffset = String(C);
    const start = (e: Event) => {
      if (fin) return;
      e.preventDefault(); btn.classList.add("holding");
      a = fill.animate([{ strokeDashoffset: C }, { strokeDashoffset: 0 }], { duration: 900, easing: "linear", fill: "forwards" });
      a.onfinish = () => { fin = true; btn.classList.remove("holding"); btn.classList.add("done"); fire(); };
    };
    const cancel = () => {
      if (fin || !a) return;
      btn.classList.remove("holding");
      const now = parseFloat(getComputedStyle(fill).strokeDashoffset) || 0;
      a.cancel(); a = null;
      fill.animate([{ strokeDashoffset: now }, { strokeDashoffset: C }], { duration: 220, easing: E.out });
    };
    btn.addEventListener("pointerdown", start); btn.addEventListener("pointerup", cancel); btn.addEventListener("pointerleave", cancel);
    btn.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
    btn.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") cancel(); });
  }

  // ---------- the student's own material as a reading page ----------
  function materialHTML(id: string) {
    const x = m().materials.find(v => v.id === id);
    if (!x) return `<div class="n-missing"><p class="t-title">이 자료를 찾지 못했어요</p><p class="t-label muted">다른 탭에서 지웠거나 이 브라우저에 저장되지 않았어요.</p><button type="button" class="btn sm ghost" data-mat-lib>자료함 열기</button></div>`;
    const units = x.analysis.units, read = new Set(x.read);
    return `<article class="ndoc mat-doc">
      <div class="ncover c-lilac"><span class="nc-pat"></span></div>
      <div class="nhead"><span class="nicon t-num-m" aria-hidden="true">${esc(x.material.title.slice(0, 1))}</span>
        <h1 class="t-page">${esc(x.material.title)}</h1>
        <div class="nprops"><span class="np"><span class="k">과목</span><span class="chip">${esc(x.material.course)}</span></span><span class="np"><span class="k">종류</span>${x.material.kind === "transcript" ? "강의 전사" : "공지"}</span><span class="np"><span class="k">날짜</span><b class="num">${x.analysis.dates.length}</b></span><span class="np"><span class="k">읽음</span><b class="num" id="d-mat-prog">${read.size}/${units.length}</b></span>
          <span class="np save">${x.unsaved ? '<span class="chip st-wait">이 탭에만 · 저장 실패</span>' : `<span class="k">${icon("done", "s")}</span><span>이 브라우저에 저장</span>`}</span></div>
      </div>
      <div class="ngrid"><div class="blocks-col">
        <div class="mat-acts"><button type="button" class="btn sm ghost" data-mat-open="${esc(x.id)}">${icon("eye", "s")}원문 리더로 열기</button>${x.published ? '<span class="chip st-ok">자료함에 게시됨</span>' : `<button type="button" class="btn sm" data-mat-publish="${esc(x.id)}">자료함에 게시</button>`}<button type="button" class="btn sm quiet" data-mat-remove="${esc(x.id)}">${icon("trash", "s")}삭제</button></div>
        <h2 class="t-section mat-sec">날짜 후보 <span class="t-cap muted">원문 줄에서 찾은 것 · 확인 필요는 직접 골라요</span></h2>
        ${x.analysis.dates.length ? x.analysis.dates.map(d => `<div class="bclip mat-date ${d.needsReview ? "review" : ""}"><span class="wc-k">${icon("cal", "s")}<b class="num">${esc(d.date ?? "날짜 미정")}${d.time ? " " + esc(d.time) : ""}</b>${d.needsReview ? '<span class="chip st-draft">확인 필요</span>' : '<span class="chip st-ok">원문에서 확정</span>'}</span><div class="quote">${materialQuote(x.material.body, d.start, d.end)}</div>${d.reason ? `<p class="it-why">${icon("eye", "s")}<span>${esc(d.reason)}</span></p>` : ""}<div class="src"><span class="src-k">원문</span><span>${esc(x.material.title)}</span><span class="sep">·</span><button type="button" data-mat-src="${esc(x.id)}" data-start="${d.start}" data-end="${d.end}">본문에서 보기</button></div></div>`).join("") : '<p class="t-label muted">날짜를 찾지 못했어요.</p>'}
        <h2 class="t-section mat-sec">읽기 <span class="t-cap muted">단위마다 읽음 표시 · 진도는 이 브라우저에만</span></h2>
        <div class="blocks mat-units">${units.map(u => `<label class="blk b-todo mat-u ${read.has(u.id) ? "read" : ""}"><span class="bh" aria-hidden="true"></span><span class="bin"><span class="btodo ${read.has(u.id) ? "done" : ""}"><input type="checkbox" class="sr" data-unit="${esc(u.id)}" ${read.has(u.id) ? "checked" : ""} aria-label="읽음 표시"><span class="box">${icon("check", "s")}</span></span><span class="bt p">${esc(u.text)}</span></span></label>`).join("")}</div>
      </div><aside class="nmargin"><div class="mnote ag">${orb()}<div><b>에이전트</b><span class="t-cap muted">읽기만</span><p>붙여넣은 원문을 날짜 후보와 읽기 단위로만 나눴어요. 요약이나 제출은 하지 않아요.</p></div></div></aside></div>
    </article>`;
  }
  function onMatChange(e: Event) {
    const cb = e.target instanceof HTMLInputElement ? e.target : null;
    if (!cb?.dataset.unit || !page.startsWith("mat-")) return;
    cb.closest(".btodo")?.classList.toggle("done", cb.checked);
    cb.closest(".mat-u")?.classList.toggle("read", cb.checked);
    if (cb.checked) anim(cb.parentElement?.querySelector(".box"), [{ transform: "scale(.82)" }, { transform: "none" }], { duration: 420, easing: E.success, fill: "none" });
    app.act("notes", () => ctx.actions.materials.setRead(page.slice(4), cb.dataset.unit ?? "", cb.checked));
    const x = m().materials.find(v => v.id === page.slice(4));
    if (x) reel($("#d-mat-prog", host), `${x.read.length}/${x.analysis.units.length}`);
  }

  app.notes = { ai: kind => { if (app.view !== "notes") { app.go("notes", m().notes.defaultId); life.timeout(() => ai(kind, null), 300); } else ai(kind, null); } };

  return {
    mount(el) {
      host = el;
      host.innerHTML = `<div class="notes"><aside class="ntree" id="d-ntree" aria-label="노트 목록">${treeHTML(m())}</aside><div class="npage" id="d-npage"></div></div>`;
      host.addEventListener("click", onClick);
      host.addEventListener("click", onToc);
      host.addEventListener("input", onInput);
      host.addEventListener("keydown", onKeyDown);
      host.addEventListener("change", onChange);
      host.addEventListener("change", onMatChange);
      host.addEventListener("focusout", onFocusOut);
      host.addEventListener("pointerover", onEvHover);
      host.addEventListener("pointerout", onEvHover);
      host.addEventListener("pointerdown", onHandleDown);
      life.on(document, "keydown", onDocKey);
    },
    show(sub, first) {
      const want = sub && (m().notes.pages[sub] || sub.startsWith("mat-")) ? sub : m().notes.defaultId;
      if (want !== page || first || app.live()) open(want, first);
      else if (first) open(want, true);
      must("#d-ntree", host).innerHTML = treeHTML(m()); markTree();
    },
    hide() { closeSlash(); for (const t of $$<HTMLElement>("[contenteditable='true']", host)) if (t.contains(document.activeElement)) flush(t); },
    change(vm, c, mine) {
      if (!host || !c.scopes.some(s => ["notes", "agent", "study", "materials", "review", "board", "run"].includes(s))) return;
      const tree = $("#d-ntree", host);
      if (tree && !(mine && c.scopes.length === 1 && c.scopes[0] === "notes")) { tree.innerHTML = treeHTML(vm); markTree(); }
      if (app.view !== "notes") return;
      if (ctx.ui.renderStudyDrafts?.(must("#d-npage", host))) return;
      if (page.startsWith("mat-")) { if (c.scopes.includes("materials") && !mine) open(page, true); return; }
      if (isStudy(page)) { if (c.scopes.includes("study")) { const y = scrollY; open(page, true); window.scrollTo(0, y); if (vm.study.confirmed && mine === false) anim($("#d-st-state", host), [{ transform: "scale(.9)" }, { transform: "none" }], { duration: 420, easing: E.snap }); } return; }
      if (!page && vm.source === "live") { if (c.scopes.some(s => s === "notes" || s === "materials" || s === "run")) open(vm.notes.defaultId, true); return; }
      if (c.scopes.includes("notes") || c.scopes.includes("agent")) {
        if (!vm.notes.pages[page]) { open(vm.notes.defaultId, true); return; }
        reconcileBlocks();
        const p = cur();
        if (p && !mine) { const t = $<HTMLElement>("#d-ntitle", host); if (t && t !== document.activeElement && t.textContent !== p.title) t.textContent = p.title; setSave(`저장됨 · ${p.savedAt}`); const v = $("#d-ver", host); if (v) v.textContent = `버전 ${p.version}`; }
        else if (p) { const v = $("#d-ver", host); if (v) v.textContent = `버전 ${p.version}`; }
      }
      if (c.scopes.includes("study")) { const lk = $(".n-linked", host), p = cur(); if (lk && p) { const html = h(pageHTML(p)).querySelector(".n-linked"); if (html) lk.replaceWith(html); } }
    },
  };
}
