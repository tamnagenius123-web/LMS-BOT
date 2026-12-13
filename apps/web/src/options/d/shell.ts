// Option D shell: sidebar (rail on the board), top bar with the agent's think pill, the phone tab bar,
// ⌘K command bar with a run preview, ⌘J agent panel, the login hand-off sheet and the route switch.
// Ported from trial D index.html + js/boot.js + js/more.js; every state read is ctx.model, every change ctx.actions.
import { mascotEl, setMascot } from "../../core/mascot.js";
import type { Change, MascotPose, ViewId, ViewModel } from "../../core/types.js";
import type { AppD } from "./app.js";
import { studentInboxBadge, studentInboxLabel } from "../../live/inbox.js";
import {
  $, $$, anim, cc, closest, done, E, esc, h, icon, liveCourseCount, measuredRatio, must, orb, reduced, reel, SUN, stChip, toast, toHours,
} from "./kit.js";

/** The school-session line under the account (and in the panel's 연결 row), worded from core's run.session: '유효'
 *  only after a fresh collection; collecting, a hand-off being checked or a silent school server stay open.
 *  Live: the student account as core states it ('연결 전' before any connection, never '세션 만료'). */
function session(m: ViewModel): { line: string; dot: "ok" | "need" | "open" } {
  if (m.source === "live") {
    // expired because a stored round waits for the school login: say that, not the round's verdict (일부 수집)
    const st = m.run.session.state;
    const word = st === "valid" ? "연결됨" : st === "checking" ? "확인 중"
      : st === "expired" && m.run.counts["awaiting-auth"] ? "로그인 확인 필요" : m.run.verdict;
    // the row's bold line already says 내 학생 계정, so the small line is the state alone (a long one never runs into ›)
    return { line: word, dot: st === "valid" ? "ok" : st === "expired" ? "need" : "open" };
  }
  switch (m.run.session.state) {
    case "valid": return { line: "연결 · 세션 유효", dot: "ok" };
    case "expired": return { line: "연결 · LMS 세션 만료", dot: "need" };
    case "checking": return { line: m.run.handoff.phase === "verifying" ? "연결 · 세션 확인 중" : "연결 · 수집 중 · 세션 확인 전", dot: "open" };
    case "unknown": return { line: m.run.phase === "failed" || m.run.stale ? "연결 · 학교 서버 응답 없음" : "연결 · 세션 모름", dot: "open" };
  }
}
/** The agent's status chip beside the mascot, in D's status-pill colours (the needs-you orange stays on its three selectors). */
const MS_CHIP: Record<MascotPose, string> = { "waiting-you": "st-auth", reading: "st-run", done: "st-ok", sleepy: "st-ok", oops: "st-fail", "idle-wave": "st-wait" };
/** Generic think-pill words; anything else (e.g. '연습문제 3장 제안') is the last agent turn and is left alone. */
const IDLE = new Set(["에이전트 · 대기", "에이전트 · 수집 중", "에이전트 · 확인 중", "에이전트 · 아직 연결 전"]);
/** Live: the agent is not connected yet ('아직', so a connected student never reads it as the account being
 *  unconnected), and 'loading' there means the account is being checked, not a collection. */
const idleThink = (m: ViewModel) => m.source === "live" ? (m.loading ? "에이전트 · 확인 중" : "에이전트 · 아직 연결 전")
  : m.loading || m.run.phase === "collecting" ? "에이전트 · 수집 중" : "에이전트 · 대기";
/** The needs count as core states it (ViewModel.needsCount): '확인 중' while the queue is read and '—' for a live 0
 *  are neutral, never the needs-you orange; only `clear` (preview, nothing waits) hides the pill. */
const needsState = (m: ViewModel) => m.needsCount.n === null ? "loading" : m.needsCount.n > 0 ? "count" : m.needsCount.clear ? "clear" : "unknown";
const needBadge = (m: ViewModel) => `<span class="need-badge" data-state="${needsState(m)}" data-lms-count="needs">${esc(m.needsCount.badge)}</span>`;

