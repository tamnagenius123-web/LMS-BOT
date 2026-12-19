// Option C 「크롬」 — shell from trial C index.html + js/app.js + js/core.js router: sidebar with the sliding
// nav pill, top bar with the now-stamp and the agent thinking pill, phone tab bar, view switching through the
// hash router (#today …), the theme spread (M10), the 모션 줄이기 toggle and global keys (⌘K, ⌘J, G-chords, ⌘Z).
import { mascotEl, setMascot } from "../../core/mascot.js";
import type { CourseView, NeedKey, ViewId, ViewModel } from "../../core/types.js";
import type { AppC } from "./app.js";
import { studentInboxBadge, studentInboxLabel } from "../../live/inbox.js";
import { $, $$, anim, closest, cState, E, esc, glyph, I, must, ORDER, reduced, viewTransition } from "./kit.js";

export const VIEWS: ViewId[] = ["today", "board", "notes", "calendar", "courses", "settings"];
const TITLES: Record<ViewId, string> = { today: "오늘", board: "보드", notes: "노트", calendar: "캘린더", courses: "과목", settings: "설정" };
const NAV_ICON: Record<ViewId, string> = {
  today: '<path d="M2.5 7.5 8 3l5.5 4.5V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5z"/><path d="M6.5 13.5v-3h3v3"/>',
  board: '<rect x="2" y="2.5" width="12" height="11" rx="2"/><rect x="4.5" y="5" width="3.5" height="3" rx=".5"/><path d="M9.5 9.5 11.5 11"/>',
  notes: '<path d="M4 2.5h5.5l2.5 2.5v8.5H4z"/><path d="M6 7.5h4M6 10h4"/>',
  calendar: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
  courses: '<path d="M2.5 4.5 8 2.5l5.5 2L8 6.5z"/><path d="M4.5 5.5v3.5c0 1.1 1.6 2 3.5 2s3.5-.9 3.5-2V5.5"/>',
  settings: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4"/>',
};
const KEY: Record<ViewId, string> = { today: "G T", board: "G B", notes: "G N", calendar: "G C", courses: "G K", settings: "G S" };

/** `live`: the normal URL. The sidebar's person is the student's own account (no synthetic name) and the pinned note
 *  appears only when the student has a note. DP03.3 regions: the side nav and the tab bar are both `nav` (core uses the
 *  visible one); the agent pill, which holds the one mascot, is `agent`. */
