// Option B 「스튜디오」 — the owner-chosen basis (2026-11-29). Ported from
// docs/design/ui/v3/trials/B (static reference) onto the shared core: all data
// comes from ctx.model, all changes go through ctx.actions. Trial-only flourishes
// that need a live backend or frame-perfect animation (connector hover lines,
// fleet Gantt scrub replay, morning-drop curtain, ticker decode) are not ported;
// the layout, type system and interactions are.
import type {
  AppContext, BlockView, BoardItemView, CourseView, OptionUI, ProposalView, Route, ViewId, ViewModel,
} from "../../core/types.js";
import css from "./style.css";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ICON = (n: string) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const sw = (swatch: string) => `<i class="sw" style="--c:var(--c-${swatch})"></i>`;
const VIEWS: { id: ViewId; label: string; icon: string; key: string }[] = [
  { id: "today", label: "오늘", icon: "today", key: "G T" },
  { id: "board", label: "보드", icon: "board", key: "G B" },
  { id: "notes", label: "노트", icon: "notes", key: "G N" },
  { id: "calendar", label: "캘린더", icon: "cal", key: "G C" },
  { id: "courses", label: "과목", icon: "course", key: "G K" },
];

const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<symbol id="i-today" viewBox="0 0 20 20"><path d="M3.5 6.5h13M3.5 10h13M3.5 13.5h8"/><rect x="2.5" y="3" width="15" height="14" rx="3"/></symbol>
<symbol id="i-board" viewBox="0 0 20 20"><rect x="2.5" y="3" width="6.5" height="6" rx="1.6"/><rect x="11" y="11" width="6.5" height="6" rx="1.6"/><path d="M9 6h2.6a2 2 0 0 1 2 2v3"/><circle cx="5.8" cy="14" r="2.4"/></symbol>
<symbol id="i-notes" viewBox="0 0 20 20"><path d="M5 2.8h7l3.5 3.5V16a1.6 1.6 0 0 1-1.6 1.6H5A1.6 1.6 0 0 1 3.4 16V4.4A1.6 1.6 0 0 1 5 2.8z"/><path d="M11.8 2.8v3.6h3.6M6.5 10h7M6.5 13h4.5"/></symbol>
<symbol id="i-cal" viewBox="0 0 20 20"><rect x="2.8" y="4" width="14.4" height="13" rx="2.6"/><path d="M2.8 8h14.4M6.8 2.4v3M13.2 2.4v3"/><path d="M6.5 11.5h2M11.5 11.5h2M6.5 14.2h2"/></symbol>
<symbol id="i-course" viewBox="0 0 20 20"><path d="M3 4.6c2.4-1 4.6-1 7 .4 2.4-1.4 4.6-1.4 7-.4v11c-2.4-1-4.6-1-7 .4-2.4-1.4-4.6-1.4-7-.4z"/><path d="M10 5v11"/></symbol>
<symbol id="i-search" viewBox="0 0 20 20"><circle cx="8.8" cy="8.8" r="5.3"/><path d="M12.8 12.8l4 4"/></symbol>
<symbol id="i-lock" viewBox="0 0 20 20"><rect x="4" y="8.6" width="12" height="8.6" rx="2.2"/><path d="M6.8 8.6V6.4a3.2 3.2 0 0 1 6.4 0v2.2"/></symbol>
<symbol id="i-check" viewBox="0 0 20 20"><path d="M4.2 10.4l3.6 3.6 8-8.2"/></symbol>
<symbol id="i-x" viewBox="0 0 20 20"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></symbol>
<symbol id="i-arrow" viewBox="0 0 20 20"><path d="M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5"/></symbol>
<symbol id="i-ext" viewBox="0 0 20 20"><path d="M7 4.5h8.5V13M15.2 4.8L5 15"/></symbol>
<symbol id="i-play" viewBox="0 0 20 20"><path d="M6.5 4.6v10.8L15.4 10z" fill="currentColor" stroke="none"/></symbol>
<symbol id="i-pause-f" viewBox="0 0 20 20"><rect x="5.4" y="4.5" width="3.2" height="11" rx=".8" fill="currentColor" stroke="none"/><rect x="11.4" y="4.5" width="3.2" height="11" rx=".8" fill="currentColor" stroke="none"/></symbol>
<symbol id="i-plus" viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></symbol>
<symbol id="i-minus" viewBox="0 0 20 20"><path d="M4 10h12"/></symbol>
<symbol id="i-sticky" viewBox="0 0 20 20"><path d="M4 3.5h12v8.2L11.7 16H4z"/><path d="M11.7 16v-4.3H16"/></symbol>
<symbol id="i-text" viewBox="0 0 20 20"><path d="M4.5 5V3.8h11V5M10 3.8v12.4M7.6 16.2h4.8"/></symbol>
<symbol id="i-wire" viewBox="0 0 20 20"><path d="M3.5 15.5C7 15.5 6 5 15.5 5"/><path d="M12 3.6l3.6 1.4-1.5 3.5"/></symbol>
<symbol id="i-frame" viewBox="0 0 20 20"><path d="M6 2.5v15M14 2.5v15M2.5 6h15M2.5 14h15"/></symbol>
<symbol id="i-hand" viewBox="0 0 20 20"><path d="M6.2 10.6V5.4a1.3 1.3 0 0 1 2.6 0v4M8.8 9.2V3.9a1.3 1.3 0 0 1 2.6 0v5.3M11.4 9.2V4.8a1.3 1.3 0 0 1 2.6 0v6.6c0 3.4-2 5.6-5.2 5.6-2.4 0-3.6-1.1-5-3.4l-1.3-2.2a1.2 1.2 0 0 1 2-1.3l1.7 1.9"/></symbol>
<symbol id="i-cursor" viewBox="0 0 20 20"><path d="M4.5 3.5l11 5.2-4.8 1.6-1.7 4.9z"/></symbol>
<symbol id="i-chev" viewBox="0 0 20 20"><path d="M7.5 5l5 5-5 5"/></symbol>
<symbol id="i-chevd" viewBox="0 0 20 20"><path d="M5 7.5l5 5 5-5"/></symbol>
<symbol id="i-chevu" viewBox="0 0 20 20"><path d="M5 12.5l5-5 5 5"/></symbol>
<symbol id="i-panel" viewBox="0 0 20 20"><rect x="2.8" y="3.5" width="14.4" height="13" rx="2.6"/><path d="M12.4 3.5v13"/></symbol>
<symbol id="i-sun" viewBox="0 0 20 20"><circle cx="10" cy="10" r="3.4"/><path d="M10 2.2v1.9M10 15.9v1.9M2.2 10h1.9M15.9 10h1.9M4.5 4.5l1.3 1.3M14.2 14.2l1.3 1.3M4.5 15.5l1.3-1.3M14.2 5.8l1.3-1.3"/></symbol>
<symbol id="i-moon" viewBox="0 0 20 20"><path d="M15.8 12.4A6.3 6.3 0 0 1 7.6 4.2a6.3 6.3 0 1 0 8.2 8.2z"/></symbol>
<symbol id="i-undo" viewBox="0 0 20 20"><path d="M7 5.5L3.5 9 7 12.5"/><path d="M3.8 9H12a4.2 4.2 0 0 1 0 8.4H9.5"/></symbol>
<symbol id="i-grip" viewBox="0 0 20 20"><circle cx="7.5" cy="5" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.5" cy="5" r="1.1" fill="currentColor" stroke="none"/><circle cx="7.5" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.5" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="7.5" cy="15" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.5" cy="15" r="1.1" fill="currentColor" stroke="none"/></symbol>
<symbol id="i-flag" viewBox="0 0 20 20"><path d="M5 17V3.5M5 4h9.5l-2 3.5 2 3.5H5"/></symbol>
<symbol id="i-retry" viewBox="0 0 20 20"><path d="M15.5 9.5a5.5 5.5 0 1 1-1.8-4.1M15.6 3.6v3.6H12"/></symbol>
<symbol id="i-expand" viewBox="0 0 20 20"><path d="M3.5 8V3.5H8M16.5 12v4.5H12M3.5 3.5l5 5M16.5 16.5l-5-5"/></symbol>
<symbol id="i-agent" viewBox="0 0 20 20"><path d="M10.2 2.6c4.3-.1 7.4 3.2 7.2 7.6-.2 4.1-3.4 7.2-7.6 7.1-4.1-.1-7.2-3.3-7.1-7.5.1-4 3.3-7.1 7.5-7.2z" fill="currentColor" stroke="none"/><path d="M10 6.2l.9 2.9 2.9.9-2.9.9-.9 2.9-.9-2.9-2.9-.9 2.9-.9z" fill="#0a0b0d" stroke="none"/></symbol>
</defs></svg>`;

interface Local {
  panelOpen: boolean; fleetOpen: boolean; sheetOpen: boolean; cmdkOpen: boolean;
  cur: number; sel: Set<string>;
  reviewOne: string | null;
  tool: string; trayOpen: boolean; boardSel: Set<string>; undoStack: import("../../core/types.js").BoardOp[];
  wireFrom: string | null;
  cam: { x: number; y: number; z: number };
  playerSec: number; playing: boolean; timer: number | undefined;
  matPage: number; planUndo: string[] | null;
  readbackDone: boolean;
  route: Route;
}

let root: HTMLElement | null = null;
let ctx: AppContext | null = null;
let M: ViewModel | null = null;
let L: Local | null = null;
let unsubs: (() => void)[] = [];
let keyHandler: ((e: KeyboardEvent) => void) | null = null;

const $ = <T extends Element = HTMLElement>(sel: string) => root?.querySelector<T>(sel) ?? null;
const $$ = <T extends Element = HTMLElement>(sel: string) => [...(root?.querySelectorAll<T>(sel) ?? [])];
const courseOf = (id: string): CourseView | undefined => M?.courses.find(c => c.id === id);
const fmtT = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

function skeleton(): string {
  return `${SPRITE}
<div class="app" id="appB">
  <aside class="side" aria-label="사이드바">
    <div class="brand"><span class="mark" aria-hidden="true"><i></i></span><span class="wordmark">LMS-BOT</span>
      <button class="icon-btn side-collapse" data-act="rail" aria-label="사이드바 접기">${ICON("panel")}</button></div>
    <button class="search-btn" data-act="cmdk" aria-label="찾기·실행 (⌘K)">${ICON("search")}<span>찾기·실행</span><kbd>⌘K</kbd></button>
    <nav class="nav" aria-label="목적지"><span class="nav-ind" aria-hidden="true"></span>
      ${VIEWS.map(v => `<a class="nav-item" href="#${v.id}" data-nav="${v.id}">${ICON(v.icon)}<span class="nl">${v.label}</span><span class="count" data-count="${v.id}"></span><kbd>${v.key}</kbd></a>`).join("")}
    </nav>
    <div class="side-sec"><div class="side-h">고정</div>
      <a class="pin" href="#board"><i class="sw" style="--c:var(--c-mint)"></i>기말 지도<span class="pin-k">보드</span></a>
      <a class="pin" href="#notes/study"><i class="sw" style="--c:var(--c-mint)"></i>13주차 복습 노트<span class="pin-k">복습</span></a>
      <button class="pin" data-act="add-material" style="text-align:left">${ICON("plus")}자료 추가<span class="pin-k">자료함</span></button>
    </div>
    <div class="side-foot">
      <button class="needs-pill" data-act="panel" aria-label="필요해요 대기열"><i class="np-dot" aria-hidden="true"></i><span>필요해요</span><b class="np-count num" data-bind="needs-count">0</b><span class="np-top" data-bind="needs-top"></span></button>
      <div class="account"><span class="av" aria-hidden="true">학</span><span class="acc-t"><b>학생</b><small data-bind="sess-line">데모 데이터 · 합성</small></span><i class="sess" aria-hidden="true"></i></div>
    </div>
  </aside>
  <main class="panel" id="panelB">
    <header class="topbar">
      <div class="crumb"><span class="crumb-v" data-bind="crumb">오늘</span><span class="crumb-d"><span class="mono" data-bind="week"></span> <span class="mono now" data-bind="clock"></span></span></div>
      <div class="top-r">
        <span data-bind="next-chip"></span>
        <div class="agent-slot"><button class="agent-pill" data-act="panel"><span class="orb" aria-hidden="true"></span><span>에이전트</span><span class="ap-state" data-bind="ap-state">대기</span></button></div>
        <button class="icon-btn" data-act="panel" aria-label="에이전트 패널 (⌘J)" title="에이전트 패널 ⌘J">${ICON("panel")}</button>
        <button class="icon-btn theme-btn" data-act="theme" aria-label="테마 전환" title="테마 전환"><svg class="sun"><use href="#i-sun"/></svg><svg class="moon"><use href="#i-moon"/></svg></button>
        <button class="icon-btn m-only" data-act="cmdk" aria-label="찾기">${ICON("search")}</button>
      </div>
    </header>
    <div class="views" id="viewsB" tabindex="-1">
      <section class="view" id="v-today" data-view="today" aria-label="오늘"></section>
      <section class="view" id="v-board" data-view="board" aria-label="보드" hidden></section>
      <section class="view" id="v-notes" data-view="notes" aria-label="노트" hidden></section>
      <section class="view" id="v-calendar" data-view="calendar" aria-label="캘린더" hidden></section>
      <section class="view" id="v-courses" data-view="courses" aria-label="과목" hidden></section>
    </div>
  </main>
  <aside class="agent-panel" id="agentPanelB" aria-label="에이전트 패널" hidden>
    <header class="ap-h"><span class="ap-mark">${ICON("agent")}</span><b>에이전트</b><span class="mono dim">⌘J</span><span class="grow"></span><button class="icon-btn sm" data-act="panel" aria-label="닫기">${ICON("x")}</button></header>
    <div class="ap-body" id="apBodyB"></div>
    <form class="composer ap-composer" id="apComposerB" autocomplete="off">
      <textarea rows="2" placeholder="무엇이든 물어보세요 — 데모에서는 ‘보드 정리’, ‘연습문제’, ‘노트 요약’을 알아들어요" aria-label="에이전트에게 묻기"></textarea>
      <div class="bar"><span class="mono dim">근거 범위: 오늘 수집분</span><span class="grow"></span><button class="send" aria-label="보내기">${ICON("arrow")}</button></div>
    </form>
  </aside>
