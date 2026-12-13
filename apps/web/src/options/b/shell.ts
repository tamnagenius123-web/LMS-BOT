// Option B 「스튜디오」 — shell: sidebar + inset graphite panel + agent panel (⌘J), router with a crisp view
// transition, ⌘K with run preview, the login takeover sheet (M6, explanation only — no credential ever entered
// or shown), the circle-reveal theme switch (M10) and the global keys. Ported from trial B js/app.js + index.html.
// DP03.3: the side nav and the tab bar both carry data-lms-region="nav" (core uses the visible one), and the agent status
// pill — the one mascot's seat — carries "agent".
import { mascotEl, setMascot } from "../../core/mascot.js";
import type { ViewId, ViewModel } from "../../core/types.js";
import { studentInboxBadge, studentInboxLabel } from "../../live/inbox.js";
import { cname, course, hm, hours, isLive, liveAccountLine, liveRound, liveWhy, statusHTML, sw, unavailHTML, VIEW_NAME, type AppB } from "./app.js";
import { $, $$, anim, clamp, closest, done, E, enter, esc, ICON, must, reduced, setTicker, sleep, thinkPill, toast, type ThinkPill } from "./kit.js";

type VT = { finished: Promise<void>; ready: Promise<void> };
/** A transition skipped by the next one (a second route before the first lands) rejects `ready` with an AbortError; the
 *  update still runs, so the view still lands. The rejection is expected and is handled here, once for every caller. */
const startVT = (cb: () => void): VT | null => {
  if (typeof document.startViewTransition !== "function" || reduced()) return null;
  const vt = document.startViewTransition(cb) as unknown as VT;
  vt.ready.catch(() => undefined);
  return vt;
};

const SYMBOLS: Record<string, string> = {
  today: '<path d="M3.5 6.5h13M3.5 10h13M3.5 13.5h8"/><rect x="2.5" y="3" width="15" height="14" rx="3"/>',
  board: '<rect x="2.5" y="3" width="6.5" height="6" rx="1.6"/><rect x="11" y="11" width="6.5" height="6" rx="1.6"/><path d="M9 6h2.6a2 2 0 0 1 2 2v3"/><circle cx="5.8" cy="14" r="2.4"/>',
  notes: '<path d="M5 2.8h7l3.5 3.5V16a1.6 1.6 0 0 1-1.6 1.6H5A1.6 1.6 0 0 1 3.4 16V4.4A1.6 1.6 0 0 1 5 2.8z"/><path d="M11.8 2.8v3.6h3.6M6.5 10h7M6.5 13h4.5"/>',
  cal: '<rect x="2.8" y="4" width="14.4" height="13" rx="2.6"/><path d="M2.8 8h14.4M6.8 2.4v3M13.2 2.4v3"/><path d="M6.5 11.5h2M11.5 11.5h2M6.5 14.2h2"/>',
  course: '<path d="M3 4.6c2.4-1 4.6-1 7 .4 2.4-1.4 4.6-1.4 7-.4v11c-2.4-1-4.6-1-7 .4-2.4-1.4-4.6-1.4-7-.4z"/><path d="M10 5v11"/>',
  search: '<circle cx="8.8" cy="8.8" r="5.3"/><path d="M12.8 12.8l4 4"/>',
  lock: '<rect x="4" y="8.6" width="12" height="8.6" rx="2.2"/><path d="M6.8 8.6V6.4a3.2 3.2 0 0 1 6.4 0v2.2"/>',
  check: '<path d="M4.2 10.4l3.6 3.6 8-8.2"/>', x: '<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>', pause: '<path d="M7.4 5v10M12.6 5v10"/>',
  arrow: '<path d="M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5"/>', ext: '<path d="M7 4.5h8.5V13M15.2 4.8L5 15"/>',
  play: '<path d="M6.5 4.6v10.8L15.4 10z" fill="currentColor" stroke="none"/>',
  "pause-f": '<rect x="5.4" y="4.5" width="3.2" height="11" rx=".8" fill="currentColor" stroke="none"/><rect x="11.4" y="4.5" width="3.2" height="11" rx=".8" fill="currentColor" stroke="none"/>',
  plus: '<path d="M10 4v12M4 10h12"/>', minus: '<path d="M4 10h12"/>',
  sticky: '<path d="M4 3.5h12v8.2L11.7 16H4z"/><path d="M11.7 16v-4.3H16"/>', text: '<path d="M4.5 5V3.8h11V5M10 3.8v12.4M7.6 16.2h4.8"/>',
  wire: '<path d="M3.5 15.5C7 15.5 6 5 15.5 5"/><path d="M12 3.6l3.6 1.4-1.5 3.5"/>', frame: '<path d="M6 2.5v15M14 2.5v15M2.5 6h15M2.5 14h15"/>',
  hand: '<path d="M6.2 10.6V5.4a1.3 1.3 0 0 1 2.6 0v4M8.8 9.2V3.9a1.3 1.3 0 0 1 2.6 0v5.3M11.4 9.2V4.8a1.3 1.3 0 0 1 2.6 0v6.6c0 3.4-2 5.6-5.2 5.6-2.4 0-3.6-1.1-5-3.4l-1.3-2.2a1.2 1.2 0 0 1 2-1.3l1.7 1.9"/>',
  cursor: '<path d="M4.5 3.5l11 5.2-4.8 1.6-1.7 4.9z"/>', chev: '<path d="M7.5 5l5 5-5 5"/>', chevd: '<path d="M5 7.5l5 5 5-5"/>', chevu: '<path d="M5 12.5l5-5 5 5"/>',
  panel: '<rect x="2.8" y="3.5" width="14.4" height="13" rx="2.6"/><path d="M12.4 3.5v13"/>',
  sun: '<circle cx="10" cy="10" r="3.4"/><path class="rays" d="M10 2.2v1.9M10 15.9v1.9M2.2 10h1.9M15.9 10h1.9M4.5 4.5l1.3 1.3M14.2 14.2l1.3 1.3M4.5 15.5l1.3-1.3M14.2 5.8l1.3-1.3"/>',
  moon: '<path d="M15.8 12.4A6.3 6.3 0 0 1 7.6 4.2a6.3 6.3 0 1 0 8.2 8.2z"/>', undo: '<path d="M7 5.5L3.5 9 7 12.5"/><path d="M3.8 9H12a4.2 4.2 0 0 1 0 8.4H9.5"/>',
  grip: [5, 10, 15].map(y => `<circle cx="7.5" cy="${y}" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.5" cy="${y}" r="1.1" fill="currentColor" stroke="none"/>`).join(""),
  link: '<path d="M8.6 11.4a3.2 3.2 0 0 0 4.5 0l2.6-2.6a3.2 3.2 0 0 0-4.5-4.5l-.9.9M11.4 8.6a3.2 3.2 0 0 0-4.5 0l-2.6 2.6a3.2 3.2 0 0 0 4.5 4.5l.9-.9"/>',
  expand: '<path d="M3.5 8V3.5H8M16.5 12v4.5H12M3.5 3.5l5 5M16.5 16.5l-5-5"/>', flag: '<path d="M5 17V3.5M5 4h9.5l-2 3.5 2 3.5H5"/>',
  retry: '<path d="M15.5 9.5a5.5 5.5 0 1 1-1.8-4.1M15.6 3.6v3.6H12"/>',
  gear: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.6v2.1M10 15.3v2.1M2.6 10h2.1M15.3 10h2.1M4.8 4.8l1.5 1.5M13.7 13.7l1.5 1.5M4.8 15.2l1.5-1.5M13.7 6.3l1.5-1.5"/><circle cx="10" cy="10" r="5.2"/>',
  // 모름 / 아직 연결 전: a dashed ring — nothing to show yet, never a done mark
  unk: '<circle cx="10" cy="10" r="6.6" stroke-dasharray="2.6 2.4"/><path d="M7.4 10h5.2"/>', eye: '<path d="M2.5 10s2.8-5.2 7.5-5.2 7.5 5.2 7.5 5.2-2.8 5.2-7.5 5.2S2.5 10 2.5 10z"/><circle cx="10" cy="10" r="2.2"/>',
  // original hand-drawn agent mark: an irregular ring with an inner spark
  agent: '<path d="M10.2 2.6c4.3-.1 7.4 3.2 7.2 7.6-.2 4.1-3.4 7.2-7.6 7.1-4.1-.1-7.2-3.3-7.1-7.5.1-4 3.3-7.1 7.5-7.2z" fill="currentColor" stroke="none"/><path d="M10 6.2l.9 2.9 2.9.9-2.9.9-.9 2.9-.9-2.9-2.9-.9 2.9-.9z" fill="#0a0b0d" stroke="none"/>',
};
const NAV: [ViewId, string, string][] = [["today", "today", "G T"], ["board", "board", "G B"], ["notes", "notes", "G N"], ["calendar", "cal", "G C"], ["courses", "course", "G K"], ["settings", "gear", "G S"]];