export function shellHTML(live = false): string {
  return `<a class="skip" href="#c-views">본문으로 건너뛰기</a>
  <div class="app" id="c-app">
    <aside class="side" aria-label="사이드바">
      <div class="logo"><span class="logo-mark" aria-hidden="true"></span><span class="logo-word">LMS-BOT</span></div>
      <button class="side-search" id="c-side-search" type="button" aria-label="찾기 · 실행 · 묻기 (⌘K)">${I.search}<span>찾기 · 실행 · 묻기</span><kbd>⌘K</kbd></button>
      <nav class="nav" aria-label="주 메뉴" data-lms-region="nav"><span class="nav-ind" aria-hidden="true"></span>
        ${VIEWS.map(v => `<a href="#${v}" data-view="${v}" aria-labelledby="c-nav-${v}${v === "today" ? " c-nav-count" : ""}"><svg viewBox="0 0 16 16">${NAV_ICON[v]}</svg><span class="lbl" id="c-nav-${v}">${TITLES[v]}</span>${v === "today" ? '<span class="count" id="c-nav-count"></span>' : `<kbd class="k">${KEY[v]}</kbd>`}</a>`).join("")}
      </nav>
      <div><div class="side-h">고정</div><div class="side-list">
        <a href="#board"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="1.5" width="9" height="9" rx="2"/></svg><span class="grow" id="c-pin-board"></span></a>
        <a href="${live ? "#notes" : "#notes/lec13"}" id="c-pin-note-a"${live ? " hidden" : ""}><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 1.5h4l2 2v7H3z"/></svg><span class="grow" id="c-pin-note"></span></a>
        <button type="button" data-mat-lib><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.5 3.5h9v7h-9zM3.5 1.5h5"/></svg><span class="grow">내 자료함</span><span class="t-mono muted" id="c-mat-n"></span></button>
      </div></div>
      <div><div class="side-h" id="c-side-h"></div><div class="side-list" id="c-side-courses"></div>
        <div class="side-list side-sum"><a href="#courses"><span class="grow" id="c-side-sum"></span>${I.arrow}</a></div></div>
      <div class="side-foot">
        <button class="need-pill" id="c-need-pill" type="button" aria-label="필요해요 큐 열기"><span class="dot"></span><span class="lbl">필요해요</span><span class="count" id="c-need-count" data-lms-count="needs"></span></button>
        <button class="acct" type="button" id="c-acct" data-c-conn data-lms-connections title="${live ? "설정 열기 · 학생 계정과 LMS 세션" : "연결 열기 · LMS 연결과 세션"}"><span class="avatar-px" aria-hidden="true">${live ? "나" : "하"}<span class="sess" id="c-sess"></span></span><span class="who"><b>${live ? "내 학생 계정" : "하린"}</b><span id="c-acct-sub"></span></span><span class="rail-cap" aria-hidden="true">연결</span></button>
        <div class="side-tools">
          <button class="icon-btn" id="c-theme-btn" type="button" aria-label="테마 바꾸기" title="테마 바꾸기"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" id="c-theme-ic"><circle cx="8" cy="8" r="3.2"/><g class="rays"><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" stroke-linecap="round"/></g></svg></button>
          <button class="icon-btn" id="c-reduce-btn" type="button" aria-pressed="false" aria-label="모션 줄이기" title="모션 줄이기"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 8h3l1.5-3 3 6L11 8h3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <button class="btn-link side-add" type="button" data-mat-add>+ 자료 추가</button>
        </div>
      </div>
    </aside>
    <main class="main" id="c-main" aria-label="본문">
      <header class="topbar">
        <div class="crumb"><b id="c-crumb"></b><span class="t-mono ks" id="c-stamp"></span><span class="demo-chip" id="c-demo"></span></div>
        <div class="top-r">
          <a class="next-chip" id="c-next" href="#calendar"></a>
          <button class="think" id="c-think" type="button" data-lms-connections-via data-lms-region="agent" aria-label="에이전트 패널 열기 (⌘J)"><span id="c-mascot"></span><b class="word" id="c-think-w" data-c-mascot-word></b><span class="lbl" id="c-think-lbl"></span><span class="t-mono" id="c-think-t"></span></button>
          <button class="icon-btn" id="c-top-search" type="button" aria-label="찾기 (⌘K)">${I.search}</button>
        </div>
      </header>
      <div class="views" id="c-views" tabindex="-1">
        ${VIEWS.map(v => `<section class="view" data-view="${v}" id="v-${v}" aria-label="${TITLES[v]}"></section>`).join("")}
      </div>
    </main>
    <aside class="apanel" id="c-apanel" aria-label="에이전트 패널" inert></aside>
  </div>
  <nav class="tabbar" aria-label="탭" data-lms-region="nav">
    ${VIEWS.map(v => `<a href="#${v}" data-view="${v}"><svg viewBox="0 0 16 16">${NAV_ICON[v]}</svg>${TITLES[v]}${v === "today" ? '<span class="count need" id="c-tab-need" data-lms-count="needs"></span>' : ""}</a>`).join("")}
  </nav>
  <div class="cmdk-scrim" id="c-cmdk" hidden></div>
  <div class="sheet-scrim" id="c-takeover" hidden></div>
  <div class="toasts" id="c-toasts" aria-live="polite"></div>`;
}

/** The agent as core's availability.agent states it (live-model: ok once the student's generation route is ready).
 *  One reader for the top-bar pill, the ⌘J panel, ⌘K and 설정, so no surface says 연결 전 while core says ready.
 *  Preview: the story's scripted agent is always available. */
export interface AgentState { tone: "ok" | "unavailable" | "checking"; word: string; reason: string }
export function agentState(m: ViewModel): AgentState {
  const a = m.availability.agent;
  if (m.source !== "live") return { tone: "ok", word: "제안 가능", reason: a.reason };
  if (m.loading || a.state === "loading") return { tone: "checking", word: "확인 중", reason: a.reason || "에이전트 상태를 확인하고 있어요" };
  if (a.state === "ok") return { tone: "ok", word: "제안 요청 가능", reason: a.reason };
  // core says which: generation read but not ready (준비 전) or no agent read at all (연결 전); the word follows it
  return { tone: "unavailable", word: /준비 전/.test(a.reason) ? "준비 전" : "연결 전", reason: a.reason };
}