</div>
<nav class="tabbar" aria-label="탭">
  ${VIEWS.map(v => `<a href="#${v.id}" data-nav="${v.id}">${ICON(v.icon)}<span>${v.label}</span></a>`).join("")}
</nav>
<div class="cmdk" id="cmdkB" hidden>
  <div class="cmdk-scrim" data-act="cmdk-close"></div>
  <div class="cmdk-box" role="dialog" aria-modal="true" aria-label="찾기·명령">
    <div class="cmdk-in">${ICON("search")}<input id="cmdkInputB" placeholder="이동하거나, 에이전트에게 시키거나" aria-label="명령" autocomplete="off"><kbd>Esc</kbd></div>
    <div class="cmdk-list" id="cmdkListB" role="listbox"></div>
    <div class="cmdk-foot mono"><span><kbd>↑</kbd><kbd>↓</kbd> 이동</span><span><kbd>↵</kbd> 실행</span><span class="grow"></span><span>에이전트는 제안만 해요 · 제출은 하지 않아요</span></div>
  </div>
</div>
<div class="sheet" id="sheetB" hidden></div>
<div class="toasts" id="toastsB" aria-live="polite"></div>`;
}

// ---------- shared bits ----------
function stageCls(mark: string): string {
  return mark === "done" ? "ok" : mark === "run" ? "run" : mark === "fail" ? "fail" : mark === "wait" ? "wait" : "";
}
function statusCls(c: CourseView): string {
  return c.tone === "ok" ? "done" : c.tone === "fail" ? "fail" : c.tone === "need" ? "auth" : c.tone === "queue" ? "wait" : "";
}
function chipHTML(c: CourseView): string {
  const meta = c.status === "collected" ? (c.newCount ? `<b>+${c.newCount}</b> 새 항목` : "새 항목 0")
    : c.status === "awaiting-auth" ? "로그인에서 멈춤"
    : c.status === "failed" ? "본문에서 멈춤"
    : c.status === "verifying" ? "서버 확인 중"
    : c.status === "collecting" ? "본문 다시 읽는 중" : "차례 대기";
  const glyph = c.status === "collecting" || c.status === "verifying" ? `<i class="spin"></i>` : "";
  return `<button class="cchip${c.tone === "need" ? " need" : ""}" role="listitem" data-course="${c.id}" aria-label="${esc(c.name)} ${esc(c.statusWord)}">
    <span class="cc-name">${sw(c.swatch)}<span>${esc(c.name)}</span></span>
    <span class="status ${statusCls(c)}">${glyph}${esc(c.statusWord)}</span>
    <span class="cc-meta">${meta}</span>
    <span class="cc-pipe" aria-hidden="true">${c.stages.map(s => `<i class="${stageCls(s)}"></i>`).join("")}</span>
  </button>`;
}

function targetButton(label: string, target: import("../../core/types.js").Target, cls = "btn plate go"): string {
  if (target.kind === "handoff") return `<button class="${cls}" data-act="takeover">${esc(label)} ${ICON("arrow")}</button>`;
  if (target.kind === "view") return `<button class="${cls}" data-go="${target.view}" data-sub="${target.sub ?? ""}">${esc(label)} ${ICON("arrow")}</button>`;
  return `<button class="${cls}" data-act="lms" data-label="${esc(target.label)}">${esc(label)}</button>`;
}

// ---------- 오늘 ----------
function renderToday(): void {
  const host = $("#v-today"); if (!host || !M || !L || !ctx) return;
  const m = M;
  const cancelled = m.classes.filter(c => c.state === "cancelled").length;
  const unknownTxt = m.run.unknown.length
    ? m.run.unknown.map(c => `${c.name}은 ${c.statusWord}`).join(", ") + "이라 <b>모름</b>으로 남겼어요."
    : "전 과목 본문까지 확인했어요.";
  const verdictWord = m.run.phase === "complete" ? "수집 완료" : m.run.phase === "failed" ? "수집 실패"
    : m.run.phase === "stopped" ? "수집 전" : m.run.phase === "collecting" ? "수집 중" : "부분 성공";
  const top = m.needs[0];
  const firstCourse = top ? courseOf(top.courseIds[0] ?? "") : undefined;
  const needsHTML = top ? `
    <article class="needs" data-kind="${esc(top.key)}" aria-live="polite">
      <span class="needs-rule" aria-hidden="true"></span>
      <div class="needs-main">
        <div class="needs-top"><span class="needs-chip">${esc(top.chip)}</span>
          ${firstCourse ? `<span class="needs-course">${sw(firstCourse.swatch)}<span>${esc(firstCourse.name)}</span></span>` : ""}
          <span class="needs-trail mono">${esc(top.meta)}</span></div>
        <h2 class="needs-title">${esc(top.title)}</h2>
        <p class="needs-why">${esc(top.why)}</p>
      </div>
      ${top.wait ? `<div class="needs-wait"><span class="wait-t">${esc(top.wait)}</span><small>${esc(m.run.handoff.since)}부터 대기</small></div>` : ""}
      <div class="needs-act">${targetButton(top.primary, top.target)}
        ${m.needs.length > 1 ? `<button class="btn quiet" data-act="panel">+${m.needs.length - 1} 확인할 것</button>` : ""}
      </div>
    </article>` : `
    <article class="needs" data-kind="none"><span class="needs-rule" aria-hidden="true"></span>
      <div class="needs-main"><div class="needs-top"><span class="needs-chip">확인 끝</span></div>
      <h2 class="needs-title">지금 필요한 건 없어요</h2>
      <p class="needs-why">에이전트가 기다리는 확인이 없어요. 새 제안이 오면 여기에 먼저 떠요.</p></div></article>`;

  const order: Record<string, number> = { need: 0, fail: 1, run: 2, queue: 3, ok: 4 };
  const strip = [...m.courses].sort((a, b) => (order[a.tone] ?? 9) - (order[b.tone] ?? 9)).map(chipHTML).join("");

  const rows = m.inbox.map((it, i) => {
    const c = courseOf(it.courseId);
    const kindCls = it.kind === "휴강" ? "off" : it.kind === "영상에서만" ? "video" : it.kind === "마감" ? "due" : "";
    return `<article class="row${i === L!.cur ? " cur" : ""}${L!.sel.has(it.id) ? " sel" : ""}" role="option" data-id="${it.id}" data-course="${it.courseId}" aria-selected="${L!.sel.has(it.id)}" tabindex="-1">
      <span class="swipe-bg" aria-hidden="true"><span>보드에 저장 →</span><span>← 봤어요</span></span>
      <div class="r-l"><span class="r-course">${c ? sw(c.swatch) : ""}${esc(c?.name ?? "")}</span>
        ${it.kind === "휴강" ? `<span class="tape" aria-label="휴강"><b>휴강</b><i class="mono">${esc(it.time)}</i></span>` : `<span class="kind ${kindCls}">${it.kind === "영상에서만" ? ICON("play") : ""}${esc(it.kind)}</span>`}
        ${it.dday ? `<span class="kind due">${esc(it.dday)}</span>` : ""}${it.fresh ? `<span class="kind video">방금 도착</span>` : ""}</div>
      <div class="r-m"><h3 class="r-t">${esc(it.title)}</h3><p class="r-s">${esc(it.summary)}</p>
        <div class="r-src"><button class="src" data-act="source" data-id="${it.id}"><span>원문 · ${esc(it.source.label)}</span></button>
        ${it.why ? `<span class="r-why">${esc(it.why)}</span>` : ""}</div></div>
      <div class="r-act">
        ${it.action ? targetButton(it.action.label, it.action.target, "btn quiet sm") : ""}
        <button data-act="row-board" data-id="${it.id}">${ICON("board")}보드 <kbd>B</kbd></button>
        <button data-act="row-note" data-id="${it.id}">${ICON("notes")}노트 <kbd>N</kbd></button>
        <button data-act="row-source" data-id="${it.id}">원문 <kbd>E</kbd></button>
        <button data-act="row-seen" data-id="${it.id}">봤어요 <kbd>⌫</kbd></button>
      </div>
    </article>`;
  }).join("");

  const unkRows = m.courses.map(c => {
    if (c.status === "collected") {
      return c.newCount === 0 ? `<div class="unk-row"><i class="sw" style="--c:var(--c-${c.swatch})"></i><b>${esc(c.name)}</b><span>본문까지 확인했고 바뀐 것 없음 — 0건</span></div>` : "";
    }
    const msg = c.status === "awaiting-auth" ? "인증 대기라 오늘 것은 아직 몰라요 — 0건이 아니라 <em>모름</em>"
      : c.status === "failed" ? "목록까지 읽고 본문에서 멈췄어요 — <em>모름</em>"
      : c.status === "collecting" ? "본문을 다시 읽고 있어요 — 결과는 아직 <em>모름</em>"
      : "아직 수집 전이에요 — <em>모름</em>";
    return `<div class="unk-row">${sw(c.swatch)}<b>${esc(c.name)}</b><span>${msg}</span>
      ${c.status === "failed" ? `<button class="btn quiet sm" data-act="retry" data-id="${c.id}">${ICON("retry")}이 과목만 다시</button>` : ""}</div>`;
  }).join("");

  const nextClass = m.classes.find(c => c.state === "normal");
  const dayline = m.classes.map(c => {
    const course = courseOf(c.courseId);
    const topPct = ((c.start - 9) / 9) * 100, hPct = ((c.end - c.start) / 9) * 100;
    const cls = c.state === "cancelled" ? " off" : course?.status === "awaiting-auth" ? " auth" : "";
    return `<div class="dl-ev${cls}" style="top:${topPct}%;height:${hPct}%;--ev-c:var(--c-${course?.swatch});--ev-bg:var(--card-2)">
      <span class="t">${esc(c.title)}</span><small>${esc(c.note)}</small>
      ${c.state === "cancelled" ? `<span class="kind off">휴강</span>` : ""}</div>`;
  }).join("");
  const ticks = [9, 12, 15, 18].map(h => `<span class="hr" style="top:${((h - 9) / 9) * 100}%">${h}</span><span class="tick" style="top:${((h - 9) / 9) * 100}%"></span>`).join("");
  const lit = m.deadlines.find(d => !d.far);
  const rest = m.deadlines.filter(d => d.far);

  host.innerHTML = `
  <div class="today-top">
    <div class="ident"><div class="ident-l">
      <p class="kicker"><span>오늘의 드롭</span><span class="mono">${esc(m.run.label)} · run <b class="runid">${esc(m.run.id)}</b></span><span class="mono dim">${esc(m.demoLabel)}</span></p>
      <h1 class="t-hero"><span class="hw">새로 온</span> <span class="big">${m.inbox.length}</span><span class="hw">건,</span> <span class="hw">휴강</span> <span class="big">${cancelled}</span></h1>
      <p class="ident-sub">에이전트가 본문을 읽고 판정했어요. <span class="miss">${unknownTxt}</span></p>
    </div>
    <div class="ident-r" aria-label="수집 결과">
      <div class="frac"><span class="xl">${m.run.collected}</span><span class="fr-sl">/</span><span class="xl-d">${m.run.total}</span></div>
      <div class="frac-cap"><b>${verdictWord}</b><span>${esc(m.run.label)} · ${esc(m.run.duration)} · ${esc(m.run.cost)}</span></div>
    </div></div>
    ${needsHTML}
    <div class="strip-wrap"><div class="strip-head">
      <span class="sec">과목별 수집</span><span class="mono dim">${m.courses.length}과목 · 필요해요 먼저</span><span class="grow"></span>
      <span class="mono dim">${esc(m.run.verdict)}</span>
      <button class="btn quiet sm" data-act="fleet" aria-expanded="${L.fleetOpen}">${ICON("expand")}${L.fleetOpen ? "접기" : "펼치기"} <kbd>F</kbd></button>
    </div><div class="strip" role="list">${strip}</div></div>
  </div>
  <div class="fleet-room" ${L.fleetOpen ? "" : "hidden"}>${L.fleetOpen ? fleetHTML() : ""}</div>
  <div class="today-body">
    <section class="inbox" aria-label="새로 온 것">
      <header class="sec-head"><h2 class="sec">새로 온 것</h2>
        <span class="mono dim">${m.inbox.length}건 · 전체 ${m.inboxTotal}건 중</span><span class="grow"></span>
        <span class="keys dim"><kbd>J</kbd><kbd>K</kbd> 이동 <kbd>X</kbd> 선택 <kbd>B</kbd> 보드 <kbd>N</kbd> 노트 <kbd>E</kbd> 원문 <kbd>⌫</kbd> 봤어요</span></header>
      <div class="rows" id="rowsB" role="listbox" aria-label="새로 온 것" tabindex="0">${rows}</div>
      <div class="unknown">${unkRows}</div>
      <div class="done-state" ${m.inbox.length ? "hidden" : ""}>
        <p class="done-k mono">${esc(m.clock.stamp)} · 오늘 분류 끝</p><h2 class="done-h">오늘 끝.</h2>
        <p class="done-p">새로 온 건 다 봤어요.${nextClass ? ` 다음은 <b>${esc(nextClass.title)}</b>예요.` : ""}</p>
        <div class="done-act"><a class="btn plate" href="#board">기말 지도 보드 이어서 ${ICON("arrow")}</a></div>
      </div>
    </section>
    <aside class="t-rail" aria-label="오늘 수업과 마감">
      <section class="card r-classes"><header class="card-h"><h3 class="sec">오늘 수업</h3><span class="mono dim">09–18</span></header>
        <div class="dayline">${ticks}${dayline}</div></section>
      <section class="card r-due"><header class="card-h"><h3 class="sec">마감</h3><span class="mono dim">${esc(m.clock.stamp)} 기준</span></header>
        ${lit ? `<div class="due-lit"><span class="lit-num">${esc(lit.dday)}</span><div class="due-lit-t"><b>${esc(lit.title)}</b><span>${esc(courseOf(lit.courseId)?.name ?? "")} · <span class="mono">${esc(lit.when)}</span></span><span class="sub">${esc(lit.note)} · 제출은 LMS에서 직접 해요</span></div></div>` : ""}
        <ul class="due-list">${rest.map(d => `<li><span class="d mono">${esc(d.dday)}</span><span class="t">${esc(d.title)} <small>${esc(courseOf(d.courseId)?.name ?? "")} · ${d.stale && d.staleNote ? esc(d.staleNote) : esc(d.when)}</small></span></li>`).join("")}</ul>
        <div class="mine"><div class="mine-h"><span class="sec-s">내가 정한 것</span><span class="mono dim">${m.todos.filter(t => t.done).length}/${m.todos.length}</span></div>
          ${m.todos.map(t => `<label class="todo"><input type="checkbox" data-todo="${t.id}" ${t.done ? "checked" : ""}><span class="box" aria-hidden="true">${ICON("check")}</span><span class="tt">${esc(t.text)}</span></label>`).join("")}
        </div></section>
      <a class="card r-cont" href="#board"><div class="mini-board" aria-hidden="true"><i></i><i></i><i></i><b></b><span></span></div>
        <div class="cont-t"><span class="sec-s">이어서 하기</span><b>${esc(m.board.title)}</b><small>보드 · 카드 ${m.board.items.length}</small></div>${ICON("arrow")}</a>
      <section class="card r-receipt"><header class="card-h"><h3 class="sec">수집 영수증</h3><span class="mono dim">run ${esc(m.run.id)}</span></header>
        <div class="ci-chip receipt-chip"><span class="plus">+${m.inboxTotal}</span><span class="minus">모름 ${m.run.unknown.length}</span><span class="mono">${esc(m.usage.spent)} / ${esc(m.usage.limit)}</span></div>
        <dl class="rc">${m.usage.parts.map(p => `<dt>${esc(p.label)}</dt><dd class="mono">US$${esc(p.amount)}</dd>`).join("")}<dt>다음 수집</dt><dd class="mono">내일 07:30</dd></dl>
      </section>
    </aside>
  </div>`;
}

function fleetHTML(): string {
  if (!M) return "";
  const m = M;
  const word = { wait: "필요해요", scheduled: "예약됨", done: "완료", review: "확인 필요" } as const;
  return `<div class="fleet-in">
    <div class="strip-head"><span class="sec">하위 작업</span><span class="mono dim">${esc(m.run.summary)}</span></div>
    <div class="fleet-list">${m.fleet.subWorkers.map(s => {
      const c = courseOf(s.parent);
      return `<div class="fleet-row">${c ? sw(c.swatch) : ""}<b>${esc(s.name)}</b><span class="dim">${esc(s.detail)}</span>
        <span class="status ${s.status === "done" ? "done" : s.status === "wait" ? "auth" : s.status === "review" ? "auth" : "wait"}">${word[s.status]}</span>
        <span class="mono dim">${esc(s.time)}</span>
        ${s.action ? `<button class="btn quiet sm" data-act="takeover">${esc(s.action)}</button>` : ""}</div>`;
    }).join("")}</div>
    <p class="dim">과목 칩을 누르면 해당 과목으로 이동해요. 실행 그래프 재생(스크럽)은 이 빌드에 넣지 않았어요.</p>
  </div>`;
}

// ---------- 이어받기 sheet ----------
function renderSheet(): void {
  const host = $("#sheetB"); if (!host || !M || !L) return;
  host.hidden = !L.sheetOpen;
  if (!L.sheetOpen) { host.innerHTML = ""; return; }
  const h = M.run.handoff;
  const names = h.courseIds.map(id => courseOf(id)?.name ?? id).join(", ");
  const state = h.phase === "verifying"
    ? `<div class="tb-state"><p><i class="spin"></i> 학교 페이지에서 세션을 확인하고 있어요…</p></div>`
    : h.phase === "resumed"
    ? `<div class="tb-state"><p>${ICON("check")} 확인됐어요. 멈춘 지점부터 수집을 이어가요.</p></div>`
    : "";
  host.innerHTML = `
  <div class="sheet-scrim" data-act="sheet-close"></div>
  <div class="sheet-box" role="dialog" aria-modal="true" aria-labelledby="toTitleB">
    <span class="sheet-handle" aria-hidden="true"></span>
    <header class="to-h"><div><p class="kicker"><span class="needs-chip">이어받기</span><span class="mono">${esc(names)} · run ${esc(M.run.id)}</span></p>
      <h2 id="toTitleB">학교 로그인을 직접 해 주세요</h2></div>
      <div class="to-exp"><span class="mono dim">남은 시간</span><span class="to-t">${esc(h.expires)}</span></div></header>
    <div class="to-browser">
      <div class="tb-chrome"><i></i><i></i><i></i><span class="mono">서버 브라우저 · 학교 통합 로그인</span>${ICON("lock")}</div>
      <div class="tb-page"><div class="tb-form" aria-label="학교 로그인 화면 (예시)">
        <span class="tb-logo" aria-hidden="true"></span>
        <span class="tb-field"><small>학번</small></span><span class="tb-field"><small>비밀번호</small></span>
        <span class="tb-go">로그인</span></div>${state}</div>
    </div>
    <ol class="to-steps">${h.steps.map(s => `<li class="step ${s.state}"><span>${s.state === "done" ? ICON("check") : s.state === "on" ? "●" : "○"}</span>${esc(s.label)}</li>`).join("")}</ol>
    <p class="to-note">${ICON("lock")}입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 기록하지 않아요 · ${esc(h.consequence)}</p>
    <footer class="to-f">
      <button class="btn quiet" data-act="sheet-close">나중에 (멈춘 채로 둬요)</button><span class="grow"></span>
      ${h.phase === "resumed" ? `<button class="btn plate" data-act="sheet-close">닫기</button>`
        : `<button class="btn plate" data-act="sheet-done" ${h.phase === "verifying" ? "disabled" : ""}>${h.phase === "verifying" ? "확인 중…" : "로그인 끝났어요"}</button>`}
    </footer>
  </div>`;
}

// ---------- 보드 ----------
function boardItemHTML(it: BoardItemView): string {
  if (!M) return "";
  const pend = it.pending ? " pending" : "";
  if (it.type === "sticky") {
    return `<div class="wb-item sticky${pend}" data-id="${it.id}" style="transform:translate(${it.x}px,${it.y}px) rotate(${it.rot}deg);--st:var(--st-${it.color})">
      <div class="st-text" data-edit="${it.id}" contenteditable="true" spellcheck="false">${esc(it.text)}</div>${it.by === "agent" ? `<span class="derived ghost st-chip">${ICON("agent")}파생</span>` : ""}</div>`;
  }
  if (it.type === "text") {
    return `<div class="wb-item text${pend}" data-id="${it.id}" style="transform:translate(${it.x}px,${it.y}px)"><div class="tx" data-edit="${it.id}" contenteditable="true" spellcheck="false">${esc(it.text)}</div></div>`;
  }
  const c = it.type === "card" ? courseOf(it.courseId) : M.notes.pages[it.noteId]?.course;
  if (it.type === "note") {
    return `<div class="wb-item card-item note-card${pend}" data-id="${it.id}" style="transform:translate(${it.x}px,${it.y}px)">
      <div class="ci-h"><span class="kind">${ICON("notes")}노트</span><span class="ci-course">${c ? sw(c.swatch) : ""}${esc(c?.name ?? "")}</span></div>
      <h4 class="ci-t">${esc(it.title)}</h4><p class="ci-b">${it.lines.map(esc).join("<br>")}</p>
      <a class="ci-open" href="#notes/${it.noteId}">페이지로 펼치기 ${ICON("arrow")}</a>
      ${it.by === "agent" ? `<span class="ai-tag">${ICON("agent")}AI가 배치함</span>` : ""}</div>`;
  }
  return `<div class="wb-item card-item${pend}" data-id="${it.id}" style="transform:translate(${it.x}px,${it.y}px)">
    <div class="ci-h"><span class="kind ${it.kind === "영상에서만" || it.timecode ? "video" : ""}">${it.timecode ? ICON("play") : ""}${esc(it.kind)}</span><span class="ci-course">${c ? sw(c.swatch) : ""}${esc(c?.name ?? "")}</span></div>
    <h4 class="ci-t">${it.timecode ? `<span class="tc mono">${ICON("play")}${esc(it.timecode)}</span>` : ""}${esc(it.title)}</h4>
    <p class="ci-b">${esc(it.body)}</p>
    ${it.sourceId ? `<div class="src"><button class="src" data-act="board-source" data-id="${it.sourceId}"><span>${esc(it.sourceLabel)}</span></button></div>` : ""}
    ${it.by === "agent" ? `<span class="ai-tag">${ICON("agent")}AI가 배치함</span>` : ""}</div>`;
}

function ghostHTML(p: ProposalView): string {
  if (!M || !L) return "";
  let out = "";
  for (const step of p.steps) {
    if (step.status !== "pending" || step.target !== "board") continue;
    const op = step.op as import("../../core/types.js").BoardOp;
    if (op.op === "add-item") out += boardItemHTML({ ...op.item, pending: { proposalId: p.id, stepId: step.id }, movedFrom: null } as BoardItemView).replace('class="wb-item', 'class="wb-item ghost');
    else if (op.op === "add-frame") {
      out += `<div class="wb-frame ghost" data-ghost="${op.frame.id}" style="transform:translate(${op.frame.x}px,${op.frame.y}px);width:${op.frame.w}px;height:${op.frame.h}px"><span class="fr-title">${esc(op.frame.title)}</span><span class="fr-n mono">제안</span></div>`;
    } else if (op.op === "move") {
      const it = M.board.items.find(x => x.id === op.id);
      if (it) out += `<div class="wb-frame ghost slot-ghost" data-ghost="${op.id}" style="transform:translate(${op.x}px,${op.y}px);width:240px;height:64px"><span class="fr-n mono">이동 제안</span></div>`;
    }
  }
  return out;
}

function renderBoard(): void {
  const host = $("#v-board"); if (!host || !M || !L) return;
  const m = M;
  const boardProposal = m.proposals.find(p => p.kind.startsWith("board") && p.pending > 0);
  const countIn = (f: { x: number; y: number; w: number; h: number }) =>
    m.board.items.filter(i => i.x >= f.x && i.x < f.x + f.w && i.y >= f.y && i.y < f.y + f.h).length;
  host.innerHTML = `
  <div class="wb" id="wbB">
    <div class="wb-tray" ${L.trayOpen ? "" : "hidden"} aria-label="수집함">
      <header><span class="sec">수집함</span><span class="mono dim">오늘 ${m.board.tray.length}</span><button class="icon-btn sm" data-act="tray" aria-label="수집함 접기">${ICON("chev")}</button></header>
      <p class="tray-hint">눌러서 보드에 놓으면 원문 줄이 따라와요</p>
      <div class="tray-list">${m.board.tray.map(t => `
        <div class="tray-item${t.placed ? " placed" : ""}" data-tray="${t.item.id}" role="button" tabindex="0" aria-disabled="${t.placed}">
          <span class="kind ${t.item.kind === "영상에서만" ? "video" : t.item.kind === "휴강" ? "off" : t.item.kind === "마감" ? "due" : ""}">${esc(t.item.kind)}</span>
          <b>${esc(t.item.title)}</b><span class="src">원문 · ${esc(t.item.source.label)}${t.placed ? " · 보드에 있음" : ""}</span>
        </div>`).join("")}</div>
    </div>
    <div class="wb-vp" id="wbVpB" tabindex="0" aria-label="보드 캔버스">
      <div class="wb-world" id="wbWorldB" style="transform:translate(${L.cam.x}px,${L.cam.y}px) scale(${L.cam.z})">
        <svg class="wb-wires" id="wbWiresB" width="2600" height="1600" aria-hidden="true"></svg>
        ${m.board.frames.map(f => `<div class="wb-frame${f.pending ? " pending" : ""}" data-frame="${f.id}" style="transform:translate(${f.x}px,${f.y}px);width:${f.w}px;height:${f.h}px"><span class="fr-title">${esc(f.title)}</span><span class="fr-n mono">${countIn(f)}</span></div>
          ${f.slots.map(([sx, sy]) => `<div class="slot" style="transform:translate(${f.x + sx}px,${f.y + sy}px)"></div>`).join("")}`).join("")}
        ${m.board.items.map(boardItemHTML).join("")}
        ${m.proposals.filter(p => p.kind.startsWith("board")).map(ghostHTML).join("")}
      </div>
    </div>
    <div class="wb-top-l"><span class="board-name">${esc(m.board.title)}</span><span class="mono dim">${esc(m.board.subtitle)} · 카드 <span>${m.board.items.length}</span></span><span class="save-ind mono">저장됨</span>
      ${L.boardSel.size ? `<button class="btn quiet sm" data-act="sel-quiz">선택 ${L.boardSel.size}개로 연습문제</button><button class="btn quiet sm" data-act="sel-clear">선택 해제</button>` : ""}
    </div>
    <div class="wb-top-r">
      <div class="zoom"><button class="icon-btn sm" data-z="-" aria-label="축소">${ICON("minus")}</button><button class="zoom-v mono" data-z="fit">${Math.round(L.cam.z * 100)}%</button><button class="icon-btn sm" data-z="+" aria-label="확대">${ICON("plus")}</button></div>
      <button class="btn quiet sm" data-act="board-undo" ${L.undoStack.length ? "" : "disabled"}>${ICON("undo")}되돌리기</button>
      <button class="btn quiet sm" data-act="board-reset">초기화</button>
    </div>
    ${boardProposal ? `<div class="review-bar">
      <span class="rv-orb">${ICON("agent")}</span>
      <span class="rv-t">${esc(boardProposal.title)} · ${esc(boardProposal.summary)}${L.reviewOne === boardProposal.id ? " · 하나씩 보는 중" : ""}</span>
      <button class="btn lime sm" data-rv="accept" data-id="${boardProposal.id}">모두 수락 <kbd>↵</kbd></button>
      <button class="btn quiet sm" data-rv="one" data-id="${boardProposal.id}">하나씩</button>
      <button class="btn quiet sm" data-rv="reject" data-id="${boardProposal.id}">거절 <kbd>Esc</kbd></button>
    </div>` : ""}
    <div class="toolbar" role="toolbar" aria-label="보드 도구">
      ${([["select", "cursor", "선택 V"], ["hand", "hand", "손 H"]] as [string, string, string][]).map(([t, ic, lb]) => `<button data-tool="${t}" class="${L!.tool === t ? "on" : ""}" aria-label="${lb}">${ICON(ic)}<kbd>${lb.slice(-1)}</kbd></button>`).join("")}
      <span class="tb-sep"></span>
      <button data-tool="sticky" aria-label="스티키 S">${ICON("sticky")}<kbd>S</kbd></button>
      <button data-tool="text" aria-label="텍스트 T">${ICON("text")}<kbd>T</kbd></button>
      <button data-tool="wire" class="${L.tool === "wire" ? "on" : ""}" aria-label="화살표 A">${ICON("wire")}<kbd>A</kbd></button>
      <button data-tool="frame" aria-label="프레임 F">${ICON("frame")}<kbd>F</kbd></button>
      <span class="tb-sep"></span>
      <button class="tb-agent" data-act="agent-tidy">${ICON("agent")}<span>정리 맡기기</span><kbd>⌘↵</kbd></button>
    </div>
    ${m.board.items.length === 0 ? `<div class="wb-empty"><p>오늘 모은 ${m.board.tray.length}건을 수집함에서 눌러 올려 보세요.</p>
      <button class="btn lime" data-act="agent-tidy">${ICON("agent")}에이전트가 배치해 보기</button></div>` : ""}
  </div>`;
  requestAnimationFrame(drawWires);
}

function drawWires(): void {
  const svg = $("#wbWiresB") as unknown as SVGSVGElement | null;
  const world = $("#wbWorldB"); if (!svg || !world || !M) return;
  const pos = (id: string) => {
    const n = world.querySelector<HTMLElement>(`.wb-item[data-id="${CSS.escape(id)}"]`);
    const it = M!.board.items.find(x => x.id === id);
    if (!it) return null;
    return { x: it.x, y: it.y, w: n?.offsetWidth ?? 240, h: n?.offsetHeight ?? 110 };
  };
  let paths = "";
  const wire = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, ghost: boolean, label: string) => {
    const p1: [number, number] = [a.x + a.w, a.y + a.h / 2], p2: [number, number] = [b.x, b.y + b.h / 2];
    const k = Math.max(40, Math.abs(p2[0] - p1[0]) * 0.45);
    const d = `M${p1[0]},${p1[1]} C${p1[0] + k},${p1[1]} ${p2[0] - k},${p2[1]} ${p2[0]},${p2[1]}`;
    const mid: [number, number] = [(p1[0] + 3 * (p1[0] + k) + 3 * (p2[0] - k) + p2[0]) / 8, (p1[1] + p2[1]) / 2];
    return `<path d="${d}" class="${ghost ? "ghost-wire" : ""}" fill="none" stroke="${ghost ? "var(--lime-line)" : "var(--line-strong)"}" stroke-width="1.5" ${ghost ? 'stroke-dasharray="5 5"' : ""}/>` +
      (label ? `<text x="${mid[0]}" y="${mid[1] - 6}" fill="var(--muted)" font-size="11" text-anchor="middle">${esc(label)}</text>` : "");
  };
  for (const a of M.board.arrows) {
    const A = pos(a.from), B = pos(a.to);
    if (A && B) paths += wire(A, B, !!a.pending, a.label);
  }
  for (const p of M.proposals) for (const step of p.steps) {
    if (step.status !== "pending" || step.target !== "board") continue;
    const op = step.op as import("../../core/types.js").BoardOp;
    if (op.op !== "connect") continue;
    const A = pos(op.arrow.from), B = pos(op.arrow.to);
    if (A && B) paths += wire(A, B, true, op.arrow.label);
  }
  svg.innerHTML = paths;
}

// ---------- 노트 ----------
function blockHTML(b: BlockView, noteId: string): string {
  if (!M) return "";
  const srcChips = (b.sourceIds ?? []).map(id => {
    const s = M!.sources[id];
    return s ? `<button class="srcchip" data-act="source-id" data-id="${id}">${s.timecode ? ICON("play") + esc(s.timecode) : esc(s.chip)}</button>` : "";
  }).join("");
  let inner = "";
  switch (b.type) {
    case "h1": inner = `<h1 class="b-h2">${esc(b.text)}</h1>`; break;
    case "h2": inner = `<h2 class="b-h2">${esc(b.text)}</h2>`; break;
    case "h3": inner = `<h3 class="b-h3">${esc(b.text)}</h3>`; break;
    case "quote": inner = `<blockquote class="b-q">${esc(b.text)}</blockquote>`; break;
    case "divider": inner = `<hr class="b-hr">`; break;
    case "math": inner = `<div class="b-math">${esc(b.text)}</div>`; break;
    case "todo": inner = `<label class="b-todo${b.checked ? " done" : ""}"><input type="checkbox" data-block-todo="${b.id}" data-note="${noteId}" ${b.checked ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt">${esc(b.text)}</span></label>`; break;
    case "callout": inner = `<div class="b-callout"><span class="co-ic">${ICON("flag")}</span><div>${b.emphasis ? `<span class="kind due">${esc(b.emphasis)}</span>` : ""}<p>${esc(b.text)}</p></div></div>`; break;
    case "clip": inner = `<div class="b-clip"><div class="clip-h"><span class="orig">원문</span><span class="dim mono">${esc(b.caption ?? "LMS")}</span></div><p>${esc(b.text)}</p><div class="src">${srcChips}<span class="ok">${ICON("check")}본문 확인</span></div></div>`; break;
    case "segment": inner = `<div class="b-seg"><div class="seg-m"><div class="seg-h"><span class="mono tc">▶ ${esc(b.caption ?? "")}</span></div><p>${esc(b.text)}</p><div class="src">${srcChips}</div></div></div>`; break;
    case "textbook": inner = `<div class="b-clip"><div class="clip-h"><span class="orig">교재</span><span class="dim mono">${esc(b.caption ?? "")}</span></div><p>${esc(b.text)}</p><div class="src">${srcChips}</div></div>`; break;
    case "toggle": inner = `<div class="b-callout"><span class="co-ic">${ICON(b.open ? "chevd" : "chev")}</span><div><p><button class="btn quiet sm" data-act="block-toggle" data-note="${noteId}" data-id="${b.id}">${esc(b.text)} ${b.open ? "접기" : "펼치기"}</button></p></div></div>`; break;
    case "embed": inner = `<a class="b-board" href="#board"><div class="mini-board big" aria-hidden="true"><i></i><i></i><i></i><b></b><span></span></div><div><span class="sec-s">보드 임베드</span><b>${esc(b.text)}</b><small>열기 ↗</small></div></a>`; break;
    case "ai": inner = `<div class="b-ai"><div class="ai-h"><span class="ai-orb">${ICON("agent")}</span><span class="derived">${ICON("agent")}파생 · 근거 ${(b.sourceIds ?? []).length}</span><span class="okc">${ICON("check")}확정</span></div><div class="ai-out"><p>${esc(b.text)}</p></div><div class="ai-src">${srcChips}</div></div>`; break;
    default: inner = `<p class="b-p">${esc(b.text)}</p>`;
  }
  return `<div class="blk" data-id="${b.id}"><span class="blk-g"><span class="b-grip">${ICON("grip")}</span></span><div class="bc">${inner}</div></div>`;
}