/** `live`: the normal URL — the account row names no person (the synthetic student is preview only) and the composer
 *  promises nothing the agent cannot do yet. */
export function shellHTML(live = false): string {
  const sprite = `<svg class="b-sprite" width="0" height="0" aria-hidden="true"><defs>${Object.entries(SYMBOLS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 20 20">${v}</symbol>`).join("")}</defs></svg>`;
  const nav = NAV.map(([v, ic, k]) => `<a class="nav-item" href="#${v}" data-nav="${v}">${ICON(ic)}<span class="nl">${VIEW_NAME[v]}</span><span class="count" data-count="${v}"></span><kbd>${k}</kbd></a>`).join("");
  const views = NAV.map(([v]) => `<section class="view" id="v-${v}" data-view="${v}" aria-label="${VIEW_NAME[v]}" hidden></section>`).join("");
  return `${sprite}<a class="skip" href="#views">본문으로 건너뛰기</a><div class="curtain" id="curtain" aria-hidden="true"></div>
  <div class="app" id="b-app">
    <aside class="side" aria-label="사이드바">
      <div class="brand"><span class="mark" aria-hidden="true"><i></i></span><span class="wordmark">LMS-BOT</span><button class="icon-btn side-collapse" type="button" data-act="rail" aria-label="사이드바 접기 ([)">${ICON("panel")}</button></div>
      <button class="search-btn" type="button" data-act="cmdk" aria-label="찾기·실행 (⌘K)">${ICON("search")}<span>찾기·실행</span><kbd>⌘K</kbd></button>
      <nav class="nav" aria-label="목적지" data-lms-region="nav"><span class="nav-ind" aria-hidden="true"></span>${nav}</nav>
      <div class="side-sec" id="sidePins"></div>
      <div class="side-sec" id="sideMats"></div>
      <div class="side-foot">
        <button class="needs-pill" type="button" data-act="needs-first" aria-label="필요해요 · 첫 번째 할 일"><i class="np-dot" aria-hidden="true"></i><span>필요해요</span><b class="np-count num" id="needsCount" data-lms-count="needs"></b><span class="np-top" id="needsTop"></span></button>
        <button class="account" type="button" data-act="connections" data-lms-connections aria-label="연결 · 학교 계정과 세션" title="연결 · 학교 계정과 세션"><span class="av" aria-hidden="true">${live ? ICON("link") : "하"}</span><span class="acc-t"><b>${live ? "학생 계정" : "하린"}</b><small id="sessLine"></small></span><span class="acc-conn" aria-hidden="true">${ICON("link")}<span>연결</span></span><i class="sess" id="sessDot" aria-hidden="true"></i></button>
      </div>
    </aside>
    <main class="panel" id="panel">
      <header class="topbar">
        <div class="crumb"><span class="crumb-v" id="crumb"></span><span class="crumb-d"><span class="mono" id="crumbDate"></span> <span class="mono now" id="nowStamp"></span></span><span class="demo-tag" id="demoTag"></span></div>
        <div class="top-r">
          <button class="next-chip" type="button" id="nextChip"></button>
          <div class="agent-slot" id="agentSlot"></div>
          <button class="agent-pill agent-status" type="button" data-act="panel" id="agentStatus" data-lms-connections-via data-lms-region="agent" aria-label="에이전트 상태 · 패널 열기 (⌘J)"><span class="as-l">에이전트</span><span class="ap-state" id="agentWord"></span></button>
          <button class="icon-btn" type="button" data-act="panel" aria-label="에이전트 패널 (⌘J)" title="에이전트 패널 ⌘J">${ICON("panel")}</button>
          <button class="icon-btn theme-btn" type="button" data-act="theme" aria-label="테마 전환" title="테마 전환"><svg class="sun" aria-hidden="true"><use href="#i-sun"/></svg><svg class="moon" aria-hidden="true"><use href="#i-moon"/></svg></button>
          <button class="icon-btn m-only" type="button" data-act="cmdk" aria-label="찾기">${ICON("search")}</button>
        </div>
      </header>
      <div class="views" id="views" tabindex="-1">${views}</div>
    </main>
    <div class="agent-scrim" id="agentScrim" data-act="panel-close" aria-hidden="true"></div>
    <aside class="agent-panel" id="agentPanel" aria-label="에이전트 패널" hidden>
      <header class="ap-h"><span class="ap-mark">${ICON("agent")}</span><b>에이전트</b><span class="mono dim">⌘J</span><span class="grow"></span><button class="icon-btn sm" type="button" data-act="panel" aria-label="닫기">${ICON("x")}</button></header>
      <div class="ap-body" id="apBody"></div>
      <form class="composer ap-composer" id="apComposer" autocomplete="off">
        <div class="ci-chip run-prev" id="runPrev" hidden></div>
        <textarea rows="2" placeholder="${live ? "에이전트에게 묻기 · 아직 연결 전이에요" : "무엇이든 물어보세요 · 예: 퀴즈 3 연습문제"}" aria-label="에이전트에게 묻기"></textarea>
        <div class="bar"><span class="mono dim">${live ? "제안 기능 연결 전" : "근거 범위: 오늘 수집분"}</span><span class="grow"></span><button class="send" type="submit" aria-label="보내기">${ICON("arrow")}</button></div>
      </form>
    </aside>
  </div>
  <nav class="tabbar" aria-label="탭" data-lms-region="nav">${NAV.map(([v, ic]) => `<a href="#${v}" data-nav="${v}">${ICON(ic)}<span>${VIEW_NAME[v]}</span></a>`).join("")}</nav>
  <div class="cmdk" id="cmdk" hidden>
    <div class="cmdk-scrim" data-act="cmdk-close"></div>
    <div class="cmdk-box" role="dialog" aria-modal="true" aria-label="찾기·명령">
      <div class="cmdk-in">${ICON("search")}<input id="cmdkInput" placeholder="무엇이든 물어보세요, / 로 기능" aria-label="명령" autocomplete="off"><kbd>Esc</kbd></div>
      <div class="cmdk-prev" id="cmdkPrev" hidden></div>
      <div class="cmdk-list" id="cmdkList" role="listbox" aria-label="명령 목록"></div>
      <div class="cmdk-foot mono"><span><kbd>↑</kbd><kbd>↓</kbd> 이동</span><span><kbd>↵</kbd> 실행</span><span class="grow"></span><span>에이전트는 제안만 해요 · 제출은 하지 않아요</span></div>
    </div>
  </div>
  <div class="sheet" id="takeover" hidden>
    <div class="sheet-scrim" data-act="takeover-close"></div>
    <div class="sheet-box" role="dialog" aria-modal="true" aria-labelledby="toTitle" id="toBox"></div>
  </div>
  <div class="b-float" id="b-float"></div>
  <div class="toasts" id="b-toasts" aria-live="polite"></div>`;
}

export interface Shell { paint(): void; show(view: ViewId, sub: string | null, first: boolean): void; moveNavInd(): void }

/** The school session as core's run.session states it (valid only after a fresh collection); this only words it
 *  (BA10: uncertain never renders as confirmed). */
function sessionLine(vm: ViewModel): string {
  if (isLive(vm)) return liveAccountLine(vm);
  switch (vm.run.session.state) {
    case "valid": return "세션 모두 유효";
    case "expired": return vm.review === "auth" || vm.run.handoff.scope === "all" ? "학교 세션 만료 · 확인 필요" : "세션 1개 확인 필요";
    case "checking": return vm.run.handoff.phase === "verifying" ? "로그인 확인 중" : "수집 중 · 세션 확인 중";
    case "unknown": return vm.run.phase === "failed" ? "세션 모름 · 학교 서버 응답 없음" : "세션 모름";
  }
}
const sessionOk = (vm: ViewModel) => vm.run.session.state === "valid";

export function initShell(app: AppB): Shell {
  const { ctx, life } = app, m = () => app.m(), root = document.documentElement;
  let userRail: boolean | null = null, agentTP: ThinkPill | null = null, agentLabel = "";
  const bumps: Partial<Record<ViewId, number>> = {};

  // ---------- chrome ----------
  function nextClass(vm: ViewModel) {
    const now = hours(vm.clock.time);
    return vm.classes.filter(c => c.state !== "cancelled" && c.start > now).sort((a, b) => a.start - b.start)[0] ?? null;
  }
  /** Live: the timetable knows weekday and period wording only, so the chip names today's meetings, never a clock
   *  time or '다음'; without a readable timetable it is hidden rather than saying '수업 끝'. */
  function liveChip(vm: ViewModel): string | null {
    if (vm.availability.courses.state !== "ok") return null;
    const today = vm.courses.flatMap(c => c.meetings.filter(x => x.day === vm.clock.dayIndex).map(x => ({ c, x })))
      .sort((a, b) => (parseInt(a.x.period, 10) || 99) - (parseInt(b.x.period, 10) || 99));
    const first = today[0];
    if (!first) return `<span class="lbl">오늘 수업 없음</span><span class="dim">시간표 기준</span>`;
    return `${sw(app, first.c.id)}<span class="lbl">오늘 수업</span><b class="mono">${esc(first.x.period)}</b><span>${esc(first.c.name)}</span>${today.length > 1 ? `<span class="dim">+${today.length - 1}</span>` : ""}`;
  }
  function paintChrome() {
    const vm = m();
    const [mo, d] = vm.clock.iso.slice(5, 10).split("-").map(Number);
    must("#crumbDate").textContent = `${vm.clock.weekLabel} · ${mo}/${d}(${vm.clock.dateLabel.slice(-1)})`;
    must("#nowStamp").textContent = vm.clock.time;
    must("#demoTag").textContent = vm.demoLabel;
    const nx = nextClass(vm), chip = must("#nextChip"), live = isLive(vm), lc = live ? liveChip(vm) : null;
    chip.innerHTML = live ? lc ?? "" : nx ? `${sw(app, nx.courseId)}<span class="lbl">다음 수업</span><b class="mono">${hm(nx.start)}</b><span>${esc(nx.title)}</span>` : `<span class="lbl">오늘 수업 끝</span>`;
    chip.hidden = live && lc === null;
    chip.dataset.go = "calendar";
    for (const [v] of NAV) {
      const el = must(`.nav [data-count="${v}"]`);
      el.textContent = v === "today" ? live ? studentInboxBadge(vm) : (vm.inbox.length ? String(vm.inbox.length) : "") : bumps[v] ? "+" + bumps[v] : "";
      if (v === "today" && live) el.title = studentInboxLabel(vm);
    }
    // pins: the board, the lecture note, the review note (all live from the model; V-13: no draft → '초안 없음')
    const lec = vm.notes.pages[vm.notes.defaultId], study = vm.notes.pages[vm.study.noteId];
    must("#sidePins").innerHTML = `<div class="side-h">고정</div>
      <a class="pin" href="#board">${live ? `<i class="sw" style="--c:var(--lime)"></i>` : sw(app, "ec")}${esc(vm.board.title)}<span class="pin-k">보드</span></a>
      ${lec ? `<a class="pin" href="#notes/${esc(lec.id)}">${sw(app, lec.courseId)}${esc(lec.title)}<span class="pin-k">노트</span></a>` : ""}
      ${study ? `<a class="pin" href="#notes/study">${sw(app, study.courseId)}${esc(study.title)}<span class="pin-k">${vm.study.state === "none" ? "초안 없음" : vm.study.confirmed ? "복습" : "확인"}</span></a>` : ""}`;
    must("#sideMats").innerHTML = `<div class="side-h">내 자료</div>
      <button class="pin" type="button" data-act="mat-add">${ICON("plus")}자료 추가<span class="pin-k">붙여넣기</span></button>
      <button class="pin" type="button" data-act="mat-lib">${ICON("notes")}자료함<span class="pin-k num">${vm.materials.length}</span></button>`;
    // core's needsCount, never needs.length: while checking a spinner (no count); a live empty queue covers account
    // actions only, so it reads '—' with the dashed 모름 ring; only a known-empty queue (preview) wears the cleared look
    const nc = vm.needsCount, checking = nc.n === null, cnt = must("#needsCount"), pill = must(".needs-pill");
    if (checking) cnt.innerHTML = `<i class="spin" aria-hidden="true"></i>`; else cnt.textContent = nc.badge;
    must("#needsTop").textContent = checking ? "확인 중" : vm.needs[0]?.primary ?? (nc.clear ? "없어요" : nc.phrase);
    pill.classList.toggle("clear", nc.clear);
    pill.classList.toggle("np-unk", !nc.clear && !vm.needs.length);
    if (isLive(vm)) pill.setAttribute("aria-label", checking ? "필요해요 · 확인 중" : vm.needs[0] ? "필요해요 · 첫 번째 할 일" : `필요해요 · ${nc.phrase}`);
    must("#sessLine").textContent = sessionLine(vm);
    must("#sessDot").classList.toggle("ok", sessionOk(vm));
    paintStatus(vm);
    if (!must("#agentPanel").hidden) renderPanel();
  }
  /** The one mascot on every screen sits in the agent status chip and speaks the core's word (mascot README:
   *  the chip says the status, the mascot only accompanies it; a new pose enters once, the same pose stays still). */
  let mascot: HTMLImageElement | null = null;
  function paintStatus(vm: ViewModel) {
    const chip = must("#agentStatus");
    if (!mascot) { mascot = mascotEl(vm.mascot, 28, { className: "b-mascot" }); chip.prepend(mascot); }
    else setMascot(mascot, vm.mascot);
    must("#agentWord").textContent = vm.mascot.word;
    chip.dataset.pose = vm.mascot.pose;
  }
  app.setAgent = (on, label) => {
    if (on) { agentTP?.stop(); agentLabel = label ?? "생각 중"; agentTP = thinkPill(must("#agentSlot"), agentLabel); return agentTP; }
    agentTP?.stop(); agentTP = null; must("#agentSlot").innerHTML = ""; return null;
  };

  // ---------- router ----------
  function moveNavInd() {
    const a = $<HTMLElement>(`.nav .nav-item[data-nav="${app.view}"]`), ind = $<HTMLElement>(".nav-ind");
    if (!a || !ind) return;
    ind.style.transform = `translateY(${a.offsetTop}px)`; ind.style.width = a.offsetWidth + "px";
  }
  function show(view: ViewId, sub: string | null, first: boolean) {
    const prev = app.view, changed = prev !== view;
    const swap = () => {
      if (changed && !first) app.mods[prev]?.leave?.();
      app.view = view; app.sub = sub; root.dataset.view = view;
      $$<HTMLElement>(".view").forEach(s => (s.hidden = s.dataset.view !== view));
      must("#crumb").textContent = VIEW_NAME[view];
      $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === view));
      if (bumps[view]) { delete bumps[view]; paintChrome(); }
      must("#b-app").classList.toggle("rail-mode", (userRail ?? view === "board") && innerWidth > 760);
      moveNavInd();
      app.mods[view]?.enter(sub);
    };
    const vt = first || !changed ? null : startVT(swap);
    if (!vt) { swap(); if (!first && changed) enter($(`#v-${view}`), { y: 0, dur: 120 }); return; }
    must("#views").style.viewTransitionName = "views";
    vt.finished.finally(() => { const v = $("#views"); if (v) v.style.viewTransitionName = ""; });
    scrollTo({ top: 0 });
  }
  life.add(ctx.onRoute(r => show(r.view, r.sub, false)));
  life.on(window, "resize", () => moveNavInd(), { passive: true });

  // ---------- fly to nav (inbox verbs) ----------
  app.fly = (row, dest, i = 0) => {
    const side = $<HTMLElement>(`.nav .nav-item[data-nav="${dest}"]`), tab = $<HTMLElement>(`.tabbar a[data-nav="${dest}"]`);
    const target = side && side.offsetParent !== null ? side : tab && tab.offsetParent !== null ? tab : null;
    const r = row.getBoundingClientRect();
    if (dest !== app.view) bumps[dest] = (bumps[dest] ?? 0) + 1;
    if (reduced() || !target) { anim(row, [{ opacity: 1 }, { opacity: 0 }], { dur: 120 }); paintChrome(); return; }
    const t = target.getBoundingClientRect(), g = document.createElement("div");
    g.className = "flying"; g.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    g.innerHTML = `<div class="fly-t">${esc(row.querySelector(".r-title")?.textContent ?? "")}</div>`;
    must("#b-float").append(g);
    const dx = t.left + t.width / 2 - (r.left + r.width / 2), dy = t.top + t.height / 2 - (r.top + r.height / 2), sx = Math.max(0.08, 40 / r.width);
    done(g.animate([{ transform: "none", opacity: 1, borderRadius: "10px" },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.45 - 30}px) scale(.5, .6)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, .2)`, opacity: 0.2, borderRadius: "20px" }],
      { duration: 520, easing: E.io, delay: i * 50, fill: "forwards" })).then(() => {
      g.remove(); paintChrome();
      const cnt = target.querySelector(".count");
      if (cnt) anim(cnt, [{ transform: "scale(.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 380, ease: E.snap });
      anim(target, [{ background: "rgba(255,255,255,.06)" }, { background: "rgba(255,255,255,0)" }], { dur: 600, ease: "linear", fill: "none" });
    });
  };

  // ---------- retry ----------
  app.retry = courseId => {
    if (isLive(m())) { ctx.actions.run.retry(courseId); return; } // live: core opens 설정 and says why (no per-course retry yet)
    const name = cname(app, courseId), tp = app.setAgent(true, `${name}만 다시`);
    ctx.actions.run.retry(courseId);
    const off = ctx.subscribe((vm, ch) => {
      const c = course(app, courseId);
      if (ch.source !== "effect" || c?.status === "collecting") return;
      off();
      // the outcome is the model's: caption and the scheduled retry come from the course and its sub-worker
      const next = vm.fleet.subWorkers.find(s => s.parent === courseId && s.status === "scheduled")?.detail, ok = c?.status === "collected";
      tp?.done(ok ? "다시 모았어요" : "다시 멈췄어요");
      life.timeout(() => app.setAgent(false), 900);
      toast(ok ? `${esc(name)}: 다시 모았어요` : `${esc(name)}: ${esc(c?.caption || "다시 멈췄어요")}${next ? ` · ${esc(next)}` : ""}`);
    });
    life.add(off);
  };

  // ---------- takeover sheet (M6) ----------
  let expT = 0, closing = false;
  function takeoverHTML(vm: ViewModel) {
    const h = vm.run.handoff, names = h.courseIds.map(id => cname(app, id));
    const who = h.scope === "all" ? `${names.length}과목 모두` : names.join(" · ");
    const probe = h.phase === "waiting" ? "" : `<div class="probe"><span class="status ${h.phase === "resumed" ? "done" : ""}">${h.phase === "resumed" ? ICON("check") + "재개됨" : "<i class='spin'></i>확인 중"}</span>
      <p>화면의 ‘완료’만으로는 로그인 증거가 아니라서, 서버가 따로 확인해요.</p>
      <ul>${h.steps.map(s => `<li class="${s.state === "done" ? "ok" : s.state}">${s.state === "done" ? ICON("check") : s.state === "on" ? "<i class='spin'></i>" : "<i class='dotw'></i>"}${esc(s.label)}</li>`).join("")}</ul></div>`;
    return `<span class="sheet-handle" aria-hidden="true"></span>
      <header class="to-h"><div><p class="kicker"><span class="needs-chip">이어받기</span><span class="mono">${esc(who)} · run ${esc(vm.run.id)}</span></p><h2 id="toTitle">학교 로그인을 직접 해 주세요</h2></div>
        <div class="to-exp"><span class="mono dim">남은 시간</span><span class="ticker to-t" id="expTicker"></span></div></header>
      <div class="to-browser"><div class="tb-chrome"><i></i><i></i><i></i><span class="mono">서버 브라우저 · 학교 통합 로그인</span>${ICON("lock")}</div>
        <div class="tb-page">${h.phase === "waiting" ? `<div class="tb-form" aria-label="학교 로그인 화면 (예시 · 입력칸 없음)"><span class="tb-logo" aria-hidden="true"></span><span class="tb-field"><small>학번</small></span><span class="tb-field"><small>비밀번호</small></span><span class="tb-go">로그인</span></div>` : `<div class="tb-state">${probe}</div>`}</div></div>
      <p class="to-note">${ICON("lock")}입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 받지도, 기록하지도 않아요</p>
      <p class="to-cons dim">${esc(h.consequence)}</p>
      <footer class="to-f"><button class="btn quiet" type="button" data-act="takeover-close">나중에 (멈춘 채로 둬요)</button><span class="grow"></span>
        <button class="btn plate" type="button" data-act="takeover-done" id="toDone" ${h.phase !== "waiting" ? "disabled" : ""}>${h.phase === "waiting" ? "로그인 끝났어요" : h.phase === "verifying" ? "확인 중…" : "재개됨"}</button></footer>`;
  }
  function paintTakeover() {
    const box = must("#toBox"), vm = m();
    box.innerHTML = takeoverHTML(vm);
    const [mm, ss] = (vm.run.handoff.expires || "4:59").split(":").map(Number);
    let left = (mm ?? 4) * 60 + (ss ?? 59);
    const t = $<HTMLElement>("#expTicker");
    setTicker(t, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, false);
    clearInterval(expT);
    if (vm.run.handoff.phase !== "waiting") return;
    expT = life.interval(() => {
      left = Math.max(0, left - 1);
      setTicker($<HTMLElement>("#expTicker"), `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, true);
      if (!left) { clearInterval(expT); closeTakeover(); toast("시간이 지나 서버 브라우저를 닫았어요 · 실행은 멈춘 채로 남아 있어요"); }
    }, 1000) as unknown as number;
  }
  app.openTakeover = () => {
    // live: there is no server-browser hand-off yet; the student's account lives in 설정
    if (isLive(m())) { app.go("settings"); return; }
    const sh = must("#takeover");
    if (m().run.handoff.phase === "none" || m().run.handoff.phase === "resumed") { toast("이어받을 로그인이 없어요 · 세션 모두 유효"); return; }
    closing = false; sh.hidden = false; paintTakeover();
    const box = must("#toBox");
    if (innerWidth <= 760) anim(box, [{ transform: "translateY(100%)" }, { transform: "none" }], { dur: 500, ease: E.sheet });
    else anim(box, [{ opacity: 0, transform: "translateY(16px) scale(.985)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet });
    anim($(".sheet-scrim", sh), [{ opacity: 0 }, { opacity: 1 }], { dur: 200, ease: "linear" });
    life.timeout(() => $<HTMLButtonElement>("#toDone")?.focus(), 60);
  };
  function closeTakeover() {
    const sh = must("#takeover");
    if (sh.hidden || closing) return;
    closing = true; clearInterval(expT);
    const box = must("#toBox");
    anim($(".sheet-scrim", sh), [{ opacity: 1 }, { opacity: 0 }], { dur: 140, ease: "linear" });
    anim(box, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: innerWidth <= 760 ? "translateY(60%)" : "translateY(10px) scale(.99)" }], { dur: 245 })
      .finished.then(() => { sh.hidden = true; closing = false; }, () => { sh.hidden = true; closing = false; });
  }
  life.add(ctx.subscribe((vm, c) => {
    if (!c.scopes.includes("run") || must("#takeover").hidden) return;
    paintTakeover();
    if (vm.run.handoff.phase === "resumed") life.timeout(closeTakeover, reduced() ? 200 : 620);
  }));

  // ---------- agent panel (⌘J) ----------
  /** Live panel: the same sections, each drawing real data or core's reason for what is not connected yet. */
  function livePanelHTML(vm: ViewModel) {
    const av = vm.availability, reason = vm.run.session.reason, round = liveRound(vm.run);
    return `
      <section class="ap-sec"><h4 class="sec-s">지금</h4><div class="ap-now">${agentTP ? `<span class="dim">작업 중 · ${esc(agentLabel)}</span>` : `<span class="agent-pill idle"><span class="orb"></span>${esc(vm.mascot.word)}</span><p class="ap-sum">${esc(vm.run.summary)}</p>`}</div></section>
      <section class="ap-sec"><h4 class="sec-s">연결</h4><div class="ap-conn"><span class="ap-conn-t"><i class="sess${sessionOk(vm) ? " ok" : ""}" aria-hidden="true"></i>${esc(sessionLine(vm))}</span><button class="btn quiet sm" type="button" data-act="connections" data-lms-connections>${ICON("gear")}설정에서 보기</button></div>
        ${reason ? `<p class="ap-reason mono" title="서버가 보낸 사유 그대로">${esc(reason)}</p>` : ""}</section>
      <section class="ap-sec"><h4 class="sec-s">필요해요 <span class="mono" data-lms-count="needs">${esc(vm.needsCount.badge)}</span></h4>
        ${av.needs.state === "loading" ? unavailHTML(av.needs.reason) : vm.needs.map((n, i) => `<div class="ap-need${i === 0 ? " top" : ""}"><span class="mono rk">${n.rank}</span><div><b>${esc(n.title)}</b><small>${esc(n.why)}</small></div><button class="btn ${i === 0 ? "plate" : "quiet"} sm" type="button" data-need="${n.id}">${esc(n.primary)}</button></div>`).join("") || (av.needs.reason ? unavailHTML(av.needs.reason) : `<p class="dim">지금 필요한 건 없어요.</p>`)}
      </section>
      <section class="ap-sec"><h4 class="sec-s">수집 · ${esc(vm.run.verdict)}${round ? ` <span class="mono">${esc(vm.run.ratio)}</span>` : ""}</h4>${av.courses.state === "ok" ? vm.courses.map(c => { const why = liveWhy(c); return `<div class="ap-w">${sw(app, c.id)}<span>${esc(c.name)}${why ? `<small>${esc(why)}</small>` : ""}</span>${statusHTML(c)}</div>`; }).join("") : unavailHTML(av.courses.reason)}
        ${av.run.reason ? unavailHTML(av.run.reason) : ""}</section>
      <section class="ap-sec"><h4 class="sec-s">활동</h4>${vm.activity.map(a => `<div class="ap-log${a.undone ? " undone" : ""}"><span class="mono">${esc(a.time)}</span><span>${esc(a.text)}</span>${a.turn !== null && !a.undone ? `<button class="btn quiet sm" type="button" data-turn="${a.turn}">되돌리기</button>` : ""}</div>`).join("") || unavailHTML(av.agent.reason)}</section>
      <section class="ap-sec"><h4 class="sec-s">사용량</h4>${av.usage.state === "ok" ? `<p>${esc(av.usage.reason)}</p>` : unavailHTML(av.usage.reason)}</section>
      <section class="ap-sec readback-sec"><h4 class="sec-s">수집 기록</h4><div id="apReadback"></div></section>`;
  }
  function renderPanel() {
    const vm = m();
    if (isLive(vm)) { must("#apBody").innerHTML = livePanelHTML(vm); ctx.ui.renderReadback(must("#apReadback")); return; }
    const tools = vm.tools, allowed = tools.filter(t => t.allowed), locked = tools.filter(t => !t.allowed);
    must("#apBody").innerHTML = `
      <section class="ap-sec"><h4 class="sec-s">지금</h4><div class="ap-now">${agentTP ? `<span class="dim">작업 중 · ${esc(agentLabel)}</span>` : `<span class="agent-pill idle"><span class="orb"></span>${esc(vm.mascot.word)} · ${esc(vm.run.summary)}</span>`}</div></section>
      <section class="ap-sec"><h4 class="sec-s">연결</h4><div class="ap-conn"><span class="ap-conn-t"><i class="sess${sessionOk(vm) ? " ok" : ""}" aria-hidden="true"></i>${esc(sessionLine(vm))}</span><button class="btn quiet sm" type="button" data-act="connections" data-lms-connections>${ICON("link")}연결 열기</button></div></section>
      <section class="ap-sec"><h4 class="sec-s">필요해요 <span class="mono">${vm.needs.length}</span></h4>
        ${vm.needs.map((n, i) => `<div class="ap-need${i === 0 ? " top" : ""}"><span class="mono rk">${n.rank}</span><div><b>${esc(n.title)}</b><small>${esc(n.why)}</small></div><button class="btn ${i === 0 ? "plate" : "quiet"} sm" type="button" data-need="${n.id}">${esc(n.primary)}</button></div>`).join("") || `<p class="dim">지금 필요한 건 없어요.</p>`}
      </section>
      <section class="ap-sec"><h4 class="sec-s">수집 · run ${esc(vm.run.id)}</h4>${vm.courses.map(c => `<div class="ap-w">${sw(app, c.id)}<span>${esc(c.name)}</span>${statusHTML(c)}</div>`).join("")}</section>
      <section class="ap-sec"><h4 class="sec-s">활동</h4>${vm.activity.map(a => `<div class="ap-log${a.undone ? " undone" : ""}"><span class="mono">${esc(a.time)}</span><span>${esc(a.text)}</span>${a.turn !== null && !a.undone ? `<button class="btn quiet sm" type="button" data-turn="${a.turn}">되돌리기</button>` : ""}</div>`).join("")}</section>
      <section class="ap-sec"><h4 class="sec-s">권한</h4><div class="tool-map ap-map">
        <div class="tool-col">${allowed.map(t => `<div class="tool">${esc(t.name)}<div class="sub">${esc(t.detail)}</div></div>`).join("")}</div>
        <div class="center-agent"><b>에이전트</b><div class="sub">쓰기는 제안으로만</div></div>
        <div class="tool-col">${locked.map(t => `<div class="tool none">${ICON("lock")} ${esc(t.name)}<div class="sub">${esc(t.detail)} · 제출은 학생이 LMS에서</div></div>`).join("")}</div></div></section>
      <section class="ap-sec"><h4 class="sec-s">오늘 사용량</h4>
        <div class="meter">${vm.usage.parts.map((p, i) => `<span style="width:${p.fraction * 100}%" class="m${i + 1}"></span>`).join("")}</div>
        <div class="meter-l mono">${vm.usage.parts.map((p, i) => `<span><i class="m${i + 1}"></i>${esc(p.label)} US$${esc(p.amount)}</span>`).join("")}<span class="grow"></span><span>${esc(vm.usage.spent)} / ${esc(vm.usage.limit)}</span></div></section>
      <section class="ap-sec readback-sec"><h4 class="sec-s">수집 시연 · 합성 판독</h4><div id="apReadback"></div></section>`;
    ctx.ui.renderReadback(must("#apReadback"));
  }
  let panelBack: HTMLElement | null = null;
  app.togglePanel = force => {
    const p = must("#agentPanel"), shell = must("#b-app"), open = force ?? p.hidden;
    if (open === !p.hidden) { if (open) renderPanel(); return; }
    const active = document.activeElement;
    if (open) panelBack = active instanceof HTMLElement && active !== document.body && !p.contains(active) ? active : null;
    else { // focus inside the closing panel (or already on <body>) goes back to what opened it (WCAG 2.4.3)
      const back = panelBack; panelBack = null;
      if (!active || active === document.body || p.contains(active)) {
        if (back?.isConnected && !back.closest("[inert], [hidden]")) back.focus({ preventScroll: true }); else must("#views").focus({ preventScroll: true });
      }
    }
    if (open) { renderPanel(); p.hidden = false; shell.classList.add("panel-open"); anim(p, [{ opacity: 0, transform: "translateX(16px)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet }); }
    else { shell.classList.remove("panel-open"); anim(p, [{ opacity: 1 }, { opacity: 0, transform: "translateX(10px)" }], { dur: 245 }).finished.then(() => { p.hidden = true; }, () => { p.hidden = true; }); }
    life.timeout(() => { for (const mod of Object.values(app.mods)) mod.onChange(m(), { scopes: [], source: "effect" }); }, 380);
  };
  const composer = must<HTMLFormElement>("#apComposer");
  life.on(composer, "input", () => {
    const v = must<HTMLTextAreaElement>("textarea", composer).value.trim(), prev = must("#runPrev");
    prev.hidden = !v;
    if (v && isLive(m())) prev.innerHTML = `<span>${esc(m().availability.agent.reason)}</span>`;
    else if (v) prev.innerHTML = `<span class="ci-dots"><b></b><b></b></span><span>건드리는 것: ${/퀴즈|문제/.test(v) ? "보드 ‘기말 지도’ · 카드 3" : /정리|보드/.test(v) ? "보드 ‘기말 지도’" : "노트 ‘13주차 · 탄력성’"}</span><span class="mono">제안으로만</span>`;
  });
  life.on(composer, "submit", e => {
    e.preventDefault();
    const ta = must<HTMLTextAreaElement>("textarea", composer), q = ta.value.trim();
    if (!q) return;
    ta.value = ""; must("#runPrev").hidden = true;
    void runAgent(/퀴즈|문제/.test(q) ? "quiz" : /정리|보드/.test(q) ? "tidy" : "note", q, null);
  });

  // ---------- agent entry points shared by ⌘K and the panel ----------
  async function runAgent(kind: "quiz" | "tidy" | "note" | "date", q: string, row: HTMLElement | null) {
    // live: no agent to run yet — say so plainly instead of a scripted think pill and a proposal that never comes
    if (isLive(m())) { closeCmd(); toast(esc(m().availability.agent.reason)); return; }
    const label = { quiz: "퀴즈 3 범위 읽는 중", tidy: "보드 읽는 중", note: "노트·공지 읽는 중", date: "강의 전사 찾는 중" }[kind];
    let tp: ThinkPill | null = null;
    if (row) { row.classList.add("running"); row.innerHTML = `<span class="ck-think"></span>`; tp = thinkPill(must(".ck-think", row), label); }
    app.setAgent(true, label);
    await sleep(reduced() ? 250 : 900);
    tp?.done(kind === "quiz" ? "보드에 카드 3장 제안" : kind === "tidy" ? "시작할게요" : kind === "date" ? "후보를 캘린더에 뒀어요" : "노트에 AI 블록 제안");
    await sleep(reduced() ? 120 : 380);
    closeCmd(); app.setAgent(false);
    if (kind === "date") { app.go("calendar"); return; }
    if (kind === "note") { app.go("notes", "lec13"); life.timeout(() => app.hooks.noteAI?.(/퀴즈|문제/.test(q) ? "note-quiz" : /이어/.test(q) ? "note-continue" : "note-summary"), 420); return; }
    app.go("board");
    life.timeout(() => (kind === "tidy" ? app.hooks.tidy?.() : app.hooks.quiz?.(q)), 520);
  }

  // ---------- ⌘K (M7) ----------
  interface Cmd { g: string; t: string; s?: string; ic: string; k: string; run?: () => void; agent?: "quiz" | "tidy" | "note" | "date"; q?: string }
  let cmdIdx = 0, cmdRows: Cmd[] = [];
  const toggleTheme = (btn: HTMLElement | null) => {
    const next = ctx.ui.theme() === "light" ? "dark" : "light";
    const apply = () => ctx.actions.prefs.setTheme(next);
    if (!btn) { apply(); return; }
    const vt = startVT(apply);
    if (!vt) { apply(); return; }
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    vt.ready.then(() => {
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] }, { duration: 520, easing: E.out, pseudoElement: "::view-transition-new(root)" });
      btn.querySelector(next === "light" ? ".moon" : ".sun")?.animate([{ transform: "rotate(-90deg) scale(.4)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 420, easing: E.out });
    }, () => undefined);
  };
  const toggleMotion = () => {
    const next = m().prefs.motion === "reduced" ? "system" : "reduced";
    ctx.actions.prefs.setMotion(next);
    toast(next === "reduced" ? "모션 줄이기 켬 · 이동·회전 없이 짧은 페이드만" : "모션 줄이기 끔 · 시스템 설정을 따라요");
  };
  const go = NAV.map(([v, ic, k]): Cmd => ({ g: "이동", t: VIEW_NAME[v], ic, k, run: () => app.go(v) }));
  /** Live ⌘K: real destinations and the student's own tools; the agent row says it is not connected yet. */
  function liveCommands(vm: ViewModel): Cmd[] {
    const note = vm.notes.pages[vm.notes.defaultId], why = () => toast(esc(m().availability.agent.reason));
    return [
      { g: "최근", t: vm.board.title, s: "보드", ic: "board", k: "", run: () => app.go("board") },
      ...(note ? [{ g: "최근", t: note.title, s: "노트", ic: "notes", k: "", run: () => app.go("notes", note.id) }] : []),
      { g: "에이전트에게 묻기", t: "에이전트 제안", s: "아직 연결 전", ic: "agent", k: "", run: why },
      ...go,
      { g: "실행", t: "설정 · 학생 계정 연결", ic: "link", k: "", run: () => ctx.ui.openConnections() },
      { g: "실행", t: "자료 추가 · 공지나 강의노트 붙여넣기", ic: "plus", k: "", run: () => ctx.actions.materials.openAdd() },
      { g: "실행", t: "자료함 열기", s: `${vm.materials.length}개`, ic: "notes", k: "", run: () => ctx.actions.materials.open("") },
      { g: "실행", t: "테마 바꾸기", ic: "sun", k: "", run: () => toggleTheme($(".theme-btn")) },
      { g: "실행", t: vm.prefs.motion === "reduced" ? "모션 줄이기 끄기" : "모션 줄이기", ic: "pause", k: "", run: toggleMotion },
    ];
  }
  function commands(): Cmd[] {
    const vm = m(), failed = vm.courses.filter(c => c.status === "failed");
    if (isLive(vm)) return liveCommands(vm);
    const login = vm.run.handoff.phase === "waiting";
    return [
      { g: "최근", t: vm.board.title, s: "보드", ic: "board", k: "", run: () => app.go("board") },
      { g: "최근", t: vm.notes.pages[vm.notes.defaultId]?.title ?? "강의 노트", s: "노트", ic: "notes", k: "", run: () => app.go("notes", vm.notes.defaultId) },
      // the agent group sits right under 최근, so the first ↓ from an empty ⌘K reaches it (judge note on trial B)
      { g: "에이전트에게 묻기", t: "퀴즈 3 범위로 연습문제 3개 만들어 줘", ic: "agent", k: "↵", agent: "quiz" },
      { g: "에이전트에게 묻기", t: `${vm.board.title} 보드 정리 맡기기`, ic: "agent", k: "⌘↵", agent: "tidy" },
      { g: "에이전트에게 묻기", t: "13주차 노트 요약해 줘", ic: "agent", k: "", agent: "note" },
      { g: "에이전트에게 묻기", t: "쪽지시험 날짜 후보 보여 줘", ic: "agent", k: "", agent: "date" },
      ...go,
      { g: "실행", t: "자료 추가 · 공지나 강의노트 붙여넣기", ic: "plus", k: "", run: () => ctx.actions.materials.openAdd() },
      { g: "실행", t: "자료함 열기", s: `${vm.materials.length}개`, ic: "notes", k: "", run: () => ctx.actions.materials.open("") },
      { g: "실행", t: "연결 · 학교 계정과 세션", ic: "link", k: "", run: () => ctx.ui.openConnections() },
      ...(login ? [{ g: "실행", t: "로그인 이어받기", ic: "lock", k: "", run: () => app.openTakeover() }] : []),
      ...failed.map((c): Cmd => ({ g: "실행", t: `다시 수집 · ${c.name}만`, ic: "retry", k: "", run: () => app.retry(c.id) })),
      { g: "실행", t: "테마 바꾸기", ic: "sun", k: "", run: () => toggleTheme($(".theme-btn")) },
      { g: "실행", t: vm.prefs.motion === "reduced" ? "모션 줄이기 끄기" : "모션 줄이기", ic: "pause", k: "", run: toggleMotion },
    ];
  }
  function cmdList(q: string): Cmd[] {
    const qq = q.trim();
    const list = commands().filter(c => !qq || (c.t + (c.s ?? "")).includes(qq) || c.g.includes(qq));
    if (qq && isLive(m())) { if (!list.some(c => c.g === "에이전트에게 묻기")) list.push({ g: "에이전트에게 묻기", t: `“${qq}”`, s: "아직 연결 전", ic: "agent", k: "", run: () => toast(esc(m().availability.agent.reason)) }); }
    else if (qq && !list.some(c => c.agent)) list.push({ g: "에이전트에게 묻기", t: `“${qq}”`, ic: "agent", k: "↵", agent: /정리/.test(qq) ? "tidy" : /노트|요약/.test(qq) ? "note" : "quiz", q: qq });
    return list;
  }
  const runPreview = (c: Cmd) => `<span class="ci-chip"><span class="ci-dots"><b></b><b></b><b></b></span><span>건드리는 것: ${c.agent === "tidy" ? "보드 ‘기말 지도’" : c.agent === "note" ? "노트 ‘13주차 · 탄력성’" : c.agent === "date" ? "캘린더 후보" : "보드 ‘기말 지도’ · 카드 3"}</span><span>근거: 퀴즈 3 공지 · ▶ 31:05</span></span><span class="dim cmdk-note">제안으로만 놓여요 · ↵ 수락 / Esc 거절</span>`;
  function renderCmd(q: string, animate = false) {
    const host = must("#cmdkList");
    const before = new Map($$(".ck-row", host).map(r => [r.dataset.key, r.getBoundingClientRect()]));
    cmdRows = cmdList(q); cmdIdx = clamp(cmdIdx, 0, Math.max(0, cmdRows.length - 1));
    let out = "", g: string | null = null;
    cmdRows.forEach((c, i) => {
      if (c.g !== g) { g = c.g; out += `<div class="ck-g">${esc(g)}</div>`; }
      out += `<div class="ck-row${c.agent ? " agent" : ""}" role="option" data-i="${i}" data-key="${esc(c.t)}" aria-selected="${i === cmdIdx}"><span class="ck-ic">${ICON(c.ic)}</span><span class="ck-t">${esc(c.t)}${c.s ? `<small>${esc(c.s)}</small>` : ""}</span>${c.k ? `<kbd>${c.k}</kbd>` : ""}</div>`;
    });
    host.innerHTML = `<span class="ck-hl" aria-hidden="true"></span>` + (out || `<p class="ck-empty">찾는 게 없어요</p>`);
    if (animate && !reduced()) $$(".ck-row", host).forEach(r => { const f = before.get(r.dataset.key); if (!f) return; const dy = f.top - r.getBoundingClientRect().top; if (Math.abs(dy) > .5) anim(r, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { dur: 280, ease: E.io, fill: "none" }); });
    moveHl(false);
  }
  function moveHl(animated: boolean) {
    const row = $<HTMLElement>(`.ck-row[data-i="${cmdIdx}"]`), hl = $<HTMLElement>(".ck-hl");
    $$(".ck-row").forEach(r => r.setAttribute("aria-selected", String(r === row)));
    const prev = must("#cmdkPrev"), cur = cmdRows[cmdIdx];
    prev.hidden = !(cur?.agent); if (cur?.agent) prev.innerHTML = runPreview(cur);
    if (!row || !hl) { if (hl) hl.style.opacity = "0"; return; }
    hl.style.opacity = "1"; hl.style.transition = animated && !reduced() ? "transform 100ms var(--ease-out), height 100ms var(--ease-out)" : "none";
    hl.style.transform = `translateY(${row.offsetTop}px)`; hl.style.height = row.offsetHeight + "px";
    row.scrollIntoView({ block: "nearest" });
  }
  let cmdBack: HTMLElement | null = null, cmdOpen = false;
  app.openCmd = from => {
    const ck = must("#cmdk");
    if (!ck.hidden) return;
    cmdOpen = true;
    const active = document.activeElement;
    cmdBack = from ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    ck.hidden = false; must<HTMLInputElement>("#cmdkInput").value = ""; cmdIdx = 0; renderCmd("");
    const box = must(".cmdk-box");
    if (from && !reduced()) {
      const b = from.getBoundingClientRect(), r = box.getBoundingClientRect();
      box.style.transformOrigin = `${b.left + b.width / 2 - r.left}px ${b.top + b.height / 2 - r.top}px`;
      anim(box, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: 200, ease: E.sheet });
    } else anim(box, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" });
    anim($(".cmdk-scrim"), [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" });
    must<HTMLInputElement>("#cmdkInput").focus();
  };
  /** Closes and gives focus back to what had it when the palette opened (WCAG 2.4.3), else to the views. */
  function closeCmd() {
    const ck = must("#cmdk");
    if (ck.hidden || !cmdOpen) return; // Esc reaches the input and the document: close (and give focus back) once
    cmdOpen = false;
    const back = cmdBack; cmdBack = null;
    if (back?.isConnected && !back.closest("[inert]")) back.focus({ preventScroll: true }); else must("#views").focus({ preventScroll: true });
    anim($(".cmdk-box"), [{ opacity: 1 }, { opacity: 0 }], { dur: 140 });
    anim($(".cmdk-scrim"), [{ opacity: 1 }, { opacity: 0 }], { dur: 140, ease: "linear" }).finished.then(() => { ck.hidden = true; }, () => { ck.hidden = true; });
  }
  function runCmd(i: number) {
    const c = cmdRows[i];
    if (!c) return;
    if (!c.agent) { closeCmd(); c.run?.(); return; }
    void runAgent(c.agent, c.q ?? c.t, $<HTMLElement>(`.ck-row[data-i="${i}"]`));
  }
  const input = must<HTMLInputElement>("#cmdkInput");
  life.on(input, "input", () => { cmdIdx = 0; renderCmd(input.value, true); });
  life.on(input, "keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); cmdIdx = clamp(cmdIdx + (e.key === "ArrowDown" ? 1 : -1), 0, cmdRows.length - 1); moveHl(true); }
    else if (e.key === "Enter") { e.preventDefault(); runCmd(cmdIdx); }
    else if (e.key === "Escape") { e.preventDefault(); closeCmd(); }
  });
  const list = must("#cmdkList");
  life.on(list, "pointermove", e => { const r = closest<HTMLElement>(e, ".ck-row"); if (r && Number(r.dataset.i) !== cmdIdx) { cmdIdx = Number(r.dataset.i); moveHl(true); } });
  life.on(list, "click", e => { const r = closest<HTMLElement>(e, ".ck-row"); if (r) runCmd(Number(r.dataset.i)); });

  // ---------- clicks ----------
  life.on(app.root, "click", e => {
    const go = closest<HTMLElement>(e, "[data-go]");
    if (go?.dataset.go) { app.go(go.dataset.go as ViewId); return; }
    const need = closest<HTMLElement>(e, "[data-need]");
    if (need) { actNeed(need.dataset.need ?? "", need); return; }
    const turn = closest<HTMLElement>(e, "[data-turn]");
    if (turn) { const ok = ctx.actions.agent.undo(Number(turn.dataset.turn)); toast(ok ? "에이전트 실행 한 번을 통째로 되돌렸어요" : "되돌릴 수 없어요 · 이미 되돌렸어요"); return; }
    const b = closest<HTMLElement>(e, "[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "cmdk") app.openCmd(b);
    else if (a === "cmdk-close") closeCmd();
    else if (a === "panel") app.togglePanel();
    else if (a === "panel-close") app.togglePanel(false);
    else if (a === "theme") toggleTheme(b);
    else if (a === "takeover") app.openTakeover(b);
    else if (a === "takeover-close") closeTakeover();
    else if (a === "takeover-done") ctx.actions.run.confirmLogin();
    else if (a === "needs-queue") app.togglePanel(true);
    else if (a === "needs-first") { const n = m().needs[0]; if (n) actNeed(n.id, b); else app.togglePanel(true); }
    else if (a === "connections") ctx.ui.openConnections();
    else if (a === "mat-add") ctx.actions.materials.openAdd();
    else if (a === "mat-lib") ctx.actions.materials.open("");
    else if (a === "rail") { userRail = !must("#b-app").classList.contains("rail-mode"); must("#b-app").classList.toggle("rail-mode", userRail); life.timeout(moveNavInd, 300); }
  });
  function actNeed(id: string, from: HTMLElement) {
    const n = m().needs.find(x => x.id === id);
    if (!n) return;
    if (n.target.kind === "handoff") app.openTakeover(from);
    else if (n.target.kind === "view") { app.togglePanel(false); app.go(n.target.view, n.target.sub ?? null); }
    else if (n.target.kind === "connect") { app.togglePanel(false); ctx.ui.openConnect(from); }
    else toast(esc(n.target.label));
  }

  // ---------- keys ----------
  let gChord = 0;
  life.on(document, "keydown", e => {
    const t = e.target instanceof Element ? e.target : null;
    const typing = !!t?.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']");
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (document.querySelector("dialog[open]")) return; // the shared core dialogs own the keyboard while open
    if (mod && k === "k") { e.preventDefault(); must("#cmdk").hidden ? app.openCmd() : closeCmd(); return; }
    if (mod && k === "j") { e.preventDefault(); app.togglePanel(); return; }
    if (e.key === "Escape") {
      if (!must("#cmdk").hidden) { closeCmd(); return; }
      if (!must("#takeover").hidden) { closeTakeover(); return; }
      if (!must("#agentPanel").hidden) { e.preventDefault(); app.togglePanel(false); return; } // as a, c and d
    }
    if (typing || !must("#cmdk").hidden || !must("#takeover").hidden) return;
    if (app.mods[app.view]?.key?.(e)) return;
    if (e.key === "/") { e.preventDefault(); app.openCmd(); return; }
    if (e.key === "[") { $<HTMLElement>("[data-act='rail']")?.click(); return; }
    if (gChord && Date.now() - gChord < 900) {
      gChord = 0;
      const v = ({ t: "today", b: "board", n: "notes", c: "calendar", k: "courses", s: "settings" } as Record<string, ViewId>)[k];
      if (v) { e.preventDefault(); app.go(v); }
      return;
    }
    if (k === "g" && !mod) gChord = Date.now();
  });

  return { paint: paintChrome, show, moveNavInd };
}