/** What the agent is doing right now, from the model (never a made-up transcription); the ⌘J panel's 지금 line. */
export function agentNow(m: ViewModel): { label: string; t: string; working: boolean } {
  // live: no agent run is reported, so it never claims to be working or resting until a scheduled run
  if (m.source === "live") return { label: m.loading ? "학생 계정 확인 중" : `에이전트 ${agentState(m).word}`, t: "", working: m.loading };
  const hand = m.run.handoff.phase, busy = m.courses.find(c => c.status === "collecting" || c.status === "verifying");
  if (m.loading) return { label: "수집 중 · 끝난 과목부터", t: m.run.ratio, working: true };
  if (hand === "verifying") return { label: "확인 중 · 로그인 세션", t: m.run.ratio, working: true };
  if (busy) return { label: `${busy.statusWord} · ${busy.name}`, t: m.run.ratio, working: true };
  if (hand === "waiting") return { label: "기다리는 중 · 로그인", t: m.run.handoff.wait, working: false };
  if (m.proposals.some(p => p.pending)) return { label: "제안 확인 대기", t: String(m.proposals.reduce((n, p) => n + p.pending, 0)), working: false };
  return { label: "쉬는 중", t: "다음 07:30", working: false };
}

const WAITS_ON: Partial<Record<NeedKey, string>> = { login: "로그인 이어받기", draft: "복습 노트 확인", candidate: "날짜 고르기" };
/** The top-bar pill's detail beside core's status word (ViewModel.mascot.word): what the agent is on, or what it waits
 *  for. `t` stays empty unless the text right before it says what it counts. */
export function agentDetail(m: ViewModel): { text: string; t: string } {
  if (m.source === "live") {
    // live: what the student can do next (always in settings), else the collection word core states; no schedule
    if (m.loading) return { text: "학생 계정", t: "" }; // beside core's word 확인 중: '확인 중 · 학생 계정', never twice
    // beside core's status word, never the same word twice ('수집 완료 · 수집 완료'): then what is still unknown
    return { text: m.needs[0]?.primary ?? (m.run.label !== m.mascot.word ? m.run.label : "새 항목은 모름"), t: "" };
  }
  const hand = m.run.handoff.phase, top = m.needs[0], busy = m.courses.find(c => c.status === "collecting" || c.status === "verifying");
  const pending = m.proposals.reduce((n, p) => n + p.pending, 0);
  if (m.loading) return { text: "수집 · 끝난 과목부터", t: m.run.ratio };
  if (hand === "verifying") return { text: "로그인 세션 확인", t: "" };
  if (m.mascot.pose === "waiting-you" && top) return { text: WAITS_ON[top.key] ?? top.primary, t: top.key === "login" ? m.run.handoff.wait : "" };
  if (busy) return { text: `${busy.name} · ${busy.statusWord}`, t: "" };
  if (m.run.phase === "failed") return { text: "학교 서버 응답 없음 · 다음 07:30", t: "" };
  if (pending) return { text: `제안 ${pending}개 확인 대기`, t: "" };
  return { text: "쉬는 중 · 다음 07:30", t: "" };
}

/** The LMS session as core's run.session states it (valid only after a fresh collection; a run the school server
 *  never answered says nothing about it: 확인 못 함, never 유효). This only picks c's words and tones. */
export function lmsSession(m: ViewModel): { tone: "ok" | "need" | "run" | "unknown"; word: string } {
  switch (m.run.session.state) {
    case "valid": return { tone: "ok", word: "유효" };
    case "expired": return { tone: "need", word: "로그인 필요" };
    case "checking": return { tone: "run", word: "확인 중" };
    case "unknown": return { tone: "unknown", word: "확인 못 함" };
  }
}
/** The student account as one state for 설정, the sidebar account row and ⌘J. Live: read from core's account need
 *  (live-model needsFor names each connection outcome with a stable id); `action` is set only where a control works:
 *  'connect' opens core's connection gate, 'settings' the account panel's own 다시 확인. needs_user_action has no app
 *  hand-off yet (issue #833), so it gets precise guidance and no button. */
