// Option A shell: sidebar, top bar, five views, phone tab bar, ⌘K command bar (M7), ⌘J agent panel,
// theme reveal (M10), the 과목 view and keyboard routes. Ported from trial A index.html + js/shell.js.
// DP03.3: the side nav and the tab bar both carry data-lms-region="nav" (core uses the visible one), the agent pill "agent".
import { mascotEl, setMascot } from "../../core/mascot.js";
import { mountCourseLectures } from "../../course-lectures.js";
import type { CourseView, MascotPose, ViewId, ViewModel } from "../../core/types.js";
import type { AppA } from "./app.js";
import { studentInboxBadge, studentInboxLabel } from "../../live/inbox.js";
import { $, $$, anim, captionDetail, closest, done, E, esc, hasRound, icon, must, reduced, roundParts, sleep, STATUS_ICON, thinkPill, toast, root } from "./kit.js";

const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<symbol id="i-home" viewBox="0 0 16 16"><path d="M2.5 7.2 8 2.6l5.5 4.6V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5z"/><path d="M6.3 13.5V9.6h3.4v3.9"/></symbol>
<symbol id="i-board" viewBox="0 0 16 16"><rect x="2" y="2.5" width="12" height="11" rx="2"/><rect x="4.5" y="5" width="3.5" height="3" rx=".6"/><path d="M10 6.5h1.6M8 8l2 2.4"/></symbol>
<symbol id="i-note" viewBox="0 0 16 16"><path d="M4 2.5h5.5L12 5v8.5H4z"/><path d="M6 7.2h4M6 9.8h4M9.5 2.5V5H12"/></symbol>
<symbol id="i-cal" viewBox="0 0 16 16"><rect x="2.5" y="3.5" width="11" height="10" rx="1.6"/><path d="M2.5 6.6h11M5.5 2v3M10.5 2v3"/></symbol>
<symbol id="i-course" viewBox="0 0 16 16"><path d="M1.8 5 8 2.4 14.2 5 8 7.6z"/><path d="M4.4 6.2v3.6c0 1.1 1.6 1.9 3.6 1.9s3.6-.8 3.6-1.9V6.2M14.2 5v3.6"/></symbol>
<symbol id="i-search" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.2 3.2"/></symbol>
<symbol id="i-plus" viewBox="0 0 16 16"><path d="M8 3v10M3 8h10"/></symbol>
<symbol id="i-check" viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></symbol>
<symbol id="i-x" viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></symbol>
<symbol id="i-lock" viewBox="0 0 16 16"><rect x="3.5" y="7" width="9" height="6.5" rx="1.4"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/></symbol>
<symbol id="i-play" viewBox="0 0 16 16"><path d="M5 3.5v9l7.5-4.5z" fill="currentColor" stroke="none"/></symbol>
<symbol id="i-arrow" viewBox="0 0 16 16"><path d="M3 8h9.5M9 4.5 12.5 8 9 11.5"/></symbol>
<symbol id="i-car" viewBox="0 0 16 16"><path d="m6 3.5 4.5 4.5L6 12.5"/></symbol>
<symbol id="i-panel" viewBox="0 0 16 16"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M10 2.5v11"/></symbol>
<symbol id="i-sun" viewBox="0 0 16 16"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></symbol>
<symbol id="i-moon" viewBox="0 0 16 16"><path d="M13 9.6A5.5 5.5 0 1 1 6.4 3a4.4 4.4 0 0 0 6.6 6.6z"/></symbol>
<symbol id="i-undo" viewBox="0 0 16 16"><path d="M5.5 4 2.5 7l3 3"/><path d="M2.5 7h7a3.5 3.5 0 0 1 0 7H7"/></symbol>
<symbol id="i-sticky" viewBox="0 0 16 16"><path d="M3 3h10v6.5L9.5 13H3z"/><path d="M9.5 13V9.5H13"/></symbol>
<symbol id="i-text" viewBox="0 0 16 16"><path d="M3.5 4V3h9v1M8 3v10M6 13h4"/></symbol>
<symbol id="i-line" viewBox="0 0 16 16"><path d="M3 13 12.5 3.5M8 3.5h4.5V8"/></symbol>
<symbol id="i-frame" viewBox="0 0 16 16"><path d="M4.5 1.5v13M11.5 1.5v13M1.5 4.5h13M1.5 11.5h13"/></symbol>
<symbol id="i-hand" viewBox="0 0 16 16"><path d="M5.5 8V3.6a1 1 0 0 1 2 0V7.5M7.5 7V2.8a1 1 0 0 1 2 0V7.5M9.5 7.2V3.8a1 1 0 0 1 2 0v5.4c0 2.6-1.7 4.3-4 4.3-1.8 0-2.7-.8-3.6-2.2L2.6 9.2a1 1 0 0 1 1.6-1.2L5.5 9.5"/></symbol>
<symbol id="i-select" viewBox="0 0 16 16"><path d="M3 2.5 12.5 7 8.3 8.3 7 12.5z"/></symbol>
<symbol id="i-minus" viewBox="0 0 16 16"><path d="M3 8h10"/></symbol>
<symbol id="i-fit" viewBox="0 0 16 16"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></symbol>
<symbol id="i-export" viewBox="0 0 16 16"><path d="M8 10V2.5M5 5.5 8 2.5l3 3M3 9.5v3.5h10V9.5"/></symbol>
<symbol id="i-grip" viewBox="0 0 16 16"><g fill="currentColor" stroke="none"><circle cx="6" cy="4" r="1.1"/><circle cx="10" cy="4" r="1.1"/><circle cx="6" cy="8" r="1.1"/><circle cx="10" cy="8" r="1.1"/><circle cx="6" cy="12" r="1.1"/><circle cx="10" cy="12" r="1.1"/></g></symbol>
<symbol id="i-refresh" viewBox="0 0 16 16"><path d="M13 4.5V7.5H10"/><path d="M12.6 7.4A5 5 0 1 0 12 10.6"/></symbol>
<symbol id="i-link" viewBox="0 0 16 16"><path d="M7 9a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.8.8M9 7a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.8-.8"/></symbol>
<symbol id="i-eye" viewBox="0 0 16 16"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></symbol>
<symbol id="i-gear" viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/></symbol>
<symbol id="i-send" viewBox="0 0 16 16"><path d="M8 13V3.5M4 7.5 8 3.5l4 4"/></symbol>
<symbol id="i-clock" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.8"/><path d="M8 5v3.2l2 1.3"/></symbol>
<symbol id="i-shield" viewBox="0 0 16 16"><path d="M8 1.8 13 3.8v4c0 3-2.2 5.2-5 6.4-2.8-1.2-5-3.4-5-6.4v-4z"/></symbol>
<symbol id="i-fleet" viewBox="0 0 16 16"><rect x="1.5" y="6" width="4.5" height="4" rx="1"/><rect x="10" y="2" width="4.5" height="4" rx="1"/><rect x="10" y="10" width="4.5" height="4" rx="1"/><path d="M6 8h2v-4h2M8 8v4h2"/></symbol>
<symbol id="i-back" viewBox="0 0 16 16"><path d="M10 3.5 5.5 8l4.5 4.5"/></symbol>
<symbol id="i-more" viewBox="0 0 16 16"><g fill="currentColor" stroke="none"><circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/></g></symbol>
<symbol id="i-motion" viewBox="0 0 16 16"><path d="M2 8h3l1.5-4 3 8L11 8h3"/></symbol>
<symbol id="i-file" viewBox="0 0 16 16"><path d="M4 2.5h5.5L12 5v8.5H4z"/><path d="M9.5 2.5V5H12"/></symbol>
</defs></svg>`;

const NAV: [ViewId, string, string, string][] = [["today", "home", "오늘", ""], ["board", "board", "보드", "G B"], ["notes", "note", "노트", "G N"], ["calendar", "cal", "캘린더", "G C"], ["courses", "course", "과목", "G K"], ["settings", "gear", "설정", "G S"]];
const VIEW_SET = new Set<string>(NAV.map(([v]) => v));

/** Sidebar pins. Preview: the story's board, lecture note and study note. Live: the student's own board and notes only. */
function pinsHTML(m: ViewModel, live: boolean): string {
  if (!live) return `<a class="pin" href="#board"><span class="sw sw-mint"></span>${esc(m.board.title)}</a>
    <a class="pin" href="#notes" data-note="lec13"><span class="sw sw-mint"></span>${esc(m.notes.pages["lec13"]?.title ?? "")}</a>
    <a class="pin" href="#notes" data-note="study"><span class="sw sw-mint"></span>${esc(m.notes.pages["study"]?.title ?? "")}</a>`;
  const pages = Object.values(m.notes.pages).slice(0, 2);
  return `<a class="pin" href="#board"><span class="sw sw-mint"></span>${esc(m.board.title)}</a>`
    + pages.map(p => `<a class="pin" href="#notes" data-note="${esc(p.id)}"><span class="sw sw-${p.course.swatch}"></span>${esc(p.title)}</a>`).join("");
}
/** The account row: preview keeps the story's student; live never names anyone (the browser does not know who). */
const acctWho = (live: boolean) => live ? { glyph: "나", name: "학생 계정" } : { glyph: "하", name: "하린" };
/** The demo chip: preview says synthetic, live names the real source (core's demoLabel). */
function chipParts(m: ViewModel, live: boolean) {
  return live ? { title: `${m.demoLabel} · 학생 계정에서 읽은 것만 보여요`, short: "실제" } : { title: `${m.demoLabel} · 실제 계정과 연결되지 않은 합성 데이터예요`, short: "데모" };
}
/** Live: the next timetable meeting by weekday and period wording only (never a clock time). */
export function nextMeeting(m: ViewModel): { course: CourseView; label: string } | null {
  let best: { course: CourseView; label: string; d: number } | null = null;
  for (const c of m.courses) for (const mt of c.meetings) {
    const d = (mt.day - m.clock.dayIndex + 7) % 7;
    if (!best || d < best.d) best = { course: c, label: d === 0 ? `오늘 ${mt.period}` : `${mt.dow} ${mt.period}`, d };
  }
  return best && { course: best.course, label: best.label };
}

export function shellHTML(app: AppA): string {
  const m = app.m(), live = app.live(), who = acctWho(live), chip = chipParts(m, live);
  return `${SPRITE}