function proposedBlockHTML(p: ProposalView, noteId: string): string {
  let out = "";
  for (const step of p.steps) {
    if (step.status !== "pending" || step.target !== "notes") continue;
    const op = step.op as import("../../core/types.js").NoteOp;
    if (op.op !== "insert" || op.noteId !== noteId) continue;
    const b = op.block;
    out += `<div class="blk" data-id="${b.id}"><span class="blk-g"></span><div class="bc">
      <div class="b-ai proposed"><div class="ai-h"><span class="ai-orb">${ICON("agent")}</span><span class="derived ghost">${ICON("agent")}파생 · 근거 ${(b.sourceIds ?? []).length}</span><span class="grow"></span></div>
      <div class="ai-out"><p>${esc(b.text)}</p></div>
      <div class="ai-src">${(b.sourceIds ?? []).map(id => { const s = M!.sources[id]; return s ? `<button class="srcchip" data-act="source-id" data-id="${id}">${s.timecode ? ICON("play") + esc(s.timecode) : esc(s.chip)}</button>` : ""; }).join("")}</div>
      <div class="ai-f"><span class="dim">에이전트 제안 · 내 블록은 바꾸지 않았어요</span><span class="grow"></span>
        <button class="btn quiet sm" data-prop="reject" data-id="${p.id}" data-step="${step.id}">거절 <kbd>Esc</kbd></button>
        <button class="btn lime sm" data-prop="accept" data-id="${p.id}" data-step="${step.id}">수락 <kbd>↵</kbd></button></div></div>
    </div></div>`;
  }
  return out;
}