export interface AccountState { tone: "ok" | "need" | "checking" | "unknown"; word: string; guide: string; action: "connect" | "settings" | null; label: string }
export function accountState(m: ViewModel): AccountState {
  if (m.source !== "live") {
    const s = lmsSession(m);
    return { tone: s.tone === "run" ? "checking" : s.tone, word: `미리보기 · LMS 세션 ${s.word}`, guide: "데모는 실제 계정과 연결되지 않아요.", action: null, label: "" };
  }
  const n = m.needs.find(x => x.id.startsWith("need-account-"));
  if (!n) return m.loading || m.availability.needs.state === "loading"
    ? { tone: "checking", word: "확인 중", guide: "학생 계정 상태를 확인하고 있어요.", action: null, label: "" }
    : { tone: "ok", word: "연결됨", guide: "학교 로그인이 확인된 학생 계정이에요.", action: null, label: "" };
  const label = n.primary; // core's own button wording ('다시 연결하러 가기', '로그인 다시 확인하러 가기' …)
  switch (n.id) {
    case "need-account-connect": return { tone: "need", word: "연결 전", guide: `${n.why} · ${n.consequence}`, action: "connect", label };
    case "need-account-rejected": return { tone: "need", word: "로그인 거부됨", guide: `서버가 알려 준 사유 · ${n.why}`, action: "connect", label };
    case "need-account-action": return { tone: "need", word: "직접 확인 필요",
      guide: `${n.why} · 학교 로그인 페이지에서 남은 확인을 직접 마친 뒤, 학생 계정 칸의 다시 확인을 눌러 주세요 · 이 단계를 앱이 이어받는 기능은 아직 없어요`, action: null, label };
    case "need-account-reauth": case "need-account-relogin": return { tone: "need", word: "다시 인증 필요", guide: `${n.why} · ${n.consequence}`, action: "connect", label };
    case "need-account-verify": return { tone: "unknown", word: "로그인 확인 못 함", guide: `${n.why} · ${n.consequence}`, action: "connect", label };
    case "need-account-unreadable": return { tone: "unknown", word: "상태 모름", guide: `${n.why} · ${n.consequence}`, action: "settings", label };
    default: return { tone: n.key === "account" ? "need" : "unknown", word: n.chip, guide: `${n.why} · ${n.consequence}`, action: n.target.kind === "connect" ? "connect" : "settings", label };
  }
}

const usd = (s: string) => s.startsWith("US$") ? s : `US$${s}`;
const amount = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
/** The daily usage as core states it, for ⌘J and 설정: settled spend against the configured daily cap on the LCD
 *  (role=meter, pixel numerals, lime fill only on the dark panel), one segment per route. Only figures core has are
 *  drawn: the enforced cap with 기본/설정된 한도 (BK04.1), and a status line when a paid call stopped at it; no reading →
 *  모름 with core's reason, never US$0. Core's reason line (day,
 *  reserved amount) stays below the meter, since the reserved amount is only in that sentence. */
export function usageHTML(m: ViewModel): string {
  // U75: the stale sentence has its own status line here, so the reason line below does not repeat it
  const u = m.usage, a = m.availability.usage, why = (t: string) => (t = u.stale ? t.replace(" · " + u.stale, "") : t)
    ? `<p class="t-cap muted use-why">${esc(t)}</p>` : "";
  if (a.state === "loading") return `<div class="use use-none"><span class="tag line">확인 중</span></div>${why(a.reason)}`;
  if (a.state !== "ok") return `<div class="use use-none"><span class="tag line">모름</span></div>${why(a.reason)}`;
  // BK04.1: the enforced cap is always a figure, with whether it is the default or a configured one
  const src = u.capLabel ? ` <span class="use-src">${esc(u.capLabel)}</span>` : "";
  const stop = u.capReached ? `<p class="use-stop" role="status">${esc(u.capReached)}</p>` : "";
  // U75: a failed re-read keeps the last figures on screen and says, in the same status style, that they may be old
  const stale = u.stale ? `<p class="use-stop use-stale" role="status">${esc(u.stale)}</p>` : "";
  if (!/\d/.test(u.spent)) return `<div class="use use-none"><span class="tag line">${esc(u.spent)}</span>${/\d/.test(u.limit) ? `<span class="use-cap">일일 한도 <span class="num">${esc(u.limit)}</span>${src}</span>` : ""}</div>${stale}${why(a.reason)}`;
  const pct = Math.round(Math.min(1, Math.max(0, u.fraction)) * 100);
  // the reserved (not yet settled) amount, only when core reports it (DP04.5 usage.held / heldFraction): its own segment
  // after the settled ones, and in the label; never a zero or a guess when the fields are absent
  const held = u.held && /\d/.test(u.held) ? u.held : null;
  const heldPct = held && u.heldFraction !== undefined ? Math.round(Math.min(1, Math.max(0, u.heldFraction)) * 1000) / 10 : null;
  const head = `<div class="use-fig"><span class="lcd-num use-spent">${esc(u.spent)}</span><span class="use-cap">/ <span class="num">${esc(u.limit)}</span>${src}</span></div>`;
  const bar = `<div class="use-meter" role="meter" aria-label="오늘 사용량" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="정산 ${esc(u.spent)}${held ? ` · 예약 ${esc(held)}` : ""} · 일일 한도 ${esc(u.limit)}${u.capLabel ? ` (${esc(u.capLabel)})` : ""}">${u.parts.map(p => `<span style="width:${Math.round(Math.min(1, p.fraction) * 1000) / 10}%"></span>`).join("")}${heldPct ? `<span class="held" style="width:${heldPct}%"></span>` : ""}</div>`;
  const left = Math.max(0, amount(u.limit) - amount(u.spent) - (held ? amount(held) : 0));
  const legend = `<div class="use-l">${u.parts.map(p => `<span>${esc(p.label)} <span class="num">${esc(usd(p.amount))}</span></span>`).join("")}${held ? `<span class="use-held">예약 <span class="num">${esc(held)}</span></span>` : ""}<span>${u.stale ? "남음(최신 아님)" : "남음"} <span class="num">US$${left.toFixed(2)}</span></span></div>`;
  return `<div class="use lcd">${head}${bar}</div>${stop}${stale}${legend}${m.source === "live" ? why(a.reason) : '<p class="t-cap muted use-why">미리보기 · 합성 사용량</p>'}`;
}