<a class="sr" href="#today">본문으로 건너뛰기</a>
<div class="app">
  <aside class="side" aria-label="사이드바">
    <div class="logo"><span class="logo-mark" aria-hidden="true"></span><span class="logo-word">LMS-BOT</span></div>
    <button class="search" data-cmdk type="button">${icon("search")}찾기·실행<kbd>⌘K</kbd></button>
    <nav class="nav" id="nav" aria-label="이동" data-lms-region="nav">
      <span class="nav-ind" aria-hidden="true"></span>
      ${NAV.map(([v, ic, label, kh]) => `<a class="nav-item" href="#${v}" data-view="${v}">${icon(ic)}${label}${v === "today" ? `<span class="cnt" id="nav-cnt"></span>` : `<span class="kh">${kh}</span>`}</a>`).join("")}
    </nav>
    <div class="side-h">고정</div>
    <div id="pins">${pinsHTML(m, live)}</div>
    <div class="side-h">내 자료</div>
    <button class="pin pin-btn" type="button" data-mat-add>${icon("plus")}자료 추가</button>
    <button class="pin pin-btn" type="button" data-mat-lib>${icon("file")}자료함 <span class="cnt t-num" id="mat-cnt"></span></button>
    <div class="side-foot">
      <button class="need-pill" id="need-pill" type="button"><span class="dot"></span>필요해요<span class="n" id="need-n" data-lms-count="needs"></span></button>
      <button class="acct" type="button" id="acct" data-conn data-lms-connections data-session="wait" title="연결 · LMS 세션 · 권한 · 사용량"><span class="avatar">${who.glyph}</span><span class="acct-txt"><b>${who.name}</b><small id="acct-sub"></small></span><span class="acct-go">연결${icon("car")}</span></button>
    </div>
  </aside>
  <div class="main">
    <header class="topbar" id="topbar">
      <span class="logo m-only" style="padding:0"><span class="logo-mark" aria-hidden="true"></span></span>
      <span class="where"><span id="where-date"></span> <span class="muted d-only">· <span id="where-week"></span> ·</span> <span class="t-num" id="clock"></span></span>
      <span class="nextc d-only" id="nextc"></span>
      <span class="demo-chip" id="demo-chip" data-source="${m.source}" title="${esc(chip.title)}" aria-label="${esc(m.demoLabel)}"><span class="dl-full" aria-hidden="true">${esc(m.demoLabel)}</span><span class="dl-short" aria-hidden="true">${chip.short}</span></span>
      <span class="sp"></span>
      <button class="ibtn m-only" data-cmdk type="button" aria-label="찾기·실행">${icon("search")}</button>
      <button class="ibtn m-only" data-mat-add type="button" aria-label="자료 추가">${icon("plus")}</button>
      <span id="top-think"><button class="think agent-btn" type="button" data-apanel id="agent-btn" data-lms-connections-via data-lms-region="agent" aria-label="에이전트 패널 열기 (⌘J)"><span class="a-mslot" data-mascot-slot="pill"></span><span class="orb" aria-hidden="true"></span><span class="lblbox"><span class="lbl">에이전트<span class="d-only"> · <span data-mascot-word></span></span></span></span><kbd class="d-only" style="background:transparent;box-shadow:inset 0 0 0 1px rgba(255,255,255,.25);color:inherit">⌘J</kbd></button></span>
      <button class="ibtn" id="theme-btn" type="button" aria-label="테마 전환">${icon("moon")}</button>
    </header>
    <main class="views" id="views" tabindex="-1">
      <section class="view" id="v-today" data-view="today" aria-label="오늘"></section>
      <section class="view" id="v-board" data-view="board" aria-label="보드"></section>
      <section class="view" id="v-notes" data-view="notes" aria-label="노트"></section>
      <section class="view" id="v-calendar" data-view="calendar" aria-label="캘린더"></section>
      <section class="view" id="v-courses" data-view="courses" aria-label="과목"><div class="wrap" id="courses-wrap"></div></section>
      <section class="view" id="v-settings" data-view="settings" aria-label="설정"></section>
    </main>
  </div>
</div>
<nav class="tabbar" id="tabbar" aria-label="이동" data-lms-region="nav">
  ${NAV.map(([v, ic, label]) => `<a href="#${v}" data-view="${v}">${icon(ic)}${label}${v === "today" ? `<span class="cnt" id="tab-cnt"></span>` : ""}</a>`).join("")}