function renderNotes(): void {
  const host = $("#v-notes"); if (!host || !M || !L || !ctx) return;
  const m = M;
  const sub = L.route.sub ?? m.notes.defaultId;
  const tree = m.notes.tree.map(t => `
    <button class="fold"><span>${ICON("chevd")}${esc(t.course.name)}</span><small>${t.notes.length}</small></button>
    <div class="sub">${t.notes.map(n => `<button data-note="${n.id}" class="${sub === n.id ? "active" : ""}"><span>${esc(n.title)}</span><small>${n.id === m.study.noteId && !m.study.confirmed ? `<span class="need-s">확인</span>` : esc(n.progress ?? "")}</small></button>`).join("")}</div>`).join("");
  const matTree = m.materials.length ? `<div class="tree-h">내 자료</div>` + m.materials.map(mt => `
    <button data-note="mat-${mt.id}" class="${sub === "mat-" + mt.id ? "active" : ""}"><span>${esc(mt.material.title)}</span><small>${mt.read.length}/${mt.analysis.units.length}</small></button>`).join("") : "";

  let page = "";
  if (sub === "study") page = studyHTML();
  else if (sub.startsWith("mat-")) page = materialHTML(sub.slice(4));
  else {
    const note = m.notes.pages[sub] ?? m.notes.pages[m.notes.defaultId]!;
    const insertAfter = new Map<string, string>();
    for (const p of m.proposals) for (const step of p.steps) {
      if (step.status === "pending" && step.target === "notes") {
        const op = step.op as import("../../core/types.js").NoteOp;
        if (op.op === "insert" && op.noteId === note.id) insertAfter.set(op.afterId ?? "", (insertAfter.get(op.afterId ?? "") ?? "") + proposedBlockHTML(p, note.id));
      }
    }
    const blocks = note.blocks.map(b => blockHTML(b, note.id) + (insertAfter.get(b.id) ?? "")).join("");
    page = `<article class="page">
      <div class="page-in">
        <div class="pg-ico" aria-hidden="true">${ICON("notes")}</div>
        <h1 class="pg-title">${esc(note.title)}</h1>
        <div class="props">
          <span class="prop"><span class="pk">과목</span><span class="pv">${sw(note.course.swatch)}${esc(note.course.name)}</span></span>
          <span class="prop"><span class="pk">주차</span><span class="pv mono">${note.week}</span></span>
          <span class="prop"><span class="pk">유형</span><span class="pv">${esc(note.kind)}</span></span>
          <span class="prop"><span class="pk">근거</span><span class="pv">${note.sourceCount}</span></span>
          <span class="grow"></span><span class="mono dim">저장됨 · ${esc(note.savedAt)} · 버전 ${note.version}</span>
        </div>
        <div class="note-tools">
          <button class="btn quiet sm" data-act="note-summary" data-id="${note.id}">${ICON("agent")}요약 블록</button>
          <button class="btn quiet sm" data-act="note-quiz" data-id="${note.id}">${ICON("agent")}퀴즈로</button>
          <button class="btn quiet sm" data-act="note-continue" data-id="${note.id}">${ICON("agent")}이어 쓰기</button>
          <button class="btn quiet sm" data-act="note-reset" data-id="${note.id}">초기화</button>
        </div>
        <div class="blocks">${blocks}</div>
      </div></article>`;
  }
  host.innerHTML = `<div class="notes">
    <aside class="tree notes-tree" aria-label="노트 목록">
      <div class="tree-h">과목</div>${tree}${matTree}
      <div class="tree-h">자료</div>
      <button data-act="add-material"><span>${ICON("plus")}자료 추가</span><small>${m.materials.length}</small></button>
    </aside>
    <div class="note-scroll">${page}</div>
  </div>`;
}