/** The school server did not answer this run at all: no school session can be claimed valid. */
export const schoolSilent = (m: ViewModel) => m.run.collected === 0 && m.run.counts.failed > 0 && m.run.handoff.phase === "none";

/** Live: today's meetings from the timetable (weekday and period wording only; never a clock time). */
export function todayMeetings(m: ViewModel): { course: CourseView; period: string; timed: boolean }[] {
  if (m.availability.courses.state !== "ok") return [];
  return m.courses.flatMap(c => c.meetings.filter(x => x.day === m.clock.dayIndex).map(x => ({ course: c, period: x.period, timed: !!x.start })));
}
/** Live: what the timetable can say about today, in one short phrase (the next-class chip, the 오늘 수업 pane). */
export function timetableWord(m: ViewModel): string {
  const s = m.availability.courses.state;
  return s === "loading" ? "시간표 확인 중" : s === "empty" ? "시간표 없음" : s === "unavailable" ? "시간표 모름" : "시간표상 오늘 수업 없음";
}
/** Live: a count only the timetable knows (모름 while it cannot be read; 0 only when it answered with none). */
export const courseCount = (m: ViewModel): string =>
  m.availability.courses.state === "ok" || m.availability.courses.state === "empty" ? `${m.courses.length}과목` : "과목 모름";
/** Live, no course list yet: the sidebar's one row says the short timetable word and keeps core's full reason for its
 *  title (the 오늘 hero is the one place that names the cause). */
export const sideNoneWords = (m: ViewModel): { text: string; title: string } => ({ text: timetableWord(m), title: m.availability.courses.reason });
/** The first clause of core's Korean reason ("아직 저장된 시간표가 없어요 · 설정에서 …" → its cause), for a one-line slot. */
export const headOf = (reason: string): string => reason.split(" · ")[0]?.trim() ?? "";
/** Core's run.ratio when a measured round backs it (RunView.round: '1/3', '이전 3/3'); null for 모름 or — (no round, no courses). */
export const measuredRatio = (m: ViewModel): string | null => m.run.round ? m.run.ratio : null;
/** Live: the round on screen is the previous one, kept after a newer attempt failed (core's RunView.round.retained). */
export const retainedRound = (m: ViewModel): boolean => m.run.round?.retained ?? false;
/** A course's status word as c prints it: a retained round's word says it is the previous result. */
export const courseWord = (m: ViewModel, c: CourseView): string => retainedRound(m) && c.status !== "queued" ? `이전 · ${c.statusWord}` : c.statusWord;