</nav>
<svg class="wire-layer" id="wire-layer" aria-hidden="true"></svg>
<div class="toasts" id="toasts" role="status" aria-live="polite"></div>
<div id="overlays"></div>
<aside class="apanel" id="apanel" aria-label="에이전트 패널" aria-hidden="true"></aside>`;
}

/** The word tag's sticker tone per pose: the word itself always comes from core (ViewModel.mascot.word). */
const WORD_TONE: Record<MascotPose, string> = { "waiting-you": "need", reading: "run", done: "ok", sleepy: "ok", oops: "fail", "idle-wave": "line" };

/** What the account line may claim about the school session: core's run.session decides (valid only after a
 *  fresh collection), this only words it (BA10: uncertain never renders as confirmed). */
function sessionLine(m: ViewModel): ["wait" | "ok" | "unknown", string] {
  // Live: there is no login hand-off sheet; the words point at the settings view where the real account lives.
  if (m.source === "live") switch (m.run.session.state) {
    case "valid": return ["ok", "학교 로그인 확인됨"];
    case "expired": return ["wait", "로그인 필요 · 설정"];
    case "checking": return ["wait", "계정 확인 중"];
    case "unknown": return ["unknown", "로그인 상태 모름"];
  }
  switch (m.run.session.state) {
    case "valid": return ["ok", "세션 유효"];
    case "expired": return ["wait", "세션 이어받기 필요"];
    case "checking": return ["wait", m.run.handoff.phase === "verifying" ? "로그인 확인 중" : "수집 중 · 세션 확인 중"];
    case "unknown": return ["unknown", m.run.phase === "failed" ? "세션 모름 · 학교 서버 응답 없음" : "세션 모름"];
  }
}

type StartVT = (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
const startVT = (): StartVT | null => {
  const d = document as Document & { startViewTransition?: StartVT };
  return d.startViewTransition ? d.startViewTransition.bind(document) : null;
};

export function initShell(app: AppA) {
  const { ctx, life } = app;
  const lectures = app.live() ? mountCourseLectures(document) : null;
  if (lectures) {
    life.add(lectures.dispose);
    life.add(ctx.onRoute(route => { if (route.view !== "courses") lectures.clear(); }));
  }

  // ---------------- routing ----------------
  const TITLES: Record<ViewId, string> = { today: "오늘", board: "보드 · " + app.m().board.title, notes: "노트", calendar: "캘린더", courses: "과목", settings: "설정" };
  function moveInd() {
    const a = $<HTMLElement>(".nav-item.active"), ind = $(".nav-ind");
    if (!ind) return;
    if (!a) { ind.style.opacity = "0"; return; }
    ind.style.opacity = "1"; ind.style.transform = `translateY(${a.offsetTop}px)`;
  }
  function show(v: ViewId, sub: string | null, instant = false) {
    const swap = () => {
      $$(".view").forEach(s => s.classList.toggle("on", s.dataset.view === v));
      app.view = v;
      $$(".nav-item").forEach(a => a.classList.toggle("active", a.dataset.view === v));
      $$("#tabbar a").forEach(a => a.classList.toggle("active", a.dataset.view === v));
      moveInd();
      // The account panel lives on 설정 (and, live, on 오늘 so the real surfaces are on the default route); park it elsewhere.
      if (v !== "settings" && !(v === "today" && app.live())) app.account.release();
      ({ today: app.today, board: app.board, notes: app.notes, calendar: app.calendar, courses: app.courses, settings: app.settings } satisfies Record<ViewId, { onShow(sub: string | null): void }>)[v].onShow(sub);
      window.scrollTo(0, 0);
      const wl = $("#wire-layer"); if (wl) wl.innerHTML = "";
      $$(".more-pill").forEach(p => p.remove());
      document.title = TITLES[v] + " · LMS-BOT";
      app.mascot.place();
    };
    const vt = startVT();
    if (app.view && app.view !== v && vt && !reduced() && !instant) vt(swap); else swap();
  }
  life.add(ctx.onRoute(r => show(r.view, r.sub)));
  life.on(root(), "click", (e: Event) => {
    const a = closest<HTMLAnchorElement>(e, "a[href^='#']");
    if (!a) return;
    const v = (a.getAttribute("href") ?? "").slice(1);
    if (!VIEW_SET.has(v)) return;
    e.preventDefault();
    app.go(a.dataset.note ? "notes:" + a.dataset.note : v);
  });
  life.on(window, "resize", moveInd);
  life.on(window, "scroll", () => $("#topbar")?.classList.toggle("scrolled", scrollY > 4), { passive: true });

  // ---------------- top bar + side ----------------
  function paintChrome() {
    const m = app.m();
    must("#where-date").textContent = m.clock.dateLabel;
    must("#where-week").textContent = m.clock.weekLabel;
    must("#clock").textContent = m.clock.time;
    const live = app.live();
    if (live) {
      const nx = nextMeeting(m);
      must("#nextc").innerHTML = nx ? `<span class="sw sw-${nx.course.swatch}"></span>다음 수업 <b>${esc(nx.label)}</b> ${esc(nx.course.name)}` : "";
    } else {
      const [h = 0, min = 0] = m.clock.time.split(":").map(Number), now = h + min / 60;
      const next = m.classes.find(c => c.state !== "cancelled" && c.start > now);
      must("#nextc").innerHTML = next ? `<span class="sw sw-${app.course(next.courseId).swatch}"></span>다음 수업 <b class="t-num">${next.note.slice(0, 5)}</b> ${esc(next.title)}` : "";
    }
    const chip = chipParts(m, live), dc = must("#demo-chip");
    dc.title = chip.title; dc.setAttribute("aria-label", m.demoLabel);
    must(".dl-full", dc).textContent = m.demoLabel;
    if (live) must("#pins").innerHTML = pinsHTML(m, live);
    const n = m.inbox.length;
    for (const id of ["#nav-cnt", "#tab-cnt"]) { const c = $(id); if (c) {
      c.textContent = live ? studentInboxBadge(m) : n ? String(n) : ""; c.style.display = c.textContent ? "" : "none";
      if (live) c.title = studentInboxLabel(m);
    } }
    // core's needsCount, never needs.length: '확인 중' while the queue is read, '—' for a live 0 (only account actions are
    // listed, the rest is 모름); the green 'cleared' pill (data-n 0) only when core says nothing is known to wait.
    const nc = m.needsCount, pill = must("#need-pill");
    must("#need-n").textContent = nc.badge;
    pill.dataset.n = nc.clear ? "0" : nc.badge;
    pill.dataset.state = nc.clear ? "clear" : nc.n === null ? "loading" : nc.n === 0 ? "unknown" : "count";
    pill.title = nc.phrase;
    const [session, line] = sessionLine(m), acct = must("#acct");
    acct.dataset.session = session; must("#acct-sub").textContent = line;
    acct.setAttribute("aria-label", `${live ? "설정 열기 · 학생 계정" : "연결 열기 · 하린"} · ${line}`);
    must("#agent-btn").setAttribute("aria-label", `에이전트 · ${m.mascot.word} — 패널 열기 (⌘J)`);
    placeMascot();
    const mc = must("#mat-cnt"); mc.textContent = m.materials.length ? String(m.materials.length) : "";
    const dark = ctx.ui.theme() === "dark";
    $("#theme-btn use")?.setAttribute("href", dark ? "#i-sun" : "#i-moon");
  }
  life.on(root(), "click", (e: Event) => {
    if (closest(e, "[data-mat-add]")) ctx.actions.materials.openAdd();
    else if (closest(e, "[data-mat-lib]")) ctx.actions.materials.open("");
  });

  // ---------------- theme (M10: circle reveal from the pressed button) ----------------
  must("#theme-btn").onclick = e => {
    const btn = e.currentTarget as HTMLElement, next = ctx.ui.theme() === "dark" ? "light" : "dark";
    const apply = () => { app.act("shell", () => ctx.actions.prefs.setTheme(next)); paintChrome(); };
    const vt = startVT();
    if (!vt || reduced()) { apply(); return; }
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.documentElement.classList.add("vt-theme");
    const t = vt(apply);
    t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] },
      { duration: 520, easing: E.out, pseudoElement: "::view-transition-new(root)" }), () => {});
    t.finished.finally(() => document.documentElement.classList.remove("vt-theme"));
    btn.querySelector("svg")?.animate([{ transform: "rotate(0) scale(1)" }, { transform: "rotate(90deg) scale(.4)" }, { transform: "rotate(0) scale(1)" }], { duration: 420, easing: E.io });
  };

  // ---------------- command bar (M7) ----------------
  type Row = [string, string, string, (() => void) | string, string[]?];
  const MOVES = (): Row[] => [["home", "오늘", "", () => app.go("today"), ["G", "T"]], ["board", "보드", "", () => app.go("board"), ["G", "B"]], ["note", "노트", "", () => app.go("notes"), ["G", "N"]], ["cal", "캘린더", "", () => app.go("calendar"), ["G", "C"]], ["course", "과목", "", () => app.go("courses"), ["G", "K"]], ["gear", "설정", "학생 계정 · 화면", () => app.go("settings"), ["G", "S"]]];
  /** Live: only what is real or the student's own; every '연결' row goes to 설정, and no scripted agent asks. */
  const LIVE_CMDS = (): [string, Row[]][] => {
    const m = app.m(), pages = Object.values(m.notes.pages).slice(0, 3);
    return [
      ["최근", [["board", m.board.title, `보드 · ${m.board.items.length}개`, () => app.go("board")], ...pages.map((p): Row => ["note", p.title, `노트 · ${p.course.name}`, () => app.go("notes:" + p.id)])]],
      ["이동", MOVES()],
      ["실행", [["plus", "자료 추가", "공지·강의노트 붙여넣기", () => ctx.actions.materials.openAdd()], ["file", "자료함", "이 브라우저에 저장한 자료", () => ctx.actions.materials.open("")],
        ["shield", "연결", "학생 계정 · 시간표 · 수집 상태 → 설정", () => ctx.ui.openConnections()]]],
    ];
  };
  const CMDS = (): [string, Row[]][] => app.live() ? LIVE_CMDS() : [
    ["최근", [["note", app.page("lec13")?.title ?? "노트", "노트 · 경제학 기초", () => app.go("notes:lec13")], ["board", app.m().board.title, `보드 · ${app.m().board.items.length}개`, () => app.go("board")]]],
    ["이동", MOVES()],
    ["실행", [["plus", "자료 추가", "공지·강의노트 붙여넣기", () => ctx.actions.materials.openAdd()], ["file", "자료함", "이 브라우저에 저장한 자료", () => ctx.actions.materials.open("")],
      ["refresh", "다시 수집", "실패한 과목만", () => { const f = app.m().courses.find(c => c.status === "failed"); if (f) ctx.actions.run.retry(f.id); app.go("today"); }],
      ["lock", "로그인 이어받기", app.m().run.handoff.scope === "all" ? "6과목" : "텍스트 분석", () => app.today.openTakeover($("#needs-go"))], ["shield", "연결", "LMS · 세션 · 권한 · 사용량", () => ctx.ui.openConnections()]]],
    ["에이전트에게 묻기", [["agent", "퀴즈 3 범위로 연습문제 3개 만들어 줘", "보드에 카드 추가", "quiz"], ["agent", "보드 정리해 줘", "기말 지도 · 묶기와 연결", "arrange"], ["agent", "이번 주 공부 날짜 제안해 줘", "플랜에 제안 막대", "plan"]]],
  ];
  let cmd: { wrap: HTMLElement; i: number; rows: HTMLButtonElement[]; back: HTMLElement | null } | null = null;
  function openCmd(prefill = "", origin: HTMLElement | null = null, viaKey = false) {
    if (cmd) return;
    const active = document.activeElement;
    const host = must("#overlays");
    const wrap = document.createElement("div"); wrap.className = "cmdk-wrap"; wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-modal", "true"); wrap.setAttribute("aria-label", "찾기·실행");
    wrap.innerHTML = `<div class="cmdk-scrim"></div><div class="cmdk"><div class="cmdk-in">${icon("search")}<input id="cmd-in" placeholder="무엇이든 물어보세요, / 로 기능" autocomplete="off" aria-label="검색 또는 명령"><kbd>Esc</kbd></div><div class="cmdk-list" id="cmd-list" role="listbox"><span class="cmdk-hl" id="cmd-hl"></span></div>
      <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 고르기</span><span><kbd>↵</kbd> 실행</span><span style="margin-left:auto"><span class="orb" style="width:12px;height:12px"></span>에이전트는 실행 전에 무엇을 건드릴지 먼저 보여줘요</span></div></div>`;
    host.append(wrap);
    const box = must(".cmdk", wrap), scrim = must(".cmdk-scrim", wrap), input = must<HTMLInputElement>("#cmd-in", wrap);
    cmd = { wrap, i: 0, rows: [], back: origin ?? (active instanceof HTMLElement && active !== document.body ? active : null) };
    // Used dozens of times a day: keyboard opens with opacity only (no travel).
    if (reduced() || viaKey) { anim(box, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" }); anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" }); }
    else {
      const o = origin?.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (o) box.style.transformOrigin = `${o.left + o.width / 2 - b.left}px ${o.top + o.height / 2 - b.top}px`;
      anim(box, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: 200, ease: E.sheet });
      anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, ease: "linear" });
    }
    input.value = prefill; renderCmd(prefill, false); input.focus();
    input.addEventListener("input", () => renderCmd(input.value, true));
    input.addEventListener("keydown", e => {
      if (!cmd) return;
      if (e.key === "ArrowDown") { e.preventDefault(); cmd.i = Math.min(cmd.rows.length - 1, cmd.i + 1); hl(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); cmd.i = Math.max(0, cmd.i - 1); hl(); }
      else if (e.key === "Enter") { e.preventDefault(); cmd.rows[cmd.i]?.click(); }
      else if (e.key === "Escape") { e.preventDefault(); void closeCmd(); }
    });
    scrim.onclick = () => void closeCmd();
  }
  function rowHTML(x: Row) {
    const [ic, label, sub, fn, keys] = x, agent = ic === "agent";
    return `<button class="crow" type="button" role="option" data-k="${esc(label)}" data-agent="${agent && typeof fn === "string" ? fn : ""}"><span class="tile ${agent ? "agent" : ""}">${agent ? `<span class="orb" style="width:14px;height:14px"></span>` : icon(ic)}</span><b>${esc(label)}</b><small>${esc(sub)}</small><span class="keys">${(keys ?? (agent ? ["↵"] : [])).map(k => `<kbd>${k}</kbd>`).join("")}</span></button>`;
  }
  function renderCmd(q: string, animateRows: boolean) {
    if (!cmd) return;
    const list = must("#cmd-list", cmd.wrap);
    const before = new Map($$(".crow", list).map(r => [r.dataset.k, r.getBoundingClientRect()]));
    const qq = q.trim();
    const groups = CMDS().map(([g, xs]) => [g, xs.filter(x => !qq || x[1].includes(qq) || x[2].includes(qq) || g.includes(qq))] as [string, Row[]]).filter(([, xs]) => xs.length);
    let html = groups.map(([g, xs]) => `<div class="cmdk-g">${g}</div>` + xs.map(rowHTML).join("")).join("");
    if (qq && !groups.some(([g]) => g === "에이전트에게 묻기")) html += `<div class="cmdk-g">에이전트에게 묻기</div>` + rowHTML(["agent", qq, "새 요청", "free"]);
    list.innerHTML = `<span class="cmdk-hl" id="cmd-hl"></span>` + html;
    cmd.rows = $$<HTMLButtonElement>(".crow", list); cmd.i = animateRows ? 0 : Math.min(cmd.i, Math.max(0, cmd.rows.length - 1));
    cmd.rows.forEach((r, i) => { r.onclick = () => void runRow(r); r.onmousemove = () => { if (cmd && cmd.i !== i) { cmd.i = i; hl(); } }; });
    if (animateRows && !reduced()) cmd.rows.forEach(r => { const f = before.get(r.dataset.k); if (!f) return; const dy = f.top - r.getBoundingClientRect().top; if (Math.abs(dy) > 0.5) r.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 280, easing: E.io }); });
    hl(true);
  }
  function hl(instant = false) {
    if (!cmd) return;
    const r = cmd.rows[cmd.i], h = $("#cmd-hl", cmd.wrap);
    if (!h) return;
    if (!r) { h.style.opacity = "0"; return; }
    h.style.opacity = "1"; if (instant) h.style.transition = "none";
    h.style.transform = `translateY(${r.offsetTop}px)`;
    if (instant) requestAnimationFrame(() => (h.style.transition = ""));
    cmd.rows.forEach((x, i) => x.setAttribute("aria-selected", String(i === cmd?.i)));
    r.scrollIntoView({ block: "nearest" });
  }
  async function runRow(r: HTMLButtonElement) {
    const k = r.dataset.k ?? "", kind = r.dataset.agent ?? "";
    if (kind === "free") { preview(r, k); return; }
    if (kind) { await agentRun(r, kind, k); return; }
    const item = CMDS().flatMap(([, xs]) => xs).find(x => x[1] === k);
    if (item && typeof item[3] === "function") { const fn = item[3]; await closeCmd(); fn(); return; }
    preview(r, k);
  }
  function preview(r: HTMLElement, text: string) {
    $$(".run-prev", cmd?.wrap).forEach(x => x.remove());
    const p = document.createElement("div"); p.className = "run-prev";
    if (app.live()) {
      // No agent on the normal URL yet: say so instead of previewing a scripted run.
      p.innerHTML = `<div class="rp-top"><span class="orb" style="width:14px;height:14px"></span>“${esc(text)}” · 에이전트는 아직 연결 전이에요</div>
        <p class="t-cap muted" style="margin:8px 0 0">${esc(app.reason("agent"))}</p>
        <div class="rp-act"><button class="btn btn-ghost btn-sm" type="button" data-no>닫기</button><span class="t-cap muted">보드와 노트는 직접 고칠 수 있어요</span></div>`;
      r.after(p);
      must("[data-no]", p).onclick = () => p.remove();
      return;
    }
    p.innerHTML = `<div class="rp-top"><span class="orb" style="width:14px;height:14px"></span>요약 작업으로 바꿨어요 · “${esc(text)}”</div>
      <ul><li><span>건드리는 곳</span><span>노트 ‘${esc(app.page("lec13")?.title ?? "")}’에 AI 블록 1개 (제안으로만)</span></li><li><span>근거 범위</span><span>경제학 기초 · 공지 2 · 전사 1</span></li><li><span>예상 비용</span><span class="t-num">US$0.01 · 오늘 한도 안</span></li></ul>
      <div class="rp-act"><button class="btn btn-sm" type="button" data-go>실행 <kbd style="background:transparent;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3);color:inherit">↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-no>취소</button><span class="t-cap muted">제출·삭제·LMS 쓰기는 하지 않아요</span></div>`;
    r.after(p);
    anim(p, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 200 });
    must("[data-go]", p).onclick = async () => {
      await closeCmd(); app.go("notes:lec13"); await sleep(600);
      const prop = ctx.actions.agent.propose({ kind: "note-continue", noteId: "lec13" });
      toast(prop ? `<span class="orb" style="width:12px;height:12px"></span>노트에 AI 블록을 제안했어요 · 수락 ↵ / 거절 Esc` : `${icon("check")}이미 검토를 기다리는 AI 블록이 있어요`);
    };
    must("[data-no]", p).onclick = () => p.remove();
  }
  async function agentRun(r: HTMLButtonElement, kind: string, label: string) {
    const host = document.createElement("span"); r.replaceChildren(host); r.disabled = true;
    const pill = thinkPill(host, kind === "quiz" ? "퀴즈 3 공지 본문 읽는 중" : kind === "arrange" ? "보드 읽는 중" : "마감과 시간표 읽는 중");
    await sleep(reduced() ? 200 : 900);
    pill.done(kind === "quiz" ? "보드에 카드 3장 제안" : kind === "arrange" ? "보드로 이동해서 정리할게요" : "플랜에 제안 막대 1개");
    await sleep(reduced() ? 100 : 520);
    await closeCmd();
    if (kind === "quiz") await app.board.quizDrop();
    else if (kind === "arrange") await app.board.arrange();
    else app.go("calendar:plan");
    app.log(label);
  }
  /** Closes and gives focus back to what had it when the palette opened (WCAG 2.4.3), else to the views. A chosen
   *  row's action runs after this, so a view or dialog it opens takes focus from there. */
  async function closeCmd() {
    if (!cmd) return;
    const { wrap, back } = cmd; cmd = null;
    if (back?.isConnected && !back.closest("[inert]")) back.focus({ preventScroll: true }); else must("#views").focus({ preventScroll: true });
    await done(anim($(".cmdk", wrap), [{ opacity: 1 }, { opacity: 0, transform: "scale(.98)" }], { dur: 140 }));
    wrap.remove();
  }

  // ---------------- agent panel (⌘J) ----------------
  function panelHTML() {
    const m = app.m(), q = m.needs;
    if (app.live()) return livePanelHTML(m);
    const logs = [...app.logs.map(l => ({ ...l, turn: null as number | null, undone: false })), ...m.activity];
    return `<div class="ap-head"><span class="orb" aria-hidden="true"></span><b style="font-size:15px">에이전트</b><span class="t-cap muted">이름 없는 에이전트 · 제안만 해요</span><span style="flex:1"></span><button class="btn btn-ghost btn-xs" type="button" data-conn data-lms-connections title="LMS · 세션 · 권한 · 사용량">${icon("link")}연결</button><button class="ibtn" type="button" id="ap-close" aria-label="닫기">${icon("x")}</button></div>
      <div class="ap-body">
        <section class="ap-sec"><h4>지금</h4><div id="ap-now"><span class="think"><span class="orb" aria-hidden="true"></span><span class="lbl">${m.run.handoff.phase === "verifying" ? "로그인 확인 중" : m.loading ? `${esc(m.mascot.word)} · 07:30 수집 진행 중` : `${esc(m.mascot.word)} · 다음 수집 내일 07:30`}</span></span></div></section>
        <section class="ap-sec"><h4>필요해요 <span class="t-num" style="color:var(--ink)" data-lms-count="needs">${esc(m.needsCount.badge)}</span></h4>${q.length ? q.map((x, i) => `<div class="ap-q"><span class="rank ${i === 0 ? "top" : ""}">${i + 1}</span><div><b>${esc(x.title)}</b><small>${esc(x.chip)}${i === 0 ? " · 맨 위에 떠 있어요" : ""}</small></div><button class="btn btn-ghost btn-xs" type="button" data-q="${i}">${esc(x.primary)}</button></div>`).join("") : `<p class="t-cap muted" style="margin:0">기다리는 게 없어요</p>`}</section>
        <section class="ap-sec"><h4>수집 · run ${esc(m.run.id)}</h4><div class="fl-mini">${m.courses.map(c => `<div><span class="sw sw-${c.swatch}"></span>${esc(c.name)}<span class="tag ${c.tone}">${icon(c.status === "collected" ? "check" : c.status === "awaiting-auth" ? "lock" : c.status === "failed" ? "x" : "clock")}${c.statusWord}</span></div>`).join("")}</div></section>
        <section class="ap-sec"><h4>활동 · 실행 단위로 되돌릴 수 있어요</h4><div class="act-log" id="act-log">${logs.map(l => `<div class="act"><span class="orb"></span><span>${esc(l.text)}${l.undone ? " · 되돌림" : ""}<br><span class="t">${esc(l.time)}</span></span>${l.turn !== null && !l.undone && m.undo?.turn === l.turn ? `<button class="btn btn-ghost btn-xs" type="button" data-undo-turn="${l.turn}" aria-label="이 실행 되돌리기">${icon("undo")}</button>` : "<span></span>"}</div>`).join("")}</div></section>
        <section class="ap-sec"><h4>권한</h4><div class="tool-map">${m.tools.map(t => `<span class="tool ${t.allowed ? "" : "none"}">${icon(t.allowed ? "check" : "lock")}${esc(t.name)}<span class="sub">${esc(t.detail)}</span></span>`).join("")}</div>
          <p class="t-cap muted" style="margin:8px 0 0">과제 제출은 잠겨 있어요 · 초안까지만 에이전트, 제출은 학생</p></section>
        <section class="ap-sec"><h4>자동 규칙</h4><div class="rule"><span class="andor">만약</span><span class="token">공지 본문</span>에<span class="token">휴강</span><span class="andor">이면</span><span class="token">캘린더 휴강 표시</span><span class="token">오늘에 알림</span></div></section>
        <section class="ap-sec"><h4>사용량 · 이번 달</h4><div class="meter">${m.usage.parts.map((p, i) => `<i class="${i ? "b" : "a"}" style="width:${p.fraction * 100}%"></i>`).join("")}</div><div class="meter-row"><span class="t-num">${m.usage.spent} / ${m.usage.limit.replace("US$", "")}</span><span>${m.usage.parts.map(p => `${p.label} ${p.amount}`).join(" · ")}</span></div></section>
        <section class="ap-sec"><h4>수집 시연 · 저장소에서 다시 읽은 결과</h4><div id="ap-readback"></div></section>
      </div>
      <div class="ap-foot"><span class="ci-chip" style="margin-bottom:8px"><span class="ci-dots"><b></b><b></b><b class="run"></b></span>근거 범위 · 경제학 기초 3건</span>
        <form class="composer" id="ap-comp"><textarea rows="2" placeholder="후속 질문 · 예) 퀴즈 3에서 계산 문제만 뽑아 줘" aria-label="에이전트에게 후속 질문"></textarea><div class="bar"><span class="t-cap muted">↵ 보내기 · 실행 전 미리보기</span><span class="grow"></span><button class="send" type="submit" aria-label="보내기">${icon("send")}</button></div></form></div>`;
  }
  /** Live ⌘J: the real account state and needs; every area without a source says what is missing. */
  function livePanelHTML(m: ViewModel) {
    const q = m.needs, logs = [...app.logs.map(l => ({ ...l, turn: null as number | null, undone: false })), ...m.activity];
    const note = (t: string) => `<p class="t-cap muted" style="margin:0">${esc(t)}</p>`;
    return `<div class="ap-head"><span class="orb" aria-hidden="true"></span><b style="font-size:15px">에이전트</b><span class="t-cap muted">${esc(m.demoLabel)}</span><span style="flex:1"></span><button class="btn btn-ghost btn-xs" type="button" data-conn data-lms-connections title="학생 계정 · 연결 → 설정">${icon("link")}연결</button><button class="ibtn" type="button" id="ap-close" aria-label="닫기">${icon("x")}</button></div>
      <div class="ap-body">
        <section class="ap-sec"><h4>지금</h4><div id="ap-now"><span class="think"><span class="orb" aria-hidden="true"></span><span class="lbl">${esc(m.mascot.word)}</span></span>${note(m.run.summary)}</div></section>
        <section class="ap-sec"><h4>필요해요 <span class="t-num" style="color:var(--ink)" data-lms-count="needs">${esc(m.needsCount.badge)}</span></h4>${q.length ? q.map((x, i) => `<div class="ap-q"><span class="rank ${i === 0 ? "top" : ""}">${i + 1}</span><div><b>${esc(x.title)}</b><small>${esc(x.chip)} · ${esc(x.meta)}</small></div><button class="btn btn-ghost btn-xs" type="button" data-q="${i}">${esc(x.primary)}</button></div>`).join("") : note(m.availability.needs.reason || "지금 학생이 할 일은 없어요")}</section>
        <section class="ap-sec"><h4>수집 · ${esc(m.run.verdict)}${hasRound(m.run) ? ` <span class="t-num" style="color:var(--ink)">${esc(m.run.ratio)}</span>` : ""}</h4>${m.courses.length ? `<div class="fl-mini">${m.courses.map(c => `<div title="${esc(c.caption)}"><span class="sw sw-${c.swatch}"></span>${esc(c.name)}<span class="tag ${c.tone}">${icon(STATUS_ICON[c.status])}${esc(c.statusWord)}</span></div>`).join("")}</div>` : ""}${note(app.reason("courses") || app.reason("run"))}</section>
        <section class="ap-sec"><h4>활동</h4>${logs.length ? `<div class="act-log" id="act-log">${logs.map(l => `<div class="act"><span class="orb"></span><span>${esc(l.text)}${l.undone ? " · 되돌림" : ""}<br><span class="t">${esc(l.time)}</span></span><span></span></div>`).join("")}</div>` : note("이 브라우저에서 한 일이 아직 없어요")}</section>
        <section class="ap-sec"><h4>에이전트 · 권한</h4>${note(app.reason("agent"))}<p class="t-cap muted" style="margin:8px 0 0">과제 제출은 잠겨 있어요 · 초안까지만 에이전트, 제출은 학생</p></section>
        <section class="ap-sec"><h4>사용량</h4>${note(app.reason("usage"))}</section>
      </div>
      <div class="ap-foot"><form class="composer" id="ap-comp"><textarea rows="2" placeholder="에이전트에게 묻기 · 아직 연결 전이에요" aria-label="에이전트에게 후속 질문"></textarea><div class="bar"><span class="t-cap muted">↵ 보내기 · 연결 전이라 실행하지 않아요</span><span class="grow"></span><button class="send" type="submit" aria-label="보내기">${icon("send")}</button></div></form></div>`;
  }
  function openPanel(on?: boolean) {
    const p = must("#apanel"), open = on ?? !p.classList.contains("open");
    if (open) { p.innerHTML = panelHTML(); wirePanel(); const rb = $("#ap-readback", p); if (rb) ctx.ui.renderReadback(rb); }
    p.classList.toggle("open", open); p.setAttribute("aria-hidden", String(!open));
    if (open) setTimeout(() => $("#ap-close")?.focus({ preventScroll: true }), 50);
  }
  function wirePanel() {
    const p = must("#apanel");
    must("#ap-close", p).onclick = () => openPanel(false);
    $$<HTMLButtonElement>("[data-q]", p).forEach(b => (b.onclick = () => { openPanel(false); const n = app.m().needs[Number(b.dataset.q)]; if (n) app.follow(n.target, b); }));
    must("#ap-comp", p).onsubmit = e => { e.preventDefault(); const t = must<HTMLTextAreaElement>("textarea", p).value.trim(); if (!t) return; openPanel(false); openCmd(t); };
    $$<HTMLButtonElement>("[data-undo-turn]", p).forEach(b => (b.onclick = () => {
      if (ctx.actions.agent.undo(Number(b.dataset.undoTurn))) toast(`${icon("undo")}되돌렸어요 · 실행 단위로 한 번에`);
      openPanel(true);
    }));
  }
  life.on(root(), "click", (e: Event) => {
    if (closest(e, "[data-apanel]")) { e.preventDefault(); openPanel(); }
    const c = closest(e, "[data-cmdk]"); if (c) { e.preventDefault(); openCmd("", c); }
  });
  must("#need-pill").onclick = () => { app.go("today"); setTimeout(() => { const n = $("#needs"); if (n && !reduced()) n.animate([{ transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(0)" }], { duration: 220 }); }, 300); };
  // 연결 (main's Connections dialog, docked into this option through OptionUI.connectionsEntry): the sidebar account,
  // the agent panel head, the 과목 header and ⌘K '연결' all open it.
  life.on(root(), "click", (e: Event) => { if (closest(e, "[data-conn]")) { e.preventDefault(); ctx.ui.openConnections(); } });

  // ---------------- mascot (one per screen, beside a status word; docs/design/ui/v3/mascot/README.md) ----------------
  // Desktop: a sticker on the agent pill on every view, or the quiet 오늘 끝 state when nothing is new or needed.
  // Phone: the 오늘 identity band beside its own word tag; the other phone views have no room for it, so none there.
  const mascot = mascotEl(ctx.model.mascot, 96, { className: "a-mascot" });
  const phoneQ = matchMedia("(max-width: 760px)");
  function placeMascot() {
    const m = app.m(), slot = (k: string) => $<HTMLElement>(`[data-mascot-slot="${k}"]`);
    const today = app.view === "today";
    const host = (today ? slot("empty") : null) ?? (phoneQ.matches ? (today ? slot("ident") : null) : slot("pill"));
    for (const w of $$("[data-mascot-word]")) {
      w.textContent = m.mascot.word;
      if (w.classList.contains("tag")) w.className = "tag " + WORD_TONE[m.mascot.pose];
    }
    if (!host) mascot.remove();
    else if (mascot.parentElement !== host) host.prepend(mascot);
    setMascot(mascot, m.mascot);
  }
  life.on(phoneQ, "change", placeMascot);
  app.mascot = { place: placeMascot };

  // ---------------- keyboard ----------------
  let gPending = 0;
  life.on(window, "keydown", (e: KeyboardEvent) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("dialog, .lms-switcher")) return;
    const typing = !!t?.closest("input, textarea, select, [contenteditable='true']");
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (cmd) void closeCmd(); else openCmd("", null, true); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); openPanel(); return; }
    if (e.key === "Escape" && $("#apanel")?.classList.contains("open")) { openPanel(false); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "/" && !cmd) { e.preventDefault(); openCmd("", null, true); return; }
    const k = e.key.toLowerCase();
    if (k === "g") { gPending = Date.now(); return; }
    if (Date.now() - gPending < 900) {
      const to = ({ t: "today", b: "board", n: "notes", c: "calendar", k: "courses", s: "settings" } as Record<string, string>)[k];
      if (to) { e.preventDefault(); e.stopImmediatePropagation(); gPending = 0; app.go(to); }
    }
  }, true);

  // ---------------- 과목 ----------------
  app.courses = {
    onShow() { renderCourses(); },
    onChange(_m, c) { if (app.view === "courses" && c.scopes.some(s => ["run", "review", "materials", "inbox"].includes(s))) renderCourses(false); },
  };
  function renderCourses(animateCards = true) {
    const w = must("#courses-wrap"), m = app.m();
    const pipeOf = (c: (typeof m.courses)[number]) => c.stages.map(s => s === "done" ? "d" : s === "fail" ? "x" : s === "wait" ? "w" : s === "run" ? "run" : "");
    const live = app.live(), av = m.availability.courses, known = av.state === "ok" || av.state === "empty";
    // Live: the timetable's own fields only; a blank field says 모름 instead of borrowing a value.
    const val = (v: string) => live && !v ? "모름" : v;
    const head = live
      ? `<span class="t-section">과목</span><span class="cnt t-num">${known ? m.courses.length : "모름"}</span><span class="t-cap muted">학생 계정 시간표 · ${esc(m.run.verdict)}</span>`
      : `<span class="t-section">과목</span><span class="cnt t-num">${m.courses.length}</span><span class="t-cap muted">2026-2학기 · ${esc(m.run.label)} 기준</span>`;
    const grid = live && av.state !== "ok"
      // the course count is 모름 here (never 0); the button is the need's own words and goes where the need goes (an
      // account need opens the connection gate in place, a retry need 설정); without a need, 설정's account panel
      ? `<div class="a-unavail"><span class="tag ${av.state === "loading" ? "run" : "line"}">${av.state === "loading" ? "확인 중" : av.state === "empty" ? "비어 있음" : "시간표 모름"}</span><p>${esc(av.reason)}</p>${m.needs[0]
        ? `<button class="btn btn-ghost btn-sm" type="button" data-course-need>${icon(m.needs[0].target.kind === "connect" ? "link" : "gear")}${esc(m.needs[0].primary)}</button>`
        : `<button class="btn btn-ghost btn-sm" type="button" data-go-to="settings">${icon("gear")}설정에서 학생 계정 보기</button>`}</div>`
      : `<div class="kgrid">${m.courses.map(c => `<a class="course-card card${live ? " a-live" : ""}" href="#courses" data-k="${c.id}"><div class="k-top"><span class="k-sw sw-${c.swatch}">${esc(c.glyph)}</span><span class="sp"></span><span class="tag ${c.tone}">${icon(c.status === "collected" ? "check" : c.status === "awaiting-auth" ? "lock" : c.status === "failed" ? "x" : "clock")}${c.statusWord}</span></div>
          <h3>${esc(c.name)}</h3><div class="meta"><span>수업</span><span>${live ? esc([val(c.schedule), c.room].filter(Boolean).join(" · ")) : `${esc(c.schedule)} · ${esc(c.room)}`}</span><span>다음</span><span>${esc(val(c.next))}</span><span>마감</span><span>${esc(val(c.due))}</span>${live ? `<span>수집</span><span>${esc(captionDetail(c))}</span>` : ""}</div>
          <span class="newn t-num">${c.newCount === null ? "??" : String(c.newCount).padStart(2, "0")}</span>
          <div class="k-foot"><span class="pipe4l">${pipeOf(c).map(p => `<i class="${p}"></i>`).join("")}</span><span>로그인 · 목록 · 본문 · 요약</span><span class="sp"></span><span>${c.newCount === null ? "모름" : "새 " + c.newCount}</span></div></a>`).join("")}</div>${live && app.reason("classes") ? `<p class="t-cap muted a-why">${esc(app.reason("classes"))}</p>` : ""}`;
    w.innerHTML = `<div class="sec-h" style="margin-top:28px">${head}<span class="sp"></span><button class="btn btn-ghost btn-sm" type="button" data-conn data-lms-connections title="${live ? "학생 계정 · 연결 → 설정" : "LMS · 세션 · 권한 · 사용량"}">${icon("link")}연결</button></div>
      ${grid}
      ${live ? "" : `<div class="sec-h" style="margin-top:44px"><span class="t-section">경제학 기초 · 13주차 영상</span><span class="t-cap muted">전사 52:10 · 핵심 구간 6 · 영상 확보 → 음성 → 전사 6/6 → 핵심 구간 → 공지 대조</span></div>
      <div class="seg-row">${m.segments.map((s, i) => `<div class="kseg"><span class="tc t-num">▶ ${esc(s.timecode)}</span><b>${esc(s.title)}</b><span class="why"><span class="drv"><i></i>파생</span> ${esc(s.why)}</span><div class="acts"><button class="btn btn-ghost btn-xs" type="button" data-seg-src="${i}">${icon("eye")}원문</button><button class="btn btn-ghost btn-xs" type="button" data-go-to="board">${icon("board")}보드에</button><button class="btn btn-ghost btn-xs" type="button" data-go-to="notes:lec13">${icon("note")}노트에</button></div></div>`).join("")}</div>`}
      <div class="sec-h" style="margin-top:28px"><span class="t-cap muted">과제는 ‘초안 만들기’와 ‘LMS에서 제출하기 ↗’만 있어요 · 제출은 학생이 직접</span></div>
      <div class="sec-h" style="margin-top:40px"><span class="t-section">내 자료</span><span class="cnt t-num">${m.materials.length}</span><span class="t-cap muted">직접 붙여넣은 공지·강의노트 · 이 브라우저에만 저장</span><span class="sp"></span><button class="btn btn-ghost btn-sm" type="button" data-mat-lib>${icon("file")}자료함</button><button class="btn btn-sm" type="button" data-mat-add>${icon("plus")}자료 추가</button></div>
      <div class="mat-row">${m.materials.length ? m.materials.slice(0, 6).map(x => `<button class="mat-card card" type="button" data-mat="${esc(x.id)}"><b>${esc(x.material.title)}</b><small>${esc(x.material.course)} · 날짜 ${x.analysis.dates.length}${x.analysis.dates.some(d => d.needsReview) ? " · 확인 필요" : ""} · ${x.published ? `읽음 ${x.read.length}/${x.analysis.units.length}` : "복습 초안"}</small></button>`).join("") : `<p class="t-cap muted" style="margin:0">아직 없어요. 공지나 강의노트를 붙여넣으면 날짜 후보와 읽기 단위를 만들어 드려요.</p>`}</div>
      <div class="sec-h" style="margin-top:40px">${live ? `<span class="t-section">수집</span><span class="t-cap muted">${hasRound(m.run) ? "학생 계정에 저장된 마지막 수집 기록" : "학생 계정의 수집 상태"}</span>` : `<span class="t-section">수집 시연</span><span class="t-cap muted">합성 계정으로 수집·전사·게시를 실행하고 저장소에서 다시 읽은 결과</span>`}</div>
      ${live ? liveRunHTML(m) : `<div class="card readback-card" id="courses-readback"></div>`}`;
    if (lectures) { lectures.setCourses(m.courses); w.append(lectures.panel); }
    if (lectures) $$<HTMLAnchorElement>(".course-card[data-k]", w).forEach(card => {
      card.onclick = event => { event.preventDefault(); event.stopPropagation(); lectures.setCourses(m.courses, card.dataset.k);
        lectures.panel.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); };
    });
    if (!live) ctx.ui.renderReadback(must("#courses-readback", w));
    $$<HTMLButtonElement>("[data-seg-src]", w).forEach(b => (b.onclick = () => { const s = m.segments[Number(b.dataset.segSrc)]; if (s) ctx.actions.openSource({ sourceId: s.sourceId }); }));
    $$<HTMLButtonElement>("[data-go-to]", w).forEach(b => (b.onclick = () => app.go(b.dataset.goTo ?? "today")));
    const courseNeed = $<HTMLButtonElement>("[data-course-need]", w);
    if (courseNeed) courseNeed.onclick = () => { const n = app.m().needs[0]; if (n) app.follow(n.target, courseNeed); };
    $$<HTMLButtonElement>("[data-mat]", w).forEach(b => (b.onclick = () => ctx.actions.materials.open(b.dataset.mat ?? "")));
    if (animateCards && !reduced()) $$(".course-card", w).forEach((c, i) => anim(c, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: i * 40 }));
  }

  /** Live 수집: the stored round as the account panel words it (verdict, measured n/t, per course), or the collection
   *  state without one; core's run fields only. (Core's live readback says no record exists, which a round contradicts.) */
  function liveRunHTML(m: ViewModel) {
    const r = m.run, round = hasRound(r), tone = r.phase === "complete" ? "ok" : r.phase === "failed" ? "fail" : "line";
    const list = round && m.courses.length ? `<ul class="a-run-list">${m.courses.map(c => `<li><span class="sw sw-${c.swatch}"></span><b>${esc(c.name)}</b><span class="tag ${c.tone}">${icon(STATUS_ICON[c.status])}${esc(c.statusWord)}</span><span class="t-cap">${esc(captionDetail(c))}</span></li>`).join("")}</ul>` : "";
    return `<div class="card a-run"><div class="a-run-h"><span class="tag ${tone}">${esc(r.verdict)}</span>${round ? `<b class="t-num a-run-n">${esc(r.ratio)}</b><span class="t-cap muted">${esc(roundParts(r).join(" · "))}</span>` : ""}</div>
      <p class="a-run-sum">${esc(r.summary)}</p>${list}<p class="t-cap muted a-run-why">${esc(app.reason("run"))}</p></div>`;
  }

  app.shell = { openCmd, openPanel };
  return {
    show, paintChrome, moveInd,
    onChange() { paintChrome(); if (cmd && !cmd.wrap.isConnected) cmd = null; if ($("#apanel")?.classList.contains("open")) { const scroll = $(".ap-body")?.scrollTop ?? 0; openPanel(true); const b = $(".ap-body"); if (b) b.scrollTop = scroll; } },
  };
}