function studyHTML(): string {
  if (!M || !ctx) return "";
  const s = M.study;
  return `<article class="page">
    <div class="page-in">
      <div class="pg-ico" aria-hidden="true">${ICON("notes")}</div>
      <h1 class="pg-title">13주차 복습 노트</h1>
      <div class="props">
        <span class="prop"><span class="pk">상태</span><span class="pv">${s.confirmed ? "확정" : "초안"}</span></span>
        <span class="prop"><span class="pk">읽음</span><span class="pv mono">${s.read.length}/${s.units.length} · ${s.percent}%</span></span>
        <span class="prop"><span class="pk">초안</span><span class="pv mono">${esc(s.drafted)} · ${esc(s.draftHash)}</span></span>
        <span class="prop"><span class="pk">무결성</span><span class="pv">${esc(s.integrity)}</span></span>
      </div>
      <div class="study-grid">${s.units.map((u, i) => `
        <section class="card study-u">
          <header class="card-h"><h3 class="sec">${esc(u.title)}</h3><span class="mono dim">${esc(u.locator)}</span></header>
          <p class="q">${esc(u.question)}</p><p>${esc(u.body)}</p>
          ${u.quote ? `<blockquote class="b-q"><span class="mono">▶ ${esc(u.quote.timecode)}</span> ${esc(u.quote.text)} <button class="srcchip" data-act="source-id" data-id="${u.quote.sourceId}">원문</button></blockquote>` : ""}
          <div class="study-acts">
            <label class="todo"><input type="checkbox" data-study-read="${i}" ${s.read.includes(i) ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt">읽었어요</span></label>
            <label class="todo"><input type="checkbox" data-study-check="${i}" ${s.checked.includes(i) ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt">스스로 설명할 수 있어요</span></label>
          </div>
        </section>`).join("")}</div>
      <section class="card"><header class="card-h"><h3 class="sec">확인 문제</h3></header>
        ${s.questions.map(q => `<div class="qa"><p><b>Q.</b> ${esc(q.q)}</p><p class="dim">A. ${esc(q.a)}</p></div>`).join("")}
      </section>
      <div class="confirm-bar">
        <span>${s.confirmed ? "확인하고 저장된 복습 노트예요." : "초안 해시 " + esc(s.draftHash) + " 에 묶어 확인해요. 확인 전에는 초안으로만 보여요."}</span><span class="grow"></span>
        ${s.confirmed ? `<span class="okc">${ICON("check")}확정됨</span>` : `<button class="btn plate hold-btn" data-act="study-confirm" data-hash="${esc(s.draftHash)}">꾹 눌러 확인하고 저장</button>`}
      </div>
    </div></article>`;
}

function materialHTML(id: string): string {
  if (!M || !L) return `<p class="empty">자료를 찾을 수 없어요.</p>`;
  const mt = M.materials.find(x => x.id === id);
  if (!mt) return `<p class="empty">자료를 찾을 수 없어요.</p>`;
  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(mt.analysis.units.length / pageSize));
  const page = Math.min(L.matPage, pages);
  const units = mt.analysis.units.slice((page - 1) * pageSize, page * pageSize);
  return `<article class="page"><div class="page-in">
    <h1 class="pg-title">${esc(mt.material.title)}</h1>
    <div class="props">
      <span class="prop"><span class="pk">과목</span><span class="pv">${esc(mt.material.course)}</span></span>
      <span class="prop"><span class="pk">종류</span><span class="pv">${mt.material.kind === "notice" ? "공지" : "강의노트·전사"}</span></span>
      <span class="prop"><span class="pk">읽음</span><span class="pv mono">${mt.read.length}/${mt.analysis.units.length}</span></span>
      <span class="prop"><span class="pk">게시</span><span class="pv">${mt.published ? "게시됨" : "미게시"}</span></span>
      ${mt.unsaved ? `<span class="prop"><span class="pk">저장</span><span class="pv">현재 탭만</span></span>` : ""}
      <span class="grow"></span>
      <button class="btn quiet sm" data-act="mat-publish" data-id="${mt.id}" ${mt.published ? "disabled" : ""}>자료함에 게시</button>
      <button class="btn quiet sm" data-act="mat-remove" data-id="${mt.id}">삭제</button>
    </div>
    ${mt.analysis.dates.length ? `<section class="card"><header class="card-h"><h3 class="sec">날짜 후보</h3></header>
      ${mt.analysis.dates.map(d => `<div class="qa"><p><b>${esc(d.date ?? "날짜 미정")}</b> ${d.time ? esc(d.time) : ""} <span class="dim">“${esc(d.text)}”</span>
        ${d.needsReview ? `<span class="needs-review">확인 필요 · ${esc(d.reason ?? "")}</span>` : ""}</p>
        <button class="btn quiet sm" data-act="mat-source" data-id="${mt.id}" data-start="${d.start}" data-end="${d.end}">근거 보기</button></div>`).join("")}
    </section>` : ""}
    <div class="blocks">${units.map(u => `
      <div class="blk"><div class="bc"><p class="b-p">${esc(u.text)}</p>
      <label class="todo"><input type="checkbox" data-mat-read="${mt.id}" data-unit="${u.id}" ${mt.read.includes(u.id) ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt">읽었어요</span></label></div></div>`).join("")}
    </div>
    ${pages > 1 ? `<div class="confirm-bar"><button class="btn quiet sm" data-act="mat-page" data-d="-1" ${page <= 1 ? "disabled" : ""}>이전</button><span class="mono dim">${page} / ${pages}</span><button class="btn quiet sm" data-act="mat-page" data-d="1" ${page >= pages ? "disabled" : ""}>다음</button></div>` : ""}
  </div></article>`;
}

// ---------- 캘린더 ----------
function renderCalendar(): void {
  const host = $("#v-calendar"); if (!host || !M || !L) return;
  const m = M;
  if (L.route.sub === "plan") { host.innerHTML = planHTML(); return; }
  const hours = [9, 11, 13, 15, 17];
  const cols = m.week.days.map((d, di) => {
    const evs = m.week.events.filter(e => e.day === di).map(e => {
      const c = courseOf(e.courseId);
      const top = ((e.start - 9) / 9) * 100, h = ((e.end - e.start) / 9) * 100;
      return `<div class="event ev-c ${e.state === "cancelled" ? "off-ev" : ""} ${e.state === "study" ? "mine" : ""}" style="top:${top}%;height:${h}%;--ev-c:var(--c-${c?.swatch});--ev-bg:var(--card-2)" ${e.sourceId ? `data-act="source-id" data-id="${e.sourceId}" role="button" tabindex="0"` : ""}>
        <b>${esc(e.title)}</b><span class="mono">${fmtT(e.start * 60)}–${fmtT(e.end * 60)}</span>${e.state === "cancelled" ? `<span class="kind off">휴강</span>` : ""}${e.state === "unknown" ? `<span class="kind">모름</span>` : ""}</div>`;
    }).join("");
    const ads = m.week.allDay.filter(a => a.day === di).map(a =>
      `<div class="ad ${a.kind === "superseded" ? "off-ad" : ""}" ${a.sourceId ? `data-act="source-id" data-id="${a.sourceId}" role="button" tabindex="0"` : ""}>${esc(a.text)}${a.note ? ` <span class="dim">${esc(a.note)}</span>` : ""}</div>`).join("");
    return `<div class="col day${d.today ? " today" : ""}"><div class="dow"><span>${esc(d.dow)}</span><b class="md">${d.date}</b></div><div class="ad-cell">${ads}</div><div class="col-body">${evs}</div></div>`;
  }).join("");
  host.innerHTML = `<div class="cal">
    <div class="cal-h"><h2 class="cal-title">${esc(m.week.label)}</h2><span class="mono dim">주 · ${esc(m.clock.weekLabel)}</span><span class="grow"></span>
      <a class="btn quiet sm" href="#calendar/plan">계획(간트) 보기</a></div>
    <div class="cal-body">
      <div class="cal-main">
        <div class="cal-legend"><span class="lg vid">수업</span><span class="lg off">휴강</span><span class="lg dl">마감</span><span class="lg ghost">후보</span><span class="lg mine">내 일정</span></div>
        <div class="week-grid" style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px">${cols}</div>
        <p class="dim mono">시간 눈금 ${hours.join(" · ")}</p>
      </div>
      <aside class="cal-side">
        <section class="cal-sec"><h3 class="sec">날짜 후보</h3>
          ${m.candidates.map(c => {
            const course = courseOf(c.courseId);
            return `<article class="cand">
              <div class="cand-h">${course ? sw(course.swatch) : ""}<b>${esc(c.title)}</b><span class="kind ${c.kind === "영상에서만" ? "video" : ""}">${esc(c.kind)}</span></div>
              <p class="cand-f">${esc(c.why)}</p>
              ${c.confirmed ? `<p class="ok">${ICON("check")} ${esc(c.confirmed.label)}로 확정했어요 <button class="btn quiet sm" data-act="cand-unconfirm" data-id="${c.id}">취소</button></p>`
                : c.nodate ? `<p class="dim">날짜가 본문에 없어요. 확정 공지가 오면 자동으로 바뀌어요. <button class="btn quiet sm" data-act="source-id" data-id="${c.sourceId}">원문</button></p>`
                : `<div class="chips">${c.options.map(o => `<button class="chip" data-act="cand-confirm" data-id="${c.id}" data-day="${o.day ?? ""}" data-label="${esc(o.label)}">${esc(o.label)}</button>`).join("")}<button class="chip" data-act="source-id" data-id="${c.sourceId}">원문</button></div>`}
            </article>`;
          }).join("")}
        </section>
        <section class="cal-sec"><h3 class="sec">마감</h3>
          ${m.deadlines.map(d => `<div class="dl-pin"><span class="d mono">${esc(d.dday)}</span><span><b>${esc(d.title)}</b> <span class="dim">${esc(courseOf(d.courseId)?.name ?? "")} · ${esc(d.when)}</span>${d.stale && d.staleNote ? `<br><span class="needs-review">${esc(d.staleNote)}</span>` : ""}</span></div>`).join("")}
        </section>
      </aside>
    </div></div>`;
}

function planHTML(): string {
  if (!M || !L) return "";
  const m = M;
  const rows = m.plan.rows.map(r => {
    if (r.kind === "group") return `<div class="pg-row group"><span class="pg-name">${esc(r.label)}</span></div>`;
    if (r.kind === "milestone") {
      const left = (r.at / m.plan.days.length) * 100;
      return `<div class="pg-row"><span class="pg-name">${esc(r.name)}</span><div class="pg-track"><span class="ms" style="left:${left}%" title="${esc(r.lock)}">◆</span></div></div>`;
    }
    const left = (r.start / m.plan.days.length) * 100, width = (r.span / m.plan.days.length) * 100;
    return `<div class="pg-row"><span class="pg-name">${esc(r.name)} ${r.who === "agent" ? `<span class="derived">${ICON("agent")}에이전트</span>` : ""}</span>
      <div class="pg-track"><div class="bar ${r.who === "agent" ? "agent-bar" : ""}" data-plan="${r.id}" style="left:${left}%;width:${width}%" role="slider" aria-label="${esc(r.name)} 시작일" tabindex="0"><span class="pfill" style="width:${Math.round(r.progress * 100)}%"></span><span class="pct mono">${Math.round(r.progress * 100)}%</span></div></div></div>`;
  }).join("");
  return `<div class="cal"><div class="cal-h"><h2 class="cal-title">계획 · ${esc(m.plan.range)}</h2><span class="mono dim">막대를 끌면 시작일이 바뀌어요</span><span class="grow"></span>
    <a class="btn quiet sm" href="#calendar">주 보기</a>
    ${m.plan.agentCount ? `<button class="btn lime sm" data-act="plan-accept">에이전트 일정 ${m.plan.agentCount}개 받아들이기</button>` : L.planUndo ? `<button class="btn quiet sm" data-act="plan-restore">되돌리기</button>` : ""}
    <button class="btn quiet sm" data-act="plan-reset">초기화</button></div>
    <div class="gantt plan-g"><div class="gantt-head pg-head">${m.plan.days.map((d, i) => `<span class="${i === m.plan.todayIndex ? "today" : ""}">${esc(m.plan.dows[i] ?? "")} ${esc(d)}</span>`).join("")}</div>
    <div class="pg-body">${rows}</div></div></div>`;
}

// ---------- 과목 ----------
function renderCourses(): void {
  const host = $("#v-courses"); if (!host || !M || !L) return;
  const m = M;
  const sel = L.route.sub && courseOf(L.route.sub) ? L.route.sub : "ec";
  const c = courseOf(sel)!;
  const cards = m.courses.map(k => `
    <button class="crs-card${k.id === sel ? " on" : ""}${k.tone === "need" ? " need" : ""}" data-crs="${k.id}">
      <span class="cc-name">${sw(k.swatch)}<span>${esc(k.name)}</span></span>
      <span class="status ${statusCls(k)}">${k.status === "collecting" || k.status === "verifying" ? `<i class="spin"></i>` : ""}${esc(k.statusWord)}</span>
      <span class="crs-meta"><span>새 <b class="num">${k.newCount === null ? "모름" : k.newCount}</b></span><span>다음 수업 <b>${esc(k.next)}</b></span><span>${esc(k.due)}</span></span>
      <span class="cc-pipe">${k.stages.map(s => `<i class="${stageCls(s)}"></i>`).join("")}</span>
    </button>`).join("");
  const isEc = c.id === "ec";
  const src = m.sources["v-ec-13"];
  const lines = isEc && src ? src.body.split("\n").map(line => {
    const mm = line.match(/^\[(\d+):(\d+)\]\s*(.*)$/);
    return mm ? { sec: Number(mm[1]) * 60 + Number(mm[2]), label: `${mm[1]}:${mm[2]}`, text: mm[3]! } : { sec: 0, label: "", text: line };
  }) : [];
  const total = 3130;
  const hub = `<section class="hub">
    <header class="hub-h"><div><p class="kicker">${sw(c.swatch)}<span>${esc(c.name)}</span><span class="mono">${esc(c.schedule)} · ${esc(c.room)}</span></p>
      <h2 class="hub-t">${isEc ? "13주차 · 탄력성" : esc(c.next)}</h2></div><span class="grow"></span>
      <span class="status ${statusCls(c)}">${esc(c.statusWord)} · ${esc(c.caption)}</span>
      ${c.status === "failed" ? `<button class="btn quiet sm" data-act="retry" data-id="${c.id}">${ICON("retry")}이 과목만 다시</button>` : ""}
      ${c.status === "awaiting-auth" ? `<button class="btn plate sm" data-act="takeover">로그인 이어받기</button>` : ""}</header>
    ${isEc ? `
    <div class="pipeline belt-row">${["영상 확보", "음성", "전사 6/6", "핵심 구간 3", "공지 대조"].map((p, i, a) => `<div class="pipe-card"><span class="status done">${ICON("check")}</span><b>${p}</b></div>${i < a.length - 1 ? `<span class="belt" aria-hidden="true"></span>` : ""}`).join("")}</div>
    <div class="lec">
      <div class="player">
        <div class="slide" aria-hidden="true"><span class="sl-k mono">ECON · W13</span><span class="sl-t">가격탄력성과 중점 공식</span><span class="sl-f">ε = (ΔQ / Q̄) ÷ (ΔP / P̄)</span></div>
        <div class="pl-ctrl">
          <button class="pl-play" data-act="play" aria-label="재생/일시정지">${L.playing ? ICON("pause-f") : ICON("play")}</button>
          <span class="mono pl-t">${fmtT(L.playerSec)} / ${fmtT(total)}</span>
          <div class="scrub" data-act="scrub"><span class="sc-fill" style="width:${(L.playerSec / total) * 100}%"></span>
            ${m.segments.map(s => { const [mm2, ss2] = s.timecode.split(":"); const sec = Number(mm2) * 60 + Number(ss2); return `<button class="mk" style="left:${(sec / total) * 100}%" data-seek="${sec}" title="★ ${esc(s.timecode)} ${esc(s.title)}">★</button>`; }).join("")}</div>
          <span class="mono pl-sp">1.25×</span>
        </div>
      </div>
      <div class="transcript"><div class="tr-h"><span class="sec-s">전사 · 동기화</span><span class="mono dim">원문 그대로</span></div>
        ${lines.map(l => `<button class="tr-l${Math.abs(l.sec - L!.playerSec) < 30 ? " key" : ""}" data-seek="${l.sec}"><span class="mono">${esc(l.label)}</span><span>${esc(l.text)}</span></button>`).join("")}
      </div>
    </div>
    <div class="segs">${m.segments.map(s => `<article class="seg-card">
      <button class="seg-tc mono" data-seek="${s.timecode.split(":").reduce((a, b) => a * 60 + Number(b), 0)}">${ICON("play")}${esc(s.timecode)}</button>
      <b>${esc(s.title)}</b><p><span class="derived">${ICON("agent")}파생</span> 고른 이유: ${esc(s.why)}</p>
      <div class="seg-act"><button class="btn quiet sm" data-act="seg-board" data-id="${s.sourceId}">${ICON("board")}보드에</button>
      <button class="btn quiet sm" data-act="seg-note" data-id="${s.sourceId}">${ICON("notes")}노트에</button>
      <button class="btn quiet sm" data-act="source-id" data-id="${s.sourceId}">원문</button></div></article>`).join("")}</div>`
    : `<p class="empty">${c.status === "collected" ? "이 과목은 이번 수집에서 영상이 없어요." : "이 과목은 아직 본문을 못 읽어서 영상을 확인하지 못했어요 — 모름으로 남겨요."}</p>`}
  </section>`;
  host.innerHTML = `<div class="courses">
    <header class="crs-top"><div><p class="kicker"><span>과목 ${m.courses.length}</span><span class="mono">2026-2학기 · ${esc(m.run.label)}</span></p><h1 class="pg-title">과목</h1></div></header>
    <div class="crs-grid">${cards}</div>${hub}</div>`;
}

// ---------- 에이전트 패널 ----------
function renderPanel(): void {
  const host = $("#apBodyB"); if (!host || !M || !L) return;
  const m = M;
  const word = { wait: "필요해요", scheduled: "예약됨", done: "완료", review: "확인 필요" } as const;
  host.innerHTML = `
  <section class="ap-sec"><h3 class="sec-s">필요해요 ${m.needs.length}</h3>
    ${m.needs.length ? m.needs.map(n => `<div class="ap-need"><b>${esc(n.title)}</b><p class="dim">${esc(n.consequence)}</p>${targetButton(n.primary, n.target, "btn quiet sm")}</div>`).join("") : `<p class="dim">기다리는 확인이 없어요.</p>`}
  </section>
  <section class="ap-sec"><h3 class="sec-s">제안 ${m.proposals.length}</h3>
    ${m.proposals.length ? m.proposals.map(p => `<div class="ap-need"><b>${esc(p.title)}</b><p class="dim">${esc(p.summary)} · 대기 ${p.pending} · 수락 ${p.accepted}</p>
      <span><button class="btn lime sm" data-prop="accept" data-id="${p.id}">모두 수락</button>
      <button class="btn quiet sm" data-prop="reject" data-id="${p.id}">거절</button></span></div>`).join("") : `<p class="dim">열린 제안이 없어요. 보드에서 ‘정리 맡기기’를 눌러 보세요.</p>`}
    ${m.undo ? `<p><button class="btn quiet sm" data-act="agent-undo" data-turn="${m.undo.turn}">${ICON("undo")}‘${esc(m.undo.label)}’ 되돌리기</button></p>` : ""}
  </section>
  <section class="ap-sec"><h3 class="sec-s">수집 · ${esc(m.run.verdict)}</h3>
    ${m.fleet.subWorkers.map(s => { const c = courseOf(s.parent); return `<div class="ap-row">${c ? sw(c.swatch) : ""}<span><b>${esc(s.name)}</b> <span class="dim">${esc(s.detail)}</span></span><span class="grow"></span><span class="status ${s.status === "done" ? "done" : "auth"}">${word[s.status]}</span></div>`; }).join("")}
  </section>
  <section class="ap-sec"><h3 class="sec-s">도구</h3>
    ${m.tools.map(t => `<div class="ap-row"><span>${esc(t.name)}</span><span class="grow"></span><span class="dim">${t.allowed ? "허용" : "잠김"} · ${esc(t.detail)}</span></div>`).join("")}
  </section>
  <section class="ap-sec"><h3 class="sec-s">오늘 사용량</h3>
    <div class="use-bar"><span style="width:${Math.round(m.usage.fraction * 100)}%"></span></div>
    <p class="dim mono">${esc(m.usage.spent)} / ${esc(m.usage.limit)} · ${m.usage.parts.map(p => `${esc(p.label)} ${esc(p.amount)}`).join(" · ")}</p>
  </section>
  <section class="ap-sec"><h3 class="sec-s">활동</h3>
    ${m.activity.map(a => `<div class="ap-row"><span class="mono dim">${esc(a.time)}</span><span class="${a.undone ? "dim" : ""}">${esc(a.text)}${a.undone ? " · 되돌림" : ""}</span></div>`).join("")}
  </section>
  <section class="ap-sec"><h3 class="sec-s">수집 시연 (U61 판독)</h3><div id="readbackB"></div></section>`;
  const slot = $("#readbackB");
  if (slot && ctx && !L.readbackDone) { ctx.ui.renderReadback(slot); L.readbackDone = true; }
  else if (slot && ctx && L.readbackDone) { ctx.ui.renderReadback(slot); }
}

// ---------- ⌘K ----------
interface Cmd { label: string; hint: string; run: () => void }
function commands(): Cmd[] {
  if (!ctx || !M) return [];
  const a = ctx.actions;
  return [
    ...VIEWS.map(v => ({ label: `${v.label}로 이동`, hint: "이동", run: () => ctx!.go(v.id) })),
    { label: "보드 정리 맡기기", hint: "에이전트", run: () => { a.agent.propose({ kind: "board-arrange" }); ctx!.go("board"); } },
    { label: "연습문제 카드 만들기", hint: "에이전트", run: () => { a.agent.propose({ kind: "board-quiz" }); ctx!.go("board"); } },
    { label: "복습 노트 요약 블록", hint: "에이전트", run: () => { a.agent.propose({ kind: "note-summary", noteId: "lec13", afterBlockId: "h-ai" }); ctx!.go("notes", "lec13"); } },
    { label: "쪽지시험 날짜 후보 고르기", hint: "캘린더", run: () => ctx!.go("calendar") },
    { label: "자료 추가", hint: "자료함", run: () => a.materials.openAdd() },
    { label: "테마 전환", hint: "보기", run: () => a.prefs.setTheme(ctx!.ui.theme() === "dark" ? "light" : "dark") },
    { label: "로그인 이어받기", hint: "필요해요", run: () => { if (L) L.sheetOpen = true; renderSheet(); } },
  ];
}
function renderCmdk(filter = ""): void {
  const list = $("#cmdkListB"); if (!list) return;
  const items = commands().filter(c => !filter || c.label.includes(filter));
  list.innerHTML = items.map((c, i) => `<button class="cmdk-item" role="option" data-cmd="${i}"><span>${esc(c.label)}</span><span class="dim">${esc(c.hint)}</span></button>`).join("")
    || `<p class="dim" style="padding:12px">맞는 명령이 없어요.</p>`;
  list.querySelectorAll<HTMLElement>("[data-cmd]").forEach((el, i) => el.addEventListener("click", () => { closeCmdk(); items[i]?.run(); }));
}
function openCmdk(): void { if (!L) return; L.cmdkOpen = true; const n = $("#cmdkB"); if (n) n.hidden = false; renderCmdk(); $("#cmdkInputB")?.focus(); }
function closeCmdk(): void { if (!L) return; L.cmdkOpen = false; const n = $("#cmdkB"); if (n) n.hidden = true; }

// ---------- render dispatch ----------
function render(): void {
  if (!M || !L || !root || !ctx) return;
  const m = M;
  const view = L.route.view;
  for (const v of VIEWS) {
    const sec = $(`#v-${v.id}`); if (sec) sec.hidden = v.id !== view;
  }
  $$("[data-nav]").forEach(a => a.classList.toggle("active", a.getAttribute("data-nav") === view));
  const crumb = $("[data-bind=crumb]"); if (crumb) crumb.textContent = VIEWS.find(v => v.id === view)?.label ?? "오늘";
  const wk = $("[data-bind=week]"); if (wk) wk.textContent = `${m.clock.weekLabel} · ${m.clock.dateLabel}`;
  const ck = $("[data-bind=clock]"); if (ck) ck.textContent = m.clock.time;
  const nc = $("[data-bind=needs-count]"); if (nc) nc.textContent = String(m.needs.length);
  const nt = $("[data-bind=needs-top]"); if (nt) nt.textContent = m.needs[0]?.title ?? "없음";
  const tc = $("[data-count=today]"); if (tc) tc.textContent = m.inbox.length ? String(m.inbox.length) : "";
  const bc = $("[data-count=board]"); if (bc) bc.textContent = m.board.items.length ? String(m.board.items.length) : "";
  const cc = $("[data-count=calendar]"); if (cc) cc.textContent = m.candidates.filter(c => !c.confirmed).length ? String(m.candidates.filter(c => !c.confirmed).length) : "";
  const next = m.classes.find(c => c.state === "normal");
  const nchip = $("[data-bind=next-chip]");
  if (nchip) nchip.innerHTML = next ? `<button class="next-chip" data-go="calendar"><span class="lbl">다음 수업</span><b class="mono">${fmtT(next.start * 60)}</b><span>${esc(next.title)}</span></button>` : "";
  const aps = $("[data-bind=ap-state]"); if (aps) aps.textContent = m.needs.length ? "필요해요" : m.proposals.length ? "제안 있음" : "대기";
  const app = $("#appB"); if (app) app.classList.toggle("panel-open", L.panelOpen);
  const panel = $("#agentPanelB"); if (panel) panel.hidden = !L.panelOpen;
  if (view === "today") renderToday();
  else if (view === "board") renderBoard();
  else if (view === "notes") renderNotes();
  else if (view === "calendar") renderCalendar();
  else if (view === "courses") renderCourses();
  if (L.panelOpen) renderPanel();
  renderSheet();
}

// ---------- events ----------
function updatePlayer(): void {
  if (!L) return;
  const t = $(".pl-t"); if (t) t.textContent = `${fmtT(L.playerSec)} / ${fmtT(3130)}`;
  const fill = $(".sc-fill") as HTMLElement | null; if (fill) fill.style.width = `${(L.playerSec / 3130) * 100}%`;
  $$(".tr-l").forEach(el => {
    const sec = Number(el.getAttribute("data-seek") ?? 0);
    el.classList.toggle("key", Math.abs(sec - L!.playerSec) < 30);
  });
  const play = $(".pl-play"); if (play) play.innerHTML = L.playing ? ICON("pause-f") : ICON("play");
}

function onClick(e: MouseEvent): void {
  if (!ctx || !M || !L) return;
  const t = e.target as HTMLElement;
  const a = ctx.actions;
  const goEl = t.closest<HTMLElement>("[data-go]");
  if (goEl) { ctx.go(goEl.dataset.go as ViewId, goEl.dataset.sub || null); return; }
  const crs = t.closest<HTMLElement>("[data-crs]");
  if (crs) { ctx.go("courses", crs.dataset.crs ?? null); return; }
  const noteEl = t.closest<HTMLElement>("[data-note]");
  if (noteEl) { L.matPage = 1; ctx.go("notes", noteEl.dataset.note ?? null); return; }
  const tray = t.closest<HTMLElement>("[data-tray]");
  if (tray && !tray.classList.contains("placed")) { a.inbox.sendToBoard(tray.dataset.tray!); return; }
  const seek = t.closest<HTMLElement>("[data-seek]");
  if (seek) { L.playerSec = Number(seek.dataset.seek); updatePlayer(); return; }
  const prop = t.closest<HTMLElement>("[data-prop]");
  if (prop) {
    if (prop.dataset.prop === "accept") a.agent.accept(prop.dataset.id!, prop.dataset.step);
    else a.agent.reject(prop.dataset.id!, prop.dataset.step);
    return;
  }
  const rv = t.closest<HTMLElement>("[data-rv]");
  if (rv) {
    const id = rv.dataset.id!;
    if (rv.dataset.rv === "accept") a.agent.accept(id);
    else if (rv.dataset.rv === "reject") a.agent.reject(id);
    else { L.reviewOne = L.reviewOne === id ? null : id; render(); }
    return;
  }
  const tool = t.closest<HTMLElement>("[data-tool]");
  if (tool) { L.tool = tool.dataset.tool!; render(); return; }
  const z = t.closest<HTMLElement>("[data-z]");
  if (z) {
    if (z.dataset.z === "+") L.cam.z = Math.min(1.6, L.cam.z + 0.1);
    else if (z.dataset.z === "-") L.cam.z = Math.max(0.4, L.cam.z - 0.1);
    else { L.cam = { x: 40, y: 40, z: 1 }; }
    render(); return;
  }
  const act = t.closest<HTMLElement>("[data-act]");
  if (!act) return;
  const id = act.dataset.id;
  switch (act.dataset.act) {
    case "rail": $("#appB")?.classList.toggle("rail-mode"); break;
    case "cmdk": openCmdk(); break;
    case "cmdk-close": closeCmdk(); break;
    case "panel": L.panelOpen = !L.panelOpen; render(); break;
    case "theme": a.prefs.setTheme(ctx.ui.theme() === "dark" ? "light" : "dark"); break;
    case "add-material": a.materials.openAdd(); break;
    case "takeover": L.sheetOpen = true; renderSheet(); break;
    case "sheet-close": L.sheetOpen = false; renderSheet(); break;
    case "sheet-done": a.run.confirmLogin(); break;
    case "fleet": L.fleetOpen = !L.fleetOpen; render(); break;
    case "retry": if (id) a.run.retry(id); break;
    case "lms": ctx.ui.announce(act.dataset.label ?? "학교 사이트에서 직접 해요"); break;
    case "source": case "row-source": {
      const item = M.inbox.find(i => i.id === id);
      if (item) a.openSource({ sourceId: item.sourceId });
      break;
    }
    case "source-id": if (id) a.openSource({ sourceId: id }); break;
    case "board-source": if (id) a.openSource({ sourceId: id }); break;
    case "row-board": if (id) a.inbox.sendToBoard(id); break;
    case "row-note": if (id) { const n = a.inbox.sendToNote(id); if (n) ctx.go("notes", n); } break;
    case "row-seen": if (id) a.inbox.markSeen(id); break;
    case "tray": L.trayOpen = !L.trayOpen; render(); break;
    case "board-undo": { const inv = L.undoStack.pop(); if (inv) a.board.apply(inv); render(); break; }
    case "board-reset": a.board.reset(); L.undoStack = []; break;
    case "agent-tidy": if (!a.agent.propose({ kind: "board-arrange" })) ctx.ui.announce("이미 정리 제안이 열려 있어요"); break;
    case "sel-quiz": if (!a.agent.propose({ kind: "board-quiz" })) ctx.ui.announce("이미 연습문제 제안이 열려 있어요"); L.boardSel.clear(); break;
    case "sel-clear": L.boardSel.clear(); render(); break;
    case "block-toggle": {
      const b = id ? M.notes.pages[act.dataset.note ?? ""]?.blocks.find(x => x.id === id) : undefined;
      if (b && act.dataset.note) a.notes.apply({ op: "update", noteId: act.dataset.note, blockId: b.id, patch: { open: !b.open } });
      break;
    }
    case "note-summary": case "note-quiz": case "note-continue": {
      const kind = act.dataset.act === "note-summary" ? "note-summary" : act.dataset.act === "note-quiz" ? "note-quiz" : "note-continue";
      if (id && !a.agent.propose({ kind, noteId: id, afterBlockId: null })) ctx.ui.announce("이미 같은 제안이 열려 있어요");
      break;
    }
    case "note-reset": if (id) a.notes.reset(id); break;
    case "mat-publish": if (id) a.materials.publish(id); break;
    case "mat-remove": if (id) { a.materials.remove(id); ctx.go("notes", M.notes.defaultId); } break;
    case "mat-source": if (id) a.openSource({ materialId: id, start: Number(act.dataset.start ?? 0), end: Number(act.dataset.end ?? 0) }); break;
    case "mat-page": L.matPage = Math.max(1, L.matPage + Number(act.dataset.d ?? 0)); render(); break;
    case "cand-confirm": if (id) a.calendar.confirm(id, act.dataset.day ? Number(act.dataset.day) : null, act.dataset.label ?? ""); break;
    case "cand-unconfirm": if (id) a.calendar.unconfirm(id); break;
    case "plan-accept": L.planUndo = a.plan.acceptAgent(); render(); break;
    case "plan-restore": if (L.planUndo) { a.plan.restoreAgent(L.planUndo); L.planUndo = null; render(); } break;
    case "plan-reset": a.plan.reset(); L.planUndo = null; break;
    case "play": {
      L.playing = !L.playing;
      if (L.playing && L.timer === undefined) {
        L.timer = window.setInterval(() => { if (!L) return; L.playerSec = Math.min(3130, L.playerSec + 2); if (L.playerSec >= 3130) L.playing = false; updatePlayer(); }, 1000);
      }
      updatePlayer(); break;
    }
    case "seg-board": case "seg-note": {
      const item = M.inbox.find(i => i.sourceId === id) ?? M.board.tray.find(x => x.item.sourceId === id)?.item;
      if (!item) { ctx.ui.announce("이 구간은 이미 처리했어요"); break; }
      if (act.dataset.act === "seg-board") a.inbox.sendToBoard(item.id); else a.inbox.sendToNote(item.id);
      break;
    }
    case "agent-undo": if (act.dataset.turn) a.agent.undo(Number(act.dataset.turn)); break;
  }
}

function onChange(e: Event): void {
  if (!ctx || !L) return;
  const t = e.target as HTMLInputElement;
  const a = ctx.actions;
  if (t.hasAttribute("data-todo")) a.todos.setDone(t.getAttribute("data-todo")!, t.checked);
  else if (t.hasAttribute("data-block-todo")) a.notes.apply({ op: "update", noteId: t.getAttribute("data-note")!, blockId: t.getAttribute("data-block-todo")!, patch: { checked: t.checked } });
  else if (t.hasAttribute("data-study-read")) a.study.toggleRead(Number(t.getAttribute("data-study-read")));
  else if (t.hasAttribute("data-study-check")) a.study.toggleCheck(Number(t.getAttribute("data-study-check")));
  else if (t.hasAttribute("data-mat-read")) a.materials.setRead(t.getAttribute("data-mat-read")!, t.getAttribute("data-unit")!, t.checked);
}

function onKeydown(e: KeyboardEvent): void {
  if (!ctx || !M || !L) return;
  const target = e.target as HTMLElement;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); L.cmdkOpen ? closeCmdk() : openCmdk(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); L.panelOpen = !L.panelOpen; render(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && L.route.view === "board") { e.preventDefault(); ctx.actions.agent.propose({ kind: "board-arrange" }); return; }
  if (e.key === "Escape") { if (L.cmdkOpen) closeCmdk(); else if (L.sheetOpen) { L.sheetOpen = false; renderSheet(); } return; }
  if (target.closest("#cmdkInputB") && e.key === "Enter") { e.preventDefault(); $("#cmdkListB [data-cmd]")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); return; }
  const inField = /INPUT|TEXTAREA/.test(target.tagName) || target.isContentEditable;
  if (inField) return;
  if (L.route.view === "today" && target.closest("#rowsB")) {
    const items = M.inbox; if (!items.length) return;
    const cur = items[Math.min(L.cur, items.length - 1)]!;
    const k = e.key.toLowerCase();
    if (k === "j") { L.cur = Math.min(items.length - 1, L.cur + 1); render(); $("#rowsB")?.focus(); }
    else if (k === "k") { L.cur = Math.max(0, L.cur - 1); render(); $("#rowsB")?.focus(); }
    else if (k === "x") { L.sel.has(cur.id) ? L.sel.delete(cur.id) : L.sel.add(cur.id); render(); $("#rowsB")?.focus(); }
    else if (k === "b") ctx.actions.inbox.sendToBoard(cur.id);
    else if (k === "n") { const n = ctx.actions.inbox.sendToNote(cur.id); if (n) ctx.go("notes", n); }
    else if (k === "e") ctx.actions.openSource({ sourceId: cur.sourceId });
    else if (e.key === "Backspace") { e.preventDefault(); ctx.actions.inbox.markSeen(cur.id); }
    return;
  }
  if (L.route.view === "today" && e.key.toLowerCase() === "f") { L.fleetOpen = !L.fleetOpen; render(); }
}