export function initShell(app: AppC) {
  const { ctx, life } = app;
  const html = document.documentElement;
  const shown = new Set<ViewId>();
  // One mascot per screen: it rides in the agent pill on every view, beside core's status word (never instead of it).
  const mascot = mascotEl(ctx.model.mascot, 32, { className: "c-mascot" });
  must("#c-mascot").replaceWith(mascot);

  function moveInd() {
    const a = $<HTMLElement>(`.nav a[data-view="${app.view}"]`), ind = $<HTMLElement>(".nav-ind");
    $$(".nav a, .tabbar a").forEach(x => { if (x.dataset.view === app.view) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    if (a && ind) { ind.style.opacity = "1"; ind.style.transform = `translateY(${a.offsetTop}px)`; } else if (ind) ind.style.opacity = "0";
  }
  function apply(view: ViewId, sub: string | null) {
    $$(".view").forEach(s => s.classList.toggle("on", s.dataset.view === view));
    must("#c-app").classList.toggle("is-rail", view === "board");
    must("#c-app").classList.toggle("is-today", view === "today"); // 오늘 already shows every course in its strip
    must("#c-crumb").textContent = TITLES[view];
    document.title = `${TITLES[view]} · LMS-BOT`;
    if (app.view !== view) { try { app.views[app.view]?.hide?.(); } catch (e) { console.error(e); } }
    app.view = view;
    must("#c-main").setAttribute("aria-label", `본문 · ${TITLES[view]}`);
    moveInd();
    const first = !shown.has(view); shown.add(view);
    try { app.views[view]?.show(sub, first); } catch (e) { console.error(e); }
  }
  /** Route changes cross-fade through a view transition (trial core.js), never under reduced motion. */
  function show(view: ViewId, sub: string | null, instant = false) {
    if (!instant && view !== app.view) viewTransition(() => apply(view, sub));
    else apply(view, sub);
  }

  /** U74: the parts that follow the clock (the KST stamp and the 지금 / 다음 수업 chip), repainted in place each minute. */
  function paintClock() {
    const m = app.m();
    const stamp = must("#c-stamp"); stamp.textContent = m.clock.stamp; stamp.title = m.clock.stamp;
    const nx = must<HTMLAnchorElement>("#c-next");
    if (m.source === "live" && m.classes.length) {
      // U29.2: with clock times from the published period table, the chip names the class going on now or the next one
      // a class cancelled by a notice body (U52) is never the class going on now or the next one
      const held = m.classes.filter(c => c.state !== "cancelled"), now = toMin(m.clock.time);
      const cur = held.find(c => c.start * 60 <= now && now < c.end * 60) ?? held.find(c => c.start * 60 > now);
      const course = cur && m.courses.find(c => c.id === cur.courseId);
      nx.className = `next-chip c-${course?.swatch ?? "mint"}`;
      nx.innerHTML = cur ? `<span class="sw"></span>${cur.start * 60 <= now ? "지금 수업" : "다음 수업"} <span class="num">${esc(cur.note.split(" · ")[0] ?? "")}</span> ${esc(cur.title)}` : '<span class="sw"></span>오늘 수업 끝';
    } else if (m.source === "live") {
      // live without clock times: the timetable knows weekdays and period wording only, so the chip names today's meeting
      const t = todayMeetings(m)[0];
      nx.className = `next-chip c-${t?.course.swatch ?? "mint"}`;
      nx.innerHTML = t ? `<span class="sw"></span>오늘 수업 ${esc(t.course.name)} <span class="num">${esc(t.period)}</span>` : `<span class="sw"></span>${esc(timetableWord(m))}`;
    } else {
      const next = m.classes.find(c => c.state !== "cancelled" && c.start * 60 > toMin(m.clock.time));
      const course = next && m.courses.find(c => c.id === next.courseId);
      nx.className = `next-chip c-${course?.swatch ?? "mint"}`;
      nx.innerHTML = next ? `<span class="sw"></span>다음 수업 <span class="num">${fmtH(next.start)}</span> ${esc(next.title)}` : '<span class="sw"></span>오늘 수업 끝';
    }
  }

  function paint() {
    const m = app.m();
    paintClock();
    must("#c-demo").textContent = m.demoLabel;
    // sidebar names can be cut by the rail's width: full text stays in the link's name and a title for pointer users
    const board = `${m.board.title} · ${m.board.subtitle.replace(/^보드 · /, "")}`;
    must("#c-pin-board").textContent = board; must("#c-pin-board").parentElement!.title = board;
    if (m.source === "live") {
      // live: the pin follows the student's own first note; none yet, so no pin
      const pin = must<HTMLAnchorElement>("#c-pin-note-a"), first = m.notes.pages[m.notes.defaultId];
      pin.hidden = !first; pin.href = first ? `#notes/${encodeURIComponent(first.id)}` : "#notes";
      must("#c-pin-note").textContent = first?.title ?? "";
    } else must("#c-pin-note").textContent = m.notes.pages["lec13"]?.title ?? "강의 노트";
    must("#c-pin-note-a").title = must("#c-pin-note").textContent ?? "";
    const mat = must("#c-mat-n"); mat.textContent = m.materials.length ? String(m.materials.length) : "";
    must("#c-side-h").textContent = `과목 · ${m.run.label}`;
    const list = [...m.courses].sort((a, b) => ORDER[cState(a)] - ORDER[cState(b)]);
    must("#c-side-sum").textContent = `${m.source === "live" ? courseCount(m) : `${m.courses.length}과목`} · 과목 보기`;
    must("#c-side-courses").innerHTML = list.map(c => `<a href="#courses" class="c-${c.swatch}" title="${esc(c.name)}" aria-label="${esc(`${c.name} · ${courseWord(m, c)}`)}"><span class="sw"></span><span class="grow">${esc(c.name)}</span><span class="st-glyph ${cState(c)}" title="${esc(courseWord(m, c))}">${glyph(cState(c))}</span></a>`).join("")
      // live: no course list yet says why in one word (the 오늘 sidebar shows the count line instead)
      || (m.source === "live" ? ((w: { text: string; title: string }) => `<a href="#settings" class="side-none" title="${esc(w.title)}"><span class="grow">${esc(w.text)}</span></a>`)(sideNoneWords(m)) : "");
    // core's NeedsCount, never needs.length: 확인 중 while the queue is read, — for a live 0 (account actions only, the
    // rest is 모름), digits when counted; the pill turns green and the tab badge hides only when core says clear
    const nc = m.needsCount, word = !/^\d+$/.test(nc.badge);
    const cnt = must("#c-need-count"); cnt.textContent = nc.badge; cnt.classList.toggle("word", word);
    const pill = must("#c-need-pill");
    pill.classList.toggle("clear", nc.clear);
    pill.classList.toggle("checking", nc.n === null);
    pill.classList.toggle("unknown", nc.n === 0 && !nc.clear);
    if (m.source === "live") { pill.title = nc.phrase; pill.setAttribute("aria-label", `${nc.phrase} · 필요해요 큐 열기`); }
    const tab = must("#c-tab-need");
    tab.textContent = nc.n === null ? "…" : nc.badge; // the phone badge has no room for 확인 중: a neutral … (never 0)
    tab.classList.toggle("wait", nc.n === null);
    tab.hidden = nc.clear || nc.n === 0;
    const navc = must("#c-nav-count"); navc.textContent = m.source === "live" ? studentInboxBadge(m) : m.inbox.length ? String(m.inbox.length) : ""; navc.hidden = !navc.textContent;
    if (m.source === "live") navc.title = studentInboxLabel(m);
    const sess = lmsSession(m), acct = m.source === "live" ? accountState(m) : null;
    // live: the account outcome 설정 shows (연결 전 · 로그인 거부됨 · 직접 확인 필요 · 다시 인증 필요 …) until it is
    // connected, then the LMS session; the dot takes the same tone
    const sessText = acct && acct.tone !== "ok" ? acct.word : sess.tone === "need" ? sess.word : `LMS 세션 ${sess.word}`;
    const tone = acct && acct.tone !== "ok" ? acct.tone : sess.tone;
    must("#c-acct-sub").textContent = `연결 · ${sessText}`;
    must("#c-acct").setAttribute("aria-label", m.source === "live" ? `설정 열기 · 내 학생 계정 · ${sessText}` : `연결 열기 · 하린 · ${sessText}`);
    must("#c-sess").style.background = tone === "ok" ? "" : tone === "need" ? "var(--need)" : "var(--muted)";
    setMascot(mascot, m.mascot);
    const d = agentDetail(m);
    must("#c-think-w").textContent = m.mascot.word; must("#c-think-lbl").textContent = d.text; must("#c-think-t").textContent = d.t;
    must("#c-think").setAttribute("aria-label", `에이전트 ${m.mascot.word} · ${d.text}${d.t ? " " + d.t : ""} — 에이전트 패널 열기 (⌘J)`);
    const rb = must("#c-reduce-btn"); rb.setAttribute("aria-pressed", String(m.prefs.motion === "reduced"));
  }

  // M10 · the new theme spreads as a circle from the pressed button (View Transition).
  function setTheme(from: HTMLElement) {
    const next = ctx.ui.theme() === "dark" ? "light" : "dark";
    const applyTheme = () => ctx.actions.prefs.setTheme(next);
    const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    html.classList.add("c-vt-theme");
    const vt = viewTransition(applyTheme);
    // no view transition (reduced motion, or none in this browser): the new theme arrives as the 120ms fade, never a cut
    if (!vt) { html.classList.remove("c-vt-theme"); anim(must("#c-app"), [{ opacity: 0.55 }, { opacity: 1 }], { dur: 120, ease: E.linear }); }
    else vt.ready.then(() => {
      html.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 520, easing: E.out, pseudoElement: "::view-transition-new(root)" })
        .finished.catch(() => undefined).finally(() => html.classList.remove("c-vt-theme"));
    }, () => html.classList.remove("c-vt-theme"));
    const rays = $("#c-theme-ic .rays");
    anim(rays, [{ transform: "rotate(0) scale(1)", transformOrigin: "8px 8px" }, { transform: "rotate(90deg) scale(.4)", transformOrigin: "8px 8px" }, { transform: "rotate(180deg) scale(1)", transformOrigin: "8px 8px" }], { dur: 420 });
  }

  // ---------- wiring ----------
  must("#c-theme-btn").addEventListener("click", e => setTheme(e.currentTarget as HTMLElement));
  must("#c-reduce-btn").addEventListener("click", () => {
    const on = app.m().prefs.motion !== "reduced";
    ctx.actions.prefs.setMotion(on ? "reduced" : "system");
    app.toast(on ? "모션 줄이기 켰어요 · 이동 없이 짧은 페이드만" : "모션 줄이기 껐어요");
  });
  must("#c-need-pill").addEventListener("click", () => {
    if (app.view !== "today") ctx.go("today");
    life.timeout(() => { const n = $("#c-needs");
      if (!n) { app.overlays.panel.toggle(true); return; }
      n.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
      // focus follows the scroll so keyboard and screen-reader users land on the band they asked for
      if (!n.hasAttribute("tabindex")) n.tabIndex = -1;
      n.focus({ preventScroll: true });
    }, 80);
  });
  must("#c-think").addEventListener("click", () => app.overlays.panel.toggle());
  must("#c-side-search").addEventListener("click", e => app.overlays.cmdk.open({ from: e.currentTarget as HTMLElement }));
  must("#c-top-search").addEventListener("click", e => app.overlays.cmdk.open({ from: e.currentTarget as HTMLElement }));

  let gArmed = 0;
  life.on(window, "keydown", e => {
    const typing = !!closest(e, "input, textarea, select, [contenteditable='true']");
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (document.querySelector("dialog[open]")) return; // core dialogs own the keyboard while open
    if (mod && k === "k") { e.preventDefault(); app.overlays.cmdk.open(); return; }
    if (mod && k === "j") { e.preventDefault(); app.overlays.panel.toggle(); return; }
    if (mod && k === "z" && !typing) { if (app.toaster.undoLast()) e.preventDefault(); return; }
    if (typing || mod || e.altKey || app.overlays.cmdk.isOpen()) return;
    if (e.key === "/" && app.view !== "notes") { e.preventDefault(); app.overlays.cmdk.open(); return; }
    if (k === "g") { gArmed = Date.now(); return; }
    if (Date.now() - gArmed < 900) {
      const to = ({ t: "today", b: "board", n: "notes", c: "calendar", k: "courses", s: "settings" } as Record<string, ViewId>)[k];
      if (to) { e.preventDefault(); e.stopImmediatePropagation(); gArmed = 0; ctx.go(to); }
    }
  }, true);
  life.on(window, "resize", moveInd);
  life.add(ctx.onRoute(r => show(r.view, r.sub)));

  return { show, paint, paintClock, moveInd, title: (v: ViewId) => TITLES[v] };
}