const NAV: [ViewId, string, string, string][] = [
  ["today", "오늘", "home", "G T"], ["board", "보드", "board", "G B"], ["notes", "노트", "note", "G N"],
  ["calendar", "캘린더", "cal", "G C"], ["courses", "과목", "grad", "G K"], ["settings", "설정", "gear", "G S"],
];
const TAB_ICON: Record<ViewId, string> = {
  today: '<path d="M4 13.5 6.4 6a2 2 0 0 1 1.9-1.4h7.4A2 2 0 0 1 17.6 6l2.4 7.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><path d="M4 13.5h4.5l1.3 2.2h4.4l1.3-2.2H20"/>',
  board: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><rect x="6.5" y="7.5" width="5" height="4" rx="1"/><path d="M14 9h3.5M14 12.5h3.5M6.5 15.5h11"/>',
  notes: '<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M14.5 3.5v4h4M8.5 12h7M8.5 15.5h5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4M8 13.5h2M14 13.5h2M8 16.5h2"/>',
  courses: '<path d="M3 9.5 12 5l9 4.5-9 4.5z"/><path d="M7 11.5v4.2c1.4 1.3 3 1.9 5 1.9s3.6-.6 5-1.9v-4.2M21 9.5v5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2 18 18M6 18l1.8-1.8M16.2 7.8 18 6"/>',
};
const navIcon = (v: ViewId, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${TAB_ICON[v]}</svg>`;

/** `live`: the normal URL (DP03.2). The account row then names the student's own account, never the story's student.
 *  DP03.3: the side nav and the phone tab bar both carry data-lms-region="nav" (core uses the one that shows). */
export function shellHTML(live: boolean): string {
  return `<div class="app" id="d-app">
  <aside class="side" id="d-side" aria-label="사이드바">
    <div class="side-top">
      <button type="button" class="brand" data-go="today" aria-label="LMS-BOT · 오늘로"><span class="mark">${orb()}</span><b>LMS-BOT</b></button>
      <button type="button" class="btn quiet sm icon rail-toggle" id="d-rail" aria-label="사이드바 접기 ([)" title="사이드바 접기 [">${icon("rail")}</button>
    </div>
    <button type="button" class="search" id="d-open-cmd" aria-label="검색·명령 열기 (⌘K)">${icon("search")}<span>검색·명령</span><kbd>⌘K</kbd></button>
    <nav class="nav" id="d-nav" aria-label="목적지" data-lms-region="nav">
      <span class="ind" aria-hidden="true"></span>
      ${NAV.map(([v, l, , k]) => `<a href="#${v}" data-go="${v}">${navIcon(v)}<span class="lbl">${l}</span>${v === "today" ? '<span class="cnt" id="d-nav-count"></span>' : `<kbd class="hk">${k}</kbd>`}</a>`).join("")}
    </nav>
    <h6>고정</h6>
    <div class="pins" id="d-pins"></div>
    <h6>내 자료</h6>
    <div class="pins">
      <button type="button" class="pin-b" data-mat-add>${icon("plus", "s")}<span>자료 추가</span></button>
      <button type="button" class="pin-b" data-mat-lib>${icon("file", "s")}<span>자료함</span><span class="pin-n num" id="d-mat-n"></span></button>
    </div>
    <div class="grow"></div>
    <button type="button" class="needs-pill" id="d-needs-pill" aria-label="필요해요 대기열 열기"><span class="need-badge dot" aria-hidden="true"></span><span>필요해요</span><span class="need-badge" id="needsCount" data-lms-count="needs"></span></button>
    <button type="button" class="acct" id="d-acct" data-lms-connections ${live ? 'title="설정 · 학생 계정"' : 'aria-haspopup="dialog" aria-controls="lms-connections-dialog" title="연결 · LMS 세션 · 경로"'}>
      <span class="av">${live ? "나" : "하"}<span class="sdot" id="d-sess"></span></span>
      <span class="acct-t"><b>${live ? "내 학생 계정" : "하린 · 경제학과"}</b><small id="d-acct-s"></small></span>
      <span class="acct-go" aria-hidden="true">${icon("chev", "s")}</span>
    </button>
  </aside>
  <div class="main" id="d-main">
    <header class="top" id="d-top">
      <button type="button" class="btn quiet sm icon mob-only" data-go="today" aria-label="오늘">${orb()}</button>
      <div class="crumb"><span id="d-crumb-t">오늘</span><span class="muted" id="d-crumb-s"></span></div>
      <span class="demo-chip" id="d-demo"></span>
      <span class="sp"></span>
      <span class="next-chip" id="d-next" title="다음 수업"></span>
      <span class="ms-top" id="d-ms-top" hidden><span class="ms-img"></span><span class="ms-txt"><span class="sr">에이전트 상태</span><b class="chip ms-word"></b></span></span>
      <button type="button" class="think" id="d-think" data-lms-connections-via aria-label="에이전트 패널 열기 (⌘J)">${orb()}<span class="lbl" id="d-think-l">에이전트 · 대기</span><span class="el num" id="d-think-el" hidden></span></button>
      <button type="button" class="btn quiet sm icon mob-only" id="d-open-cmd-m" aria-label="검색">${icon("search")}</button>
      <button type="button" class="btn quiet sm icon" id="d-theme" aria-label="테마 전환"></button>
    </header>
    <div class="vt-main" id="d-views" tabindex="-1">
      ${NAV.map(([v]) => `<section class="view" data-view="${v}" id="dv-${v}" hidden></section>`).join("")}
    </div>
  </div>
</div>
<nav class="tabbar" id="d-tabbar" aria-label="탭" data-lms-region="nav">
  ${NAV.map(([v, l]) => `<a href="#${v}" data-go="${v}">${navIcon(v, "l")}${l}</a>`).join("")}
</nav>
<div class="cmd-scrim" id="d-cmd" hidden>
  <div class="cmd" role="dialog" aria-modal="true" aria-label="검색·명령">
    <div class="cmd-in">${icon("search", "l")}<input id="d-cmd-input" placeholder="무엇이든 물어보세요, / 로 기능" autocomplete="off" spellcheck="false" aria-label="검색어 또는 에이전트에게 할 말"><kbd>Esc</kbd></div>
    <div class="cmd-preview" id="d-cmd-preview" hidden></div>
    <div class="cmd-list" id="d-cmd-list" role="listbox" aria-label="명령"></div>
    <div class="cmd-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 이동</span><span><kbd>↵</kbd> 실행</span><span><kbd>⌘J</kbd> 에이전트 패널</span><span class="sp"></span><span class="muted">에이전트는 제출하지 않아요 · 초안까지만</span></div>
  </div>
</div>
<aside class="panel" id="d-panel" aria-label="에이전트 패널" hidden></aside>
<div class="sheet-scrim" id="d-sheet" hidden></div>
<div class="toasts" id="d-toasts" aria-live="polite"></div>
<div class="drop-curtain" id="d-curtain" hidden></div>`;
}

interface CmdRow { g: string; ic: string; label: string; sub?: string; keys?: string[]; agent?: "board-quiz" | "board-arrange" | "note-summary" | "free"; run: () => void }

export interface Shell { show(view: ViewId, sub: string | null, instant: boolean): void; paint(): void; change(m: ViewModel, c: Change): void; moveInd(): void }

export function initShell(app: AppD): Shell {
  const { ctx, life } = app;
  const appEl = must("#d-app");

  // ---------- chrome ----------
  function nextClass(m: ViewModel) {
    const now = toHours(m.clock.time);
    return m.classes.find(c => c.state !== "cancelled" && c.start > now) ?? null;
  }
  /** Live: the nearest timetable meeting by weekday (period wording only, never a clock time). */
  function nextMeeting(m: ViewModel) {
    const today = m.clock.dayIndex;
    let best: { c: ViewModel["courses"][number]; d: number } | null = null;
    for (const c of m.courses) for (const mt of c.meetings) {
      const d = (mt.day - today + 7) % 7;
      if (!best || d < best.d) best = { c, d };
    }
    return best;
  }
  function paint() {
    const m = app.m();
    const cnt = must("#d-nav-count"); cnt.textContent = m.source === "live" ? studentInboxBadge(m) : m.inbox.length ? String(m.inbox.length) : ""; cnt.hidden = !cnt.textContent;
    if (m.source === "live") cnt.title = studentInboxLabel(m);
    // core's count, never needs.length: hidden only when nothing is known to wait (preview, empty queue)
    const pill = must("#d-needs-pill"), count = m.needsCount;
    must("#needsCount").textContent = count.badge;
    pill.hidden = count.clear;
    pill.dataset.state = needsState(m);
    if (m.source === "live") { pill.title = count.phrase; pill.setAttribute("aria-label", `${count.phrase} · 대기열 열기`); }
    const ss = session(m);
    must("#d-sess").className = ss.dot === "need" ? "sdot need-badge" : ss.dot === "open" ? "sdot open" : "sdot";
    must("#d-acct-s").textContent = ss.line;
    must("#d-acct").setAttribute("aria-label", m.source === "live" ? `내 학생 계정 · ${ss.line} · 설정 열기` : `${ss.line} · 연결 열기`);
    const tl = $("#d-think-l");
    if (tl && !must("#d-think").classList.contains("working") && IDLE.has(tl.textContent ?? "")) tl.textContent = idleThink(m);
    must("#d-demo").textContent = m.demoLabel;
    const lec = m.notes.pages[m.notes.defaultId];
    const lecCourse = lec ? m.courses.find(c => c.id === lec.courseId) : undefined;
    must("#d-pins").innerHTML = `<a href="#board" data-go="board"><span class="sw c-mint"></span><span>${esc(m.board.title)}</span></a>`
      + (lec ? `<a href="#notes/${esc(lec.id)}" data-go="notes" data-sub="${esc(lec.id)}"><span class="sw ${cc(lecCourse)}"></span><span>${esc(lec.title)}</span></a>` : "");
    const mn = must("#d-mat-n"); mn.textContent = m.materials.length ? String(m.materials.length) : "";
    const nc = must("#d-next");
    if (m.source === "live") {
      const nm = nextMeeting(m);
      nc.hidden = !nm;
      if (nm) nc.innerHTML = `<span class="sw ${cc(nm.c)}"></span><span class="muted">다음 수업</span><b>${esc(nm.c.next)}</b> ${esc(nm.c.name)}`;
    } else {
      const nx = nextClass(m);
      nc.hidden = !nx;
      if (nx) { const c = app.course(nx.courseId); nc.innerHTML = `<span class="sw ${cc(c)}"></span><span class="muted">다음 수업</span><b class="num">${esc(nx.note.split(" · ")[0]?.split("–")[0] ?? "")}</b> ${esc(nx.title)}`; }
    }
    must("#d-theme").innerHTML = ctx.ui.theme() === "dark" ? icon("moon") : SUN;
    crumb();
    if (!$("#d-panel")?.hidden) renderPanel();
  }
  function crumb() {
    const m = app.m(), v = app.view ?? "today";
    const page = v === "notes" ? m.notes.pages[app.sub ?? m.notes.defaultId] : undefined;
    const c: Record<ViewId, [string, string]> = {
      today: ["오늘", `${m.clock.dateLabel} · ${m.clock.weekLabel}`],
      board: ["보드", `${m.board.title} · ${m.board.subtitle.replace(/^보드 · /, "")}`],
      notes: ["노트", page ? `${page.course.name} · ${page.title}` : app.sub?.startsWith("mat-") ? "내 자료" : "노트"],
      calendar: ["캘린더", app.sub === "plan" ? `플랜 · ${m.plan.range}` : m.week.label],
      courses: ["과목", m.source === "live" ? liveCourseCount(m) : `2학기 ${m.courses.length}과목`],
      settings: ["설정", m.source === "live" ? "학생 계정 · 화면" : "연결 · 화면 · 권한"],
    };
    must("#d-crumb-t").textContent = c[v][0]; must("#d-crumb-s").textContent = c[v][1];
  }
  function moveInd() {
    const ind = $<HTMLElement>("#d-nav .ind"), cur = $<HTMLElement>('#d-nav a[aria-current="page"]');
    if (!ind) return;
    ind.style.opacity = cur ? "1" : "0";
    if (cur) ind.style.transform = `translateY(${cur.offsetTop}px)`;
  }

  // ---------- the mascot: one per screen, beside the agent's status chip (docs/design/ui/v3/mascot/README.md) ----------
  // One image element, moved to the slot the screen has: 오늘's hero row (#d-ms-today, 64px, 40px on a phone), or on
  // the other views the top bar next to the agent pill (#d-ms-top, 28px, desktop only: on a phone the bar has no room
  // and those views show none). Its pose and chip word come from ctx.model.mascot; setMascot replays the one-time
  // entry only when the pose changes, and moving it between slots does not.
  let ms: HTMLImageElement | null = null;
  app.placeMascot = () => {
    const m = app.m(), today = app.view === "today", wide = innerWidth >= 720;
    const top = must("#d-ms-top");
    top.hidden = today || !wide;
    const slot = today ? $<HTMLElement>("#d-ms-today") : wide ? top : null;
    if (!slot) { ms?.remove(); return; }
    if (!ms) ms = mascotEl(m.mascot, 64, { className: "d-ms" }); else setMascot(ms, m.mascot);
    const holder = must(".ms-img", slot), word = must(".ms-word", slot);
    if (ms.parentElement !== holder) holder.replaceChildren(ms);
    if (word.textContent !== m.mascot.word) word.textContent = m.mascot.word;
    word.className = `chip ms-word ${MS_CHIP[m.mascot.pose]}`;
    slot.dataset.pose = m.mascot.pose;
  };
  let wideNow = innerWidth >= 720;
  life.on(window, "resize", () => { if ((innerWidth >= 720) !== wideNow) { wideNow = !wideNow; app.placeMascot(); } });

  // ---------- think pill (library .think) ----------
  let t0 = 0, timer = 0;
  app.think = (label, working) => {
    const pill = $("#d-think"), lbl = $("#d-think-l"), el = $("#d-think-el");
    if (!pill || !lbl || !el) return;
    if (lbl.textContent !== label && !reduced()) {
      const a = lbl.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-60%)", opacity: 0 }], { duration: 120, easing: E.in });
      a.onfinish = () => { lbl.textContent = label; lbl.animate([{ transform: "translateY(60%)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 180, easing: E.out }); };
    } else lbl.textContent = label;
    pill.classList.toggle("working", working);
    clearInterval(timer);
    if (working) {
      t0 = performance.now(); el.hidden = false; el.textContent = "0:00";
      timer = window.setInterval(() => { const s = Math.floor((performance.now() - t0) / 1000); el.textContent = `0:${String(s).padStart(2, "0")}`; }, 250);
    } else el.hidden = true;
  };
  life.add(() => clearInterval(timer));

  // ---------- route ----------
  function show(view: ViewId, sub: string | null, instant: boolean) {
    const sameView = view === app.view;
    const swap = () => {
      if (app.view && app.view !== view) app.views[app.view]?.hide?.();
      for (const [v] of NAV) must(`#dv-${v}`).hidden = v !== view;
      const mod = app.views[view], host = must(`#dv-${view}`);
      const first = !host.dataset.mounted;
      if (mod && first) { mod.mount(host); host.dataset.mounted = "1"; }
      app.view = view; app.sub = sub;
      document.body.dataset.view = view;
      appEl.classList.toggle("is-rail", view === "board" || railPinned);
      $$<HTMLAnchorElement>("#d-nav a[data-go], #d-tabbar a[data-go]").forEach(a => {
        if (a.dataset.go === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
      });
      crumb(); moveInd();
      if (!sameView) window.scrollTo(0, 0);
      mod?.show(sub, first);
      app.placeMascot();
    };
    if (sameView || instant || reduced() || typeof document.startViewTransition !== "function") swap();
    else document.startViewTransition(swap);
  }

  // ---------- global clicks ----------
  let railPinned = false;
  life.on(appEl.parentElement ?? document.body, "click", (e: MouseEvent) => {
    const go = closest<HTMLElement>(e, "[data-go]");
    if (go && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      const v = go.dataset.go as ViewId;
      app.go(v, go.dataset.sub ?? null);
      return;
    }
    if (closest(e, "[data-mat-add]")) { ctx.actions.materials.openAdd(); return; }
    if (closest(e, "[data-mat-lib]")) { ctx.actions.materials.open(""); return; }
    const src = closest<HTMLElement>(e, "[data-src]");
    if (src && !src.closest(".view[data-view='today']")) { app.openSource(src.dataset.src ?? ""); return; }
    const msrc = closest<HTMLElement>(e, "[data-mat-src]");
    if (msrc) { ctx.actions.openSource({ materialId: msrc.dataset.matSrc ?? "", start: Number(msrc.dataset.start), end: Number(msrc.dataset.end) }); return; }
  });
  life.on(must("#d-open-cmd"), "click", () => app.openCmd(must("#d-open-cmd"), false));
  life.on(must("#d-open-cmd-m"), "click", () => app.openCmd(must("#d-open-cmd-m"), false));
  life.on(must("#d-think"), "click", () => app.togglePanel());
  // 연결 (main's Connections dialog, docked into D through OptionUI.connectionsEntry): the account row in the sidebar,
  // the 연결 row at the top of the agent panel (the phone's way in: ⌘J / the agent eye), and ⌘K '연결'
  life.on(must("#d-acct"), "click", () => ctx.ui.openConnections());
  life.on(must("#d-needs-pill"), "click", () => app.togglePanel(true));
  life.on(must("#d-rail"), "click", () => { railPinned = !appEl.classList.contains("is-rail"); appEl.classList.toggle("is-rail", railPinned); });
  life.on(must("#d-theme"), "click", () => toggleTheme(must("#d-theme")));
  life.on(window, "scroll", () => must("#d-top").classList.toggle("scrolled", scrollY > 4), { passive: true });
  life.on(window, "resize", moveInd);

  // theme: circle reveal from the button (M10); the change itself goes through prefs
  function toggleTheme(btn: HTMLElement) {
    const before = ctx.ui.theme(), next = before === "dark" ? "light" : "dark";
    const apply = () => { ctx.actions.prefs.setTheme(next); must("#d-theme").innerHTML = ctx.ui.theme() === "dark" ? icon("moon") : SUN; };
    const after = () => { if (ctx.ui.theme() === before) toast("주소의 ?theme= 값이 이번 화면에서는 우선이에요"); };
    if (typeof document.startViewTransition !== "function" || reduced()) { apply(); after(); return; }
    const b = btn.getBoundingClientRect(), r = document.documentElement;
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    r.style.setProperty("--tx", x + "px"); r.style.setProperty("--ty", y + "px");
    r.style.setProperty("--tr", Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + "px");
    r.classList.add("theme-vt");
    const vt = document.startViewTransition(apply);
    void vt.finished.finally(() => { r.classList.remove("theme-vt"); after(); });
  }
  life.add(() => { const r = document.documentElement; r.classList.remove("theme-vt"); r.style.removeProperty("--tx"); r.style.removeProperty("--ty"); r.style.removeProperty("--tr"); });

  // ---------- keyboard: ⌘K, /, ⌘J, G-chords, [ ----------
  let chord = 0;
  life.on(document, "keydown", (e: KeyboardEvent) => {
    const t = e.target instanceof Element ? e.target : null;
    const typing = !!t?.closest("input, textarea, select, [contenteditable='true']");
    const mod = e.metaKey || e.ctrlKey;
    if (document.querySelector("dialog[open]")) return;
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); if (must("#d-cmd").hidden) app.openCmd(null, true); else closeCmd(); return; }
    if (mod && e.key.toLowerCase() === "j") { e.preventDefault(); app.togglePanel(); return; }
    if (e.key === "Escape") {
      if (!must("#d-cmd").hidden) { closeCmd(); return; }
      if (!must("#d-sheet").hidden) { closeSheet(); return; }
      if (!must("#d-panel").hidden) { app.togglePanel(false); return; }
    }
    if (typing || mod || e.altKey) return;
    if (e.key === "/" && app.view !== "notes") { e.preventDefault(); app.openCmd(null, true); return; }
    if (e.key === "[") { railPinned = !appEl.classList.contains("is-rail"); appEl.classList.toggle("is-rail", railPinned); return; }
    if (e.key.toLowerCase() === "g") { chord = performance.now(); return; }
    if (performance.now() - chord < 900) {
      const v = ({ t: "today", b: "board", n: "notes", c: "calendar", k: "courses", s: "settings" } as Record<string, ViewId>)[e.key.toLowerCase()];
      chord = 0;
      if (v) { e.preventDefault(); e.stopImmediatePropagation(); app.go(v); }
    }
  }, true);

  // ---------- ⌘K command bar (M7) ----------
  const PREVIEW = {
    "board-quiz": { touch: "보드에 연습문제 카드 3장 (제안)", cost: "약 US$0.02", scope: "퀴즈 3 공지 rev 1 + 13주차 전사 31:05", type: "퀴즈" },
    "board-arrange": { touch: "보드 카드 위치 · 화살표 · 프레임 1 (제안)", cost: "약 US$0.01", scope: "보드 위 카드의 원문", type: "연결 찾기" },
    "note-summary": { touch: "노트에 AI 블록 1개 (제안)", cost: "약 US$0.01", scope: "13주차 전사 · 퀴즈 3 공지 · 교재 p.142", type: "요약" },
    free: { touch: "읽기만 · 바꾸는 것 없음", cost: "약 US$0.01", scope: "6과목 수집본", type: "질문" },
  } as const;
  function rows(): CmdRow[] {
    const m = app.m(), live = m.source === "live";
    const lec = m.notes.pages[m.notes.defaultId];
    const sp = m.study.noteId ? m.notes.pages[m.study.noteId] : undefined;
    const out: CmdRow[] = [
      { g: "최근", ic: "board", label: m.board.title, sub: "보드", keys: ["G", "B"], run: () => app.go("board") },
      ...(lec ? [{ g: "최근", ic: "note", label: lec.title, sub: "노트", run: () => app.go("notes", lec.id) }] : []),
      { g: "이동", ic: "home", label: "오늘", keys: ["G", "T"], run: () => app.go("today") },
      { g: "이동", ic: "cal", label: "캘린더", keys: ["G", "C"], run: () => app.go("calendar") },
      { g: "이동", ic: "cal", label: "플랜 · 공부 계획", run: () => app.go("calendar", "plan") },
      { g: "이동", ic: "grad", label: "과목", keys: ["G", "K"], run: () => app.go("courses") },
      { g: "이동", ic: "link", label: "설정", sub: live ? "학생 계정 · 화면" : "연결 · 화면 · 권한", keys: ["G", "S"], run: () => app.go("settings") },
      // V-13: no draft this run is an empty study page, never '확인 필요'
      ...(sp ? [{ g: "이동", ic: "note", label: sp.title, sub: m.study.state === "none" ? "초안 아직 없음" : m.study.confirmed ? "확정됨" : "확인 필요", run: () => app.go("notes", sp.id) }] : []),
    ];
    if (m.run.handoff.phase === "waiting") out.push({ g: "실행", ic: "lock", label: "로그인 이어받기", sub: "필요해요", run: () => app.openTakeover() });
    out.push(
      { g: "실행", ic: "link", label: live ? "학생 계정 연결" : "연결", sub: live ? "설정 · 연결 · 시간표 · 강의 노트" : "LMS 세션 · 경로 · 권한", run: () => ctx.ui.openConnections() },
      { g: "실행", ic: "plus", label: "자료 추가", sub: "공지·강의노트 붙여넣기", run: () => ctx.actions.materials.openAdd() },
      { g: "실행", ic: "file", label: "자료함", sub: `${m.materials.length}개 · 이 브라우저에만`, run: () => ctx.actions.materials.open("") },
    );
    for (const c of m.courses.filter(x => x.status === "failed")) out.push({ g: "실행", ic: "retry", label: `다시 수집 · ${c.name}만`, run: () => ctx.actions.run.retry(c.id) });
    out.push(
      { g: "실행", ic: "motion", label: `모션 줄이기 ${m.prefs.motion === "reduced" ? "끄기" : "켜기"}`, run: () => { const next = m.prefs.motion === "reduced" ? "system" : "reduced"; ctx.actions.prefs.setMotion(next); toast(next === "reduced" ? "모션 줄이기 켬 · 이동 없이 페이드만" : "모션 줄이기 끔 · 시스템 설정을 따라요"); } },
      { g: "실행", ic: "moon", label: "테마 전환", run: () => toggleTheme(must("#d-theme")) },
    );
    // Live: the agent is not connected yet, so there is one honest row instead of the story's scripted asks.
    if (live) out.push({ g: "에이전트에게 묻기", ic: "orb", label: "에이전트 · 아직 연결 전", sub: "제안·요약·퀴즈", run: agentUnavailable });
    else out.push(
      { g: "에이전트에게 묻기", ic: "orb", label: "퀴즈 3 범위로 연습문제 3개 만들어 줘", sub: "보드에 카드로", agent: "board-quiz", run: () => agentRun("board-quiz") },
      { g: "에이전트에게 묻기", ic: "orb", label: `${m.board.title} 보드 정리해 줘`, sub: "연결 찾기 · 묶기", agent: "board-arrange", run: () => agentRun("board-arrange") },
      { g: "에이전트에게 묻기", ic: "orb", label: "13주차 전사 요약해서 노트에 넣어 줘", sub: "AI 블록", agent: "note-summary", run: () => agentRun("note-summary") },
    );
    return out;
  }
  function agentUnavailable() { toast(esc(app.m().availability.agent.reason || "에이전트는 아직 연결 전이에요"), { orb: true }); }
  function agentRun(kind: CmdRow["agent"]) {
    if (kind === "board-quiz" || kind === "board-arrange") { app.go("board"); life.timeout(() => app.board.agent(kind), reduced() ? 60 : 480); }
    else if (kind === "note-summary") { app.go("notes", app.m().notes.defaultId); life.timeout(() => app.notes.ai("note-summary"), reduced() ? 60 : 480); }
    else toast("에이전트는 읽기만 했어요 · 이 데모에서는 답을 패널에 적지 않아요", { orb: true, action: "패널 열기", onAction: () => app.togglePanel(true) });
  }
  let sel = 0, list: CmdRow[] = [];
  function renderList(q: string) {
    const box = must("#d-cmd-list"), qv = q.trim();
    const all = rows();
    const match = all.filter(r => !qv || (r.label + (r.sub ?? "") + r.g).includes(qv));
    if (qv.length > 6 && !match.some(r => r.agent)) match.push(app.live()
      ? { g: "에이전트에게 묻기", ic: "orb", label: `“${qv}”`, sub: "에이전트 · 아직 연결 전", run: agentUnavailable }
      : { g: "에이전트에게 묻기", ic: "orb", label: `“${qv}”`, sub: "에이전트에게 묻기", agent: "free", run: () => agentRun("free") });
    let g: string | null = null, html = '<span class="cmd-hl" id="d-cmd-hl"></span>';
    match.forEach((r, i) => {
      if (r.g !== g) { g = r.g; html += `<div class="cmd-g">${esc(g)}</div>`; }
      const tile = r.ic === "orb" ? `<span class="tile volt">${orb()}</span>` : `<span class="tile">${icon(r.ic)}</span>`;
      html += `<button type="button" class="cmd-row" role="option" data-i="${i}">${tile}<span>${esc(r.label)}</span>${r.sub ? `<span class="sub">${esc(r.sub)}</span>` : ""}<span class="keys">${(r.keys ?? (r.agent ? ["⌘", "↵"] : ["↵"])).map(k => `<kbd>${k}</kbd>`).join("")}</span></button>`;
    });
    if (!match.length) html += '<div class="cmd-g">맞는 게 없어요 · 문장으로 적으면 에이전트에게 물어봐요</div>';
    box.innerHTML = html; list = match;
    sel = Math.min(sel, Math.max(0, match.length - 1));
    hl();
  }
  function hl() {
    const r = $<HTMLElement>(`#d-cmd-list .cmd-row[data-i="${sel}"]`), bar = $<HTMLElement>("#d-cmd-hl");
    if (!r || !bar) { if (bar) bar.style.opacity = "0"; return; }
    bar.style.opacity = "1"; bar.style.transform = `translateY(${r.offsetTop}px)`;
    r.scrollIntoView({ block: "nearest" });
    const it = list[sel], pv = must("#d-cmd-preview");
    if (it?.agent) {
      const p = PREVIEW[it.agent];
      pv.hidden = false;
      pv.innerHTML = `<div class="ci-chip">${orb()}<b>${p.type}</b><span><span class="k">건드리는 것</span> ${esc(p.touch)}</span><span><span class="k">예상 비용</span> <span class="num">${p.cost}</span></span><span><span class="k">근거 범위</span> ${esc(p.scope)}</span><span><span class="k">하지 않는 것</span> 제출 · LMS 쓰기</span></div>`;
    } else pv.hidden = true;
  }
  let cmdBack: HTMLElement | null = null;
  app.openCmd = (from, viaKey) => {
    const s = must("#d-cmd");
    if (!s.hidden) return;
    const active = document.activeElement;
    cmdBack = from ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    s.hidden = false; sel = 0;
    const inp = must<HTMLInputElement>("#d-cmd-input"); inp.value = "";
    renderList("");
    const box = must(".cmd", s);
    if (viaKey || !from || reduced()) anim(box, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    else anim(box, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: E.sheet });
    anim(s, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    life.timeout(() => inp.focus(), 10);
  };
  /** Closes and gives focus back to what had it when the palette opened (WCAG 2.4.3), else to the views. */
  function closeCmd() {
    const s = must("#d-cmd");
    if (s.hidden) return;
    const back = cmdBack; cmdBack = null;
    if (back?.isConnected && !back.closest("[inert]")) back.focus({ preventScroll: true }); else must("#d-views").focus({ preventScroll: true });
    void done(anim(s, [{ opacity: 1 }, { opacity: 0 }], { duration: 140 })).then(() => { s.hidden = true; });
  }
  function choose(i: number) {
    const r = list[i];
    if (!r) return;
    if (r.agent) {
      const row = $(`#d-cmd-list .cmd-row[data-i="${i}"]`);
      if (row) row.innerHTML = `<span class="think working" style="height:30px">${orb()}<span class="lbl">${PREVIEW[r.agent].type} 준비 중</span></span>`;
      life.timeout(() => { closeCmd(); r.run(); }, reduced() ? 120 : 420);
    } else { closeCmd(); r.run(); }
  }
  life.on(must("#d-cmd-input"), "input", (e: Event) => { sel = 0; renderList((e.target as HTMLInputElement).value); });
  life.on(must("#d-cmd-input"), "keydown", (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(list.length - 1, sel + 1); hl(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); hl(); }
    else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
  });
  life.on(must("#d-cmd-list"), "pointermove", (e: PointerEvent) => { const r = closest<HTMLElement>(e, ".cmd-row"); if (r && Number(r.dataset.i) !== sel) { sel = Number(r.dataset.i); hl(); } });
  life.on(must("#d-cmd-list"), "click", (e: MouseEvent) => { const r = closest<HTMLElement>(e, ".cmd-row"); if (r) choose(Number(r.dataset.i)); });
  life.on(must("#d-cmd"), "pointerdown", (e: PointerEvent) => { if (e.target === must("#d-cmd")) closeCmd(); });

  // ---------- ⌘J agent panel ----------
  /** A need's button word: a live retry need opens 설정, a live account need opens the connection gate (its own words). */
  const needWord = (n: ViewModel["needs"][number]) => n.target.kind === "view" && n.target.view === "settings" ? "설정 열기"
    : n.target.kind === "connect" ? esc(n.primary) : n.key === "login" ? "이어받기" : n.key === "draft" ? "검토" : "고르기";
  /** Live: what core says is missing, in the panel's own caption style. */
  const why = (text: string) => text ? `<p class="t-cap muted pn-note">${esc(text)}</p>` : "";
  function renderPanel() {
    const m = app.m(), p = must("#d-panel");
    const working = must("#d-think").classList.contains("working");
    const needs = m.needs.map(n => `<div class="pn-row pn-need"><span class="need-rule"></span><div class="grow"><b>${esc(n.title)}</b><small>${esc(n.consequence)}</small></div><button type="button" class="btn sm ${n.rank === 1 ? "" : "ghost"}" data-need="${esc(n.id)}">${needWord(n)}</button></div>`).join("");
    const fleet = m.courses.map(c => `<div class="pn-row"><span class="sw ${cc(c)}"></span><div class="grow"><b>${esc(c.name)}</b><small>${esc(c.caption)}</small></div>${stChip(c)}</div>`).join("");
    const act = m.activity.map(a => `<div class="pn-row ${a.undone ? "undone" : ""}"><span class="num muted">${esc(a.time)}</span><div class="grow"><b>${esc(a.text)}</b>${a.undone ? "<small>되돌림</small>" : ""}</div>${a.turn !== null && !a.undone && m.undo?.turn === a.turn ? `<button type="button" class="btn sm quiet" data-undo="${a.turn}">${icon("undo", "s")}되돌리기</button>` : ""}</div>`).join("");
    const tools = m.tools.map(t => `<span class="pn-tool ${t.allowed ? "" : "deny"}">${icon(t.allowed ? "check" : "lock", "s")}${esc(t.name)}<small>${esc(t.detail)}</small></span>`).join("");
    const ss = session(m), collecting = m.loading || m.run.phase === "collecting";
    if (m.source === "live") { p.innerHTML = livePanel(m, working, needs, fleet, act, ss); const rb = $("#d-readback", p); if (rb) ctx.ui.renderReadback(rb); return; }
    p.innerHTML = `<div class="pn-h">${orb(working ? "working" : "")}<h3 class="t-section">에이전트</h3><button type="button" class="btn sm quiet icon" id="d-pn-x" aria-label="닫기">${icon("x")}</button></div>
      <div class="pn-body">
        <section class="pn-s pn-conn"><h5>연결</h5><div class="pn-row"><span class="sdot ${ss.dot === "need" ? "need-badge" : ss.dot === "open" ? "open" : ""}" aria-hidden="true"></span><div class="grow"><b>LMS · 학교 세션 · 경로</b><small>${esc(ss.line.replace(/^연결 · /, ""))}</small></div><button type="button" class="btn sm ghost" data-conn data-lms-connections aria-haspopup="dialog" aria-controls="lms-connections-dialog">${icon("link", "s")}연결 열기</button></div></section>
        <section class="pn-s"><h5>지금</h5><div class="pn-row"><span class="think ${working ? "working" : ""}">${orb()}<span class="lbl">${working ? esc(must("#d-think-l").textContent) : collecting ? "07:30 수집 중 · 끝난 과목부터 보여줘요" : "쉬는 중 · 다음 수집 내일 07:30"}</span></span></div></section>
        <section class="pn-s" id="d-pn-needs"><h5>필요해요 ${needBadge(m)}</h5>${needs || '<p class="t-cap muted">기다리는 것이 없어요</p>'}</section>
        <section class="pn-s"><h5>수집 · run ${esc(m.run.id)} · ${esc(m.run.verdict)} ${esc(m.run.ratio)}</h5>${fleet}<p class="t-cap muted pn-note">${esc(m.run.summary)}</p></section>
        <section class="pn-s"><h5>활동 · 실행 단위로 되돌리기</h5>${act}</section>
        <section class="pn-s"><h5>권한 · 에이전트가 할 수 있는 것</h5><div class="pn-tools">${tools}</div></section>
        <section class="pn-s"><h5>사용량 · 오늘</h5><div class="pn-use"><b class="num">${esc(m.usage.spent)} / ${esc(m.usage.limit.replace("US$", ""))}</b><span class="muted">${m.usage.parts.map(x => `${esc(x.label)} ${esc(x.amount)}`).join(" · ")}</span></div><div class="meter">${m.usage.parts.map((x, i) => `<i class="${i ? "b" : "a"}" style="width:${Math.round(x.fraction * 100)}%"></i>`).join("")}</div></section>
        <section class="pn-s"><h5>수집 시연 · 실제 파이프라인 readback</h5><div class="pn-readback" id="d-readback"></div></section>
      </div>
      <div class="composer"><textarea rows="1" placeholder="무엇이든 물어보세요, / 로 기능" aria-label="에이전트에게"></textarea><div class="cbar"><span class="t-cap muted">에이전트는 제출하지 않아요</span><span class="grow"></span><button type="button" class="send" aria-label="보내기">${icon("send")}</button></div></div>`;
    ctx.ui.renderReadback(must("#d-readback", p));
  }
  /** The ⌘J panel on the normal URL: the account, what core knows, and an honest line for everything not connected
   *  yet (no run id, no 07:30, no usage figures, no tool map). The 수집 section lists the stored round per course when
   *  there is one (core's words, the account panel's); only without a round does the 수집 기록 line say it is not read. */
  function livePanel(m: ViewModel, working: boolean, needs: string, fleet: string, act: string, ss: ReturnType<typeof session>): string {
    // an empty live queue is not "nothing waits": core's reason says what the queue cannot know (or that it is read)
    const av = m.availability, needsWhy = av.needs.reason || "기다리는 것이 없어요";
    const ratio = measuredRatio(m.run), round = m.run.round !== null;
    return `<div class="pn-h">${orb(working ? "working" : "")}<h3 class="t-section">에이전트</h3><button type="button" class="btn sm quiet icon" id="d-pn-x" aria-label="닫기">${icon("x")}</button></div>
      <div class="pn-body">
        <section class="pn-s pn-conn"><h5>학생 계정</h5><div class="pn-row"><span class="sdot ${ss.dot === "need" ? "need-badge" : ss.dot === "open" ? "open" : ""}" aria-hidden="true"></span><div class="grow"><b>연결 · 시간표 · 강의 노트</b><small>${esc(ss.line)}</small></div><button type="button" class="btn sm ghost" data-conn>${icon("link", "s")}설정 열기</button></div>${m.run.session.reason ? `<p class="t-cap muted pn-note">서버가 알려 준 사유 · ${esc(m.run.session.reason)}</p>` : ""}</section>
        <section class="pn-s"><h5>지금</h5><div class="pn-row"><span class="think ${working ? "working" : ""}">${orb()}<span class="lbl">${working ? esc(must("#d-think-l").textContent) : esc(idleThink(m))}</span></span></div>${why(av.agent.reason)}</section>
        <section class="pn-s" id="d-pn-needs"><h5>필요해요 ${needBadge(m)}</h5>${needs || `<p class="t-cap muted">${esc(needsWhy)}</p>`}</section>
        <section class="pn-s"><h5>수집 · ${esc(m.run.verdict)}${ratio ? ` <span class="num">${esc(ratio)}</span>` : ""}</h5>${fleet}<p class="t-cap muted pn-note">${esc(m.run.summary)}</p>${why(av.run.state === "ok" ? av.run.reason : "")}</section>
        <section class="pn-s"><h5>활동 · 실행 단위로 되돌리기</h5>${act || '<p class="t-cap muted">아직 에이전트 활동이 없어요</p>'}</section>
        <section class="pn-s"><h5>사용량</h5>${why(av.usage.reason)}</section>
        ${round ? "" : '<section class="pn-s"><h5>수집 기록</h5><div class="pn-readback" id="d-readback"></div></section>'}
      </div>`;
  }
  app.togglePanel = (force?: boolean) => {
    const p = must("#d-panel"), open = force ?? p.hidden;
    if (open) {
      const was = p.hidden;
      renderPanel(); p.hidden = false;
      if (was) anim(p, [{ opacity: 0, transform: "translateX(24px)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: E.sheet, fill: "none" });
    } else if (!p.hidden) {
      void done(anim(p, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(16px)" }], { duration: 245 })).then(() => { p.hidden = true; });
    }
  };
  life.on(must("#d-panel"), "click", (e: MouseEvent) => {
    const b = closest<HTMLElement>(e, "button");
    if (!b) return;
    if (b.id === "d-pn-x") { app.togglePanel(false); return; }
    if (b.dataset.conn !== undefined) { ctx.ui.openConnections(); return; }
    const need = b.dataset.need ? app.m().needs.find(n => n.id === b.dataset.need) : undefined;
    if (need) {
      app.togglePanel(false);
      if (need.target.kind === "handoff") app.openTakeover();
      else if (need.target.kind === "view") app.go(need.target.view, need.target.sub ?? null);
      else if (need.target.kind === "connect") ctx.ui.openConnect();
      return;
    }
    if (b.dataset.undo) { const ok = ctx.actions.agent.undo(Number(b.dataset.undo)); toast(ok ? "에이전트 실행 하나를 통째로 되돌렸어요" : "이미 되돌린 실행이에요"); return; }
    if (b.classList.contains("send")) {
      const ta = b.closest(".composer")?.querySelector("textarea");
      if (ta?.value.trim()) { const v = ta.value; app.togglePanel(false); app.openCmd(null, true); const inp = must<HTMLInputElement>("#d-cmd-input"); inp.value = v; renderList(v); }
    }
  });

  // ---------- login hand-off sheet (M6) ----------
  let expT = 0;
  function sheetBody(): string {
    const m = app.m(), ho = m.run.handoff;
    const names = ho.courseIds.map(id => app.course(id).name);
    const who = ho.scope === "all" ? `${names.length}과목 모두` : names.join(" · ");
    const sw = ho.scope === "all" ? "c-lemon" : cc(app.course(ho.courseIds[0] ?? ""));
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="로그인 이어받기">
      <div class="handle"></div>
      <div class="sh-h"><span class="sw ${sw}" style="width:14px;height:14px"></span><h2 class="t-title" style="font-size:18px">${esc(who)} · 학교 로그인 이어받기</h2><button type="button" class="btn sm quiet icon" id="d-sh-x" aria-label="닫기">${icon("x")}</button></div>
      <div class="steps" id="d-sh-steps">${ho.steps.map((s, i) => `<span class="${s.state === "done" ? "ok" : s.state === "on" ? "on" : ""}">${icon(["lock", "spin", "done"][i] ?? "done", "s")}${i + 1} ${esc(s.label)}</span>`).join("")}</div>
      <div id="d-sh-body">
        <div class="browser"><div class="br-bar"><span class="dots"><i></i><i></i><i></i></span><span class="br-url">${icon("lock", "s")}학교 통합 로그인 · 서버 브라우저 화면</span><span class="br-live">실시간</span><span class="num">이 창은 <b id="d-sh-exp">${esc(ho.expires)}</b> 뒤 닫혀요</span></div>
          <div class="br-page"><div class="login-mock" aria-label="학교 사이트 로그인 화면 (예시 · 여기서는 입력받지 않아요)"><h4>통합 로그인</h4><div class="f" aria-hidden="true">학번</div><div class="f" aria-hidden="true">비밀번호</div><div class="b" aria-hidden="true">로그인</div></div></div></div>
        <p class="sh-note">${icon("shield", "s")}<span><b>입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 받거나 기록하지 않아요.</b> ${esc(ho.trail)}. ${esc(ho.consequence)}.</span></p>
      </div>
      <div class="sh-foot" id="d-sh-foot"><button type="button" class="btn ghost" id="d-sh-later">나중에 · 멈춘 채로 두기</button><span class="sp"></span><span class="t-cap muted">로그인을 마친 뒤 누르면 서버가 따로 확인해요</span><button type="button" class="btn" id="d-sh-done">로그인 끝났어요 <span class="arr">→</span></button></div>
    </div>`;
  }
  app.openTakeover = () => {
    const m = app.m();
    // Live has no login hand-off sheet: the school login happens on the real account panel in 설정.
    if (m.source === "live") { app.go("settings"); return; }
    if (m.run.handoff.phase !== "waiting" && m.run.handoff.phase !== "verifying") { toast("이어받을 로그인이 없어요 · 모든 과목이 연결돼 있어요"); return; }
    const s = must("#d-sheet");
    s.innerHTML = sheetBody(); s.hidden = false;
    anim(s, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: "none" });
    anim(must(".sheet", s), [{ transform: "translateY(40px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 500, easing: E.sheet, fill: "none" });
    if (m.run.handoff.phase === "verifying") { verify(); return; }
    must("#d-sh-done", s).addEventListener("click", () => verify());
    const later = () => { closeSheet(); toast("멈춘 채로 두었어요 · 필요해요에 남아 있어요"); };
    must("#d-sh-x", s).addEventListener("click", later); must("#d-sh-later", s).addEventListener("click", later);
    s.onpointerdown = e => { if (e.target === s) closeSheet(); };
    const [mm, ss] = m.run.handoff.expires.split(":");
    let left = Number(mm) * 60 + Number(ss);
    clearInterval(expT);
    expT = window.setInterval(() => {
      left--;
      const el = $<HTMLElement>("#d-sh-exp");
      if (!el) { clearInterval(expT); return; }
      if (left <= 0) { clearInterval(expT); closeSheet(); toast("시간이 지나 서버 브라우저를 닫았어요 · 수집은 멈춘 채예요"); return; }
      reel(el, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, { dur: 300 });
    }, 1000);
  };
  life.add(() => clearInterval(expT));
  function closeSheet() {
    const s = must("#d-sheet");
    if (s.hidden) return;
    clearInterval(expT);
    void done(anim($(".sheet", s), [{ transform: "none", opacity: 1 }, { transform: "translateY(30px)", opacity: 0 }], { duration: 350 })).then(() => { s.hidden = true; s.innerHTML = ""; });
  }
  // The sheet only says what the model says: 확인 중 while run.handoff.phase is "verifying", 확인됨 once core reports
  // "resumed". Nothing here ticks services off on a timer (an uncertain result is never drawn as complete, BA10).
  const vChip = (word: string, cls: string, spin: boolean) => `<span class="chip ${cls} ${spin ? "spinning" : ""}">${icon(spin ? "spin" : cls === "st-ok" ? "done" : "queue")}<span>${word}</span></span>`;
  let verifying = false, finishing = false;
  function verify() {
    if (verifying) return;
    verifying = true;
    clearInterval(expT);
    if (app.m().run.handoff.phase === "waiting") ctx.actions.run.confirmLogin();
    const st = $("#d-sh-steps"), b = $("#d-sh-body"), f = $("#d-sh-foot");
    if (!st || !b || !f) { verifying = false; return; }
    const el0 = st.children[0], el1 = st.children[1];
    if (el0) el0.className = "ok";
    if (el1) el1.className = "on";
    const ids = app.m().run.handoff.courseIds;
    const rows = ids.length > 3 ? [`${ids.length}과목 · 학교 세션`] : ids.map(id => `${app.course(id).name} · 학교 세션`);
    b.innerHTML = `<div class="verify"><p class="t-label soft" style="margin:4px 0 6px">UI의 ‘완료’만으로는 인증 증거가 아니라서, 서버가 학교 세션을 따로 확인해요.</p>
      ${rows.map(n => `<div class="vr">${icon("board")}${esc(n)}${vChip("확인 중", "st-run", true)}</div>`).join("")}</div>`;
    f.innerHTML = '<span class="t-cap muted">확인이 끝나면 멈춘 지점(로그인)부터 다시 모아요</span>';
    anim(b, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 280 });
    if (app.m().run.handoff.phase === "resumed") finishHandoff();
  }
  function finishHandoff() {
    if (finishing) return;
    finishing = true;
    verifying = false;
    $$<HTMLElement>("#d-sh-body .vr").forEach(row => {
      const old = row.querySelector(".chip");
      if (!old) return;
      old.outerHTML = vChip("확인됨", "st-ok", false);
      anim(row.querySelector(".chip"), [{ opacity: 0, transform: "scale(.9)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: E.snap });
    });
    const st = $("#d-sh-steps");
    if (st) { const a = st.children[1], b = st.children[2]; if (a) a.className = "ok"; if (b) b.className = "on"; }
    life.timeout(() => { finishing = false; closeSheet(); app.today.resume(); }, reduced() ? 80 : 480);
  }

  function change(m: ViewModel, c: Change) {
    paint();
    app.placeMascot();
    if (c.scopes.includes("run") && m.run.handoff.phase === "resumed" && !must("#d-sheet").hidden) finishHandoff();
    if (c.scopes.includes("prefs")) must("#d-theme").innerHTML = ctx.ui.theme() === "dark" ? icon("moon") : SUN;
  }
  return { show, paint, change, moveInd };
}