// Board drag / pan / plan drag / scrub via pointer delegation.
function onPointerDown(e: PointerEvent): void {
  if (!ctx || !M || !L) return;
  const t = e.target as HTMLElement;
  const a = ctx.actions;
  // study hold-to-confirm
  const hold = t.closest<HTMLElement>("[data-act=study-confirm]");
  if (hold) {
    const hash = hold.getAttribute("data-hash")!;
    const timer = window.setTimeout(() => { a.study.confirm(hash); }, 900);
    const clear = () => { window.clearTimeout(timer); window.removeEventListener("pointerup", clear); };
    window.addEventListener("pointerup", clear);
    return;
  }
  // plan bar drag
  const bar = t.closest<HTMLElement>("[data-plan]");
  if (bar) {
    const id = bar.getAttribute("data-plan")!;
    const row = M.plan.rows.find(r => r.kind === "task" && r.id === id);
    if (!row || row.kind !== "task") return;
    const track = bar.parentElement!, startX = e.clientX, startAt = row.start;
    const mv = (ev: PointerEvent) => {
      const delta = Math.round(((ev.clientX - startX) / track.offsetWidth) * M!.plan.days.length);
      bar.style.left = `${((startAt + delta) / M!.plan.days.length) * 100}%`;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up);
      const delta = Math.round(((ev.clientX - startX) / track.offsetWidth) * M!.plan.days.length);
      if (delta) a.plan.move(id, startAt + delta); else render();
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
    return;
  }
  // scrub
  const scrub = t.closest<HTMLElement>(".scrub");
  if (scrub && !t.closest("[data-seek]")) {
    const r = scrub.getBoundingClientRect();
    L.playerSec = Math.round(((e.clientX - r.left) / r.width) * 3130);
    updatePlayer(); return;
  }
  // board item / frame drag
  const vp = $("#wbVpB");
  const itemEl = t.closest<HTMLElement>(".wb-item");
  const frameEl = t.closest<HTMLElement>(".wb-frame:not(.ghost)");
  if (vp && (itemEl || frameEl) && !t.closest("button, a, [contenteditable='true']")) {
    const dragEl = (itemEl ?? frameEl)!;
    const dragId = dragEl.dataset.id ?? dragEl.dataset.frame!;
    const ent = M.board.items.find(x => x.id === dragId) ?? M.board.frames.find(x => x.id === dragId);
    if (!ent) return;
    if (L.tool === "wire" && itemEl) {
      if (!L.wireFrom) { L.wireFrom = dragId; ctx.ui.announce("연결할 두 번째 카드를 누르세요"); }
      else if (L.wireFrom !== dragId) {
        const inv = a.board.apply({ op: "connect", arrow: { id: "w-" + Date.now(), from: L.wireFrom, to: dragId, label: "", sourceId: null, by: "student" } });
        if (inv) L.undoStack.push(inv);
        L.wireFrom = null;
      }
      return;
    }
    if (L.tool === "select" && itemEl && !e.shiftKey) { /* plain drag */ }
    else if (L.tool === "select" && itemEl && e.shiftKey) {
      L.boardSel.has(dragId) ? L.boardSel.delete(dragId) : L.boardSel.add(dragId); render(); return;
    }
    const startX = e.clientX, startY = e.clientY, ox = ent.x, oy = ent.y, z = L.cam.z;
    const origTransform = dragEl.style.transform;
    const mv = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / z, dy = (ev.clientY - startY) / z;
      dragEl.style.transform = origTransform.replace(/translate\([^)]*\)/, `translate(${ox + dx}px, ${oy + dy}px)`);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up);
      const dx = (ev.clientX - startX) / z, dy = (ev.clientY - startY) / z;
      if (Math.abs(dx) + Math.abs(dy) > 3) {
        const inv = a.board.apply({ op: "move", id: dragId, x: Math.round(ox + dx), y: Math.round(oy + dy) });
        if (inv) L!.undoStack.push(inv);
      } else render();
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
    return;
  }
  // board background: add sticky/text or pan
  if (vp && t.closest("#wbVpB") && !itemEl && !frameEl) {
    const rect = vp.getBoundingClientRect();
    const wx = (e.clientX - rect.left - L.cam.x) / L.cam.z, wy = (e.clientY - rect.top - L.cam.y) / L.cam.z;
    if (L.tool === "sticky" || L.tool === "text") {
      const nid = "u-" + Date.now();
      const inv = L.tool === "sticky"
        ? a.board.apply({ op: "add-item", item: { id: nid, type: "sticky", x: Math.round(wx), y: Math.round(wy), color: "lemon", rot: -1.5, text: "새 스티키", by: "student" } })
        : a.board.apply({ op: "add-item", item: { id: nid, type: "text", x: Math.round(wx), y: Math.round(wy), text: "새 텍스트", by: "student" } });
      if (inv) L.undoStack.push(inv);
      L.tool = "select";
      return;
    }
    if (L.tool === "frame") {
      const inv = a.board.apply({ op: "add-frame", frame: { id: "u-" + Date.now(), x: Math.round(wx), y: Math.round(wy), w: 300, h: 200, title: "새 프레임", sub: "", slots: [], by: "student" } });
      if (inv) L.undoStack.push(inv);
      L.tool = "select";
      return;
    }
    const startX = e.clientX, startY = e.clientY, cx = L.cam.x, cy = L.cam.y;
    const mv = (ev: PointerEvent) => {
      if (!L) return;
      L.cam.x = cx + (ev.clientX - startX); L.cam.y = cy + (ev.clientY - startY);
      const w = $("#wbWorldB"); if (w) w.style.transform = `translate(${L.cam.x}px,${L.cam.y}px) scale(${L.cam.z})`;
    };
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  }
}