/** Side-by-side lanes for blocks on one time axis (U29.2): a block takes the first lane free at its start, and every
 *  block of an overlapping run is drawn 1/n wide, so two classes at the same time never hide one another. */
export function timeLanes(items: readonly { start: number; end: number }[]): { lane: number; of: number }[] {
  const order = items.map((x, i) => i).sort((a, b) => items[a]!.start - items[b]!.start || items[a]!.end - items[b]!.end);
  const out: { lane: number; of: number }[] = items.map(() => ({ lane: 0, of: 1 }));
  let run: number[] = [], ends: number[] = [], runEnd = -Infinity;
  const close = () => { for (const i of run) out[i]!.of = ends.length; run = []; ends = []; };
  for (const i of order) {
    const x = items[i]!;
    if (x.start >= runEnd) { close(); runEnd = -Infinity; }
    let lane = ends.findIndex(e => e <= x.start);
    if (lane < 0) { lane = ends.length; ends.push(x.end); } else ends[lane] = x.end;
    out[i]!.lane = lane; run.push(i); runEnd = Math.max(runEnd, x.end);
  }
  close();
  return out;
}
export const toMin = (t: string) => { const [hh, mm] = t.split(":").map(Number); return (hh ?? 0) * 60 + (mm ?? 0); };
/** 13.5 → "13:30" */
export const fmtH = (x: number) => `${String(Math.floor(x)).padStart(2, "0")}:${String(Math.round((x % 1) * 60)).padStart(2, "0")}`;