function onFocusOut(e: FocusEvent): void {
  if (!ctx || !L) return;
  const t = e.target as HTMLElement;
  const editId = t.closest<HTMLElement>("[data-edit]")?.dataset.edit;
  if (editId) {
    const inv = ctx.actions.board.apply({ op: "update-item", id: editId, text: t.textContent ?? "" });
    if (inv) L.undoStack.push(inv);
  }
}

function onSubmit(e: SubmitEvent): void {
  if (!ctx || !L) return;
  const form = e.target as HTMLFormElement;
  if (form.id !== "apComposerB") return;
  e.preventDefault();
  const ta = form.querySelector("textarea");
  const text = ta?.value.trim() ?? "";
  if (!text) return;
  if (ta) ta.value = "";
  const a = ctx.actions;
  if (text.includes("정리")) { a.agent.propose({ kind: "board-arrange" }); ctx.go("board"); }
  else if (text.includes("연습") || text.includes("퀴즈")) { a.agent.propose({ kind: "board-quiz" }); ctx.go("board"); }
  else if (text.includes("요약")) { a.agent.propose({ kind: "note-summary", noteId: "lec13", afterBlockId: "h-ai" }); ctx.go("notes", "lec13"); }
  else ctx.ui.announce("데모에서는 ‘보드 정리’, ‘연습문제’, ‘노트 요약’만 알아들어요");
}

export const optionB: OptionUI = {
  id: "b",
  name: "스튜디오",
  css,
  mount(r, c) {
    root = r; ctx = c; M = c.model;
    L = {
      panelOpen: false, fleetOpen: false, sheetOpen: false, cmdkOpen: false,
      cur: 0, sel: new Set(), reviewOne: null,
      tool: "select", trayOpen: true, boardSel: new Set(), undoStack: [], wireFrom: null,
      cam: { x: 40, y: 40, z: 1 }, playerSec: 0, playing: false, timer: undefined,
      matPage: 1, planUndo: null, readbackDone: false, route: c.route,
    };
    r.innerHTML = skeleton();
    unsubs = [
      c.subscribe(model => { M = model; if (L) { L.cur = Math.min(L.cur, Math.max(0, model.inbox.length - 1)); } render(); }),
      c.onRoute(route => { if (L) L.route = route; render(); }),
    ];
    r.addEventListener("click", onClick);
    r.addEventListener("change", onChange);
    r.addEventListener("pointerdown", onPointerDown);
    r.addEventListener("focusout", onFocusOut);
    r.addEventListener("submit", onSubmit);
    r.addEventListener("input", onInput);
    keyHandler = onKeydown;
    document.addEventListener("keydown", keyHandler);
    render();
  },
  unmount() {
    if (keyHandler) document.removeEventListener("keydown", keyHandler);
    if (L?.timer !== undefined) window.clearInterval(L.timer);
    unsubs.forEach(u => u()); unsubs = [];
    if (root) {
      root.removeEventListener("click", onClick);
      root.removeEventListener("change", onChange);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("focusout", onFocusOut);
      root.removeEventListener("submit", onSubmit);
      root.removeEventListener("input", onInput);
      root.innerHTML = "";
    }
    root = null; ctx = null; M = null; L = null;
  },
};

function onInput(e: Event): void {
  const t = e.target as HTMLInputElement;
  if (t.id === "cmdkInputB") renderCmdk(t.value.trim());
}

export default optionB;
