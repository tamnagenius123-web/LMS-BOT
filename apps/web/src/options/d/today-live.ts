// 오늘 on the normal URL (DP03.2): the same playground layout, drawn only from what core read from the student's real
// sources. Nothing from the synthetic story appears here: no 07:30 run, no agents room, no morning drop, no inbox rows.
// - hero: '오늘 새로 온 것 모름' (unknown, never 0) or '계정 확인 중' while the account is being checked
// - needs band: core's one live need (connect, finish the login, start collecting, log in again, retry failed
//   courses, no timetable stored yet…), whose action opens 설정; while the queue is read, an honest '확인 중' line
// - course strip: the timetable's courses with core's own words (the stored round's 수집 완료 · 로그인 확인 필요 ·
//   수집 실패, 새 항목 모름), or the reason there is none (awaiting_collection: no timetable stored yet → 설정)
// - 새로 온 것: an honest unavailable card with core's reason
// - 학생 계정: the account panel through ctx.ui.accountSlot, so the real surfaces are reachable on the default route
// - rail: today's meetings (weekday + period wording only, never a clock time), 마감 (not connected yet), the student's
//   own materials and board
// The skeleton (and the slot that holds the panel) is built once; repaints only replace the parts around it.
// DP03.3: the bands carry core's data-lms-region names as on the preview's 오늘 (today.ts), and 새로 온 것 holds core's
// example slot ([data-lms-slot="example"]) right under its head. The head and the slot are built once; only the card
// under them (#d-inbox-body) repaints, so D never writes into the slot: core alone decides what it holds and whether
// it shows, and while it is empty it takes no room (style.css).
import type { CourseView, NeedView, ViewModel } from "../../core/types.js";
import { courseSub, type AppD } from "./app.js";
import { $, cc, esc, icon, liveCourseCount, measuredRatio, must, orb, STATUS_ORDER } from "./kit.js";

export interface TodayLiveParts {
  needHTML(n: NeedView, all: NeedView[]): string;
  chipHTML(c: CourseView): string;
  matsHTML(vm: ViewModel): string;
}
export interface TodayLive { build(host: HTMLElement): void; paint(): void; show(): void; hide(): void }

export function initTodayLive(app: AppD, parts: TodayLiveParts): TodayLive {
  const { ctx, life } = app;
  let host: HTMLElement | null = null;
  let park: (() => void) | null = null;
  life.add(() => { park?.(); park = null; });
  const m = () => app.m();

  const heroHTML = (vm: ViewModel) => vm.loading ? `계정 확인 <span class="stk">중</span>` : `오늘 새로 온 것 <span class="stk">모름</span>`;
  function needsHTML(vm: ViewModel): string {
    const n0 = vm.needs[0], av = vm.availability.needs;
    if (n0) return parts.needHTML(n0, vm.needs);
    return av.state === "loading" ? `<p class="td-quiet t-label">${orb("working")}<span>${esc(av.reason)}</span></p>` : "";
  }
  /** The timetable's courses as chips, the stored round's per-course word on each (수집 완료 · 로그인 확인 필요 · 수집 실패,
   *  or 결과 모름), the ones that need the student first; or core's reason there is none (확인 중 · 아직 저장된 시간표가
   *  없어요 · …). The sum prints the round's measured ratio only when a round exists, and never a counted 0. */
  function stripHTML(vm: ViewModel): string {
    const av = vm.availability.courses, ok = av.state === "ok", ratio = measuredRatio(vm.run);
    const sorted = [...vm.courses].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
    const body = ok ? `<div class="strip-scroll" id="d-strip-scroll">${sorted.map(parts.chipHTML).join("")}</div>`
      : `<div class="td-empty strip-empty" data-state="${av.state}">${av.state === "loading" ? orb("working") : icon(av.state === "empty" ? "queue" : "lock", "s")}<span>${esc(av.reason)}</span></div>`;
    return `${body}<div class="strip-sum"><span class="t-cap muted">수집 · ${esc(vm.run.verdict)}${ratio ? ` <b class="num">${esc(ratio)}</b>` : ""}</span><b class="t-ui">${ok ? `${vm.courses.length}과목 · 새 항목 모름` : esc(liveCourseCount(vm))}</b></div>`;
  }
  /** The card under 새로 온 것's head (the head and core's example slot above it are built once). */
  function inboxHTML(vm: ViewModel): string {
    return `<div class="td-unavail"><span class="td-q t-num-m" aria-hidden="true">?</span><div><b class="t-title">새 항목 <span class="stk">모름</span></b><p class="t-label soft">${esc(vm.availability.inbox.reason)}</p></div></div>`;
  }
  /** Today's meetings from the timetable text: weekday + the school's own period wording, never an invented hour. */
  function classesHTML(vm: ViewModel): string {
    const av = vm.availability.courses;
    if (av.state !== "ok") return `<p class="t-label muted td-why">${esc(av.reason)}</p>`;
    const today = vm.courses.flatMap(c => c.meetings.filter(x => x.day === vm.clock.dayIndex).map(x => ({ c, x })));
    const list = today.length
      ? `<div class="td-meet">${today.map(({ c, x }) => `<a class="td-mt ${cc(c)}" href="#courses/${esc(courseSub(c.id))}" data-go="courses" data-sub="${esc(c.id)}"><span class="sw"></span><b>${esc(c.name)}</b><span class="t-label soft">${esc(x.period)}${c.room ? ` · ${esc(c.room)}` : ""}</span></a>`).join("")}</div>`
      : `<p class="t-label soft td-why">오늘(${esc(vm.clock.dateLabel.split(" ").pop() ?? "")})은 시간표에 수업이 없어요.</p>`;
    return `${list}<p class="t-cap muted td-why">${esc(vm.availability.classes.reason)}</p>`;
  }
  function railHTML(vm: ViewModel): string {
    return `
      <section class="rcard" data-lms-region="classes">
        <header class="sec-h"><h3 class="t-section">오늘 수업</h3><span class="sp"></span><span class="t-cap muted">학생 계정 시간표</span></header>
        ${classesHTML(vm)}
      </section>
      <section class="rcard" data-lms-region="deadlines">
        <header class="sec-h"><h3 class="t-section">다가오는 마감</h3><span class="sp"></span><a class="lnk" href="#calendar" data-go="calendar">캘린더 ${icon("chev", "s")}</a></header>
        <p class="t-label muted td-why">${esc(vm.availability.deadlines.reason)}</p>
      </section>
      <section class="rcard mats">
        <header class="sec-h"><h3 class="t-section">내 자료</h3><span class="sp"></span><button type="button" class="lnk" data-mat-add>${icon("plus", "s")}자료 추가</button></header>
        ${parts.matsHTML(vm)}
      </section>
      <section class="rcard cont">
        <header class="sec-h"><h3 class="t-section">이어서 하기</h3></header>
        <a class="cont-card" href="#board" data-go="board">
          <span class="mini-board" aria-hidden="true"><i class="mb-f"></i><i class="mb-c a"></i><i class="mb-c b"></i><i class="mb-s"></i><i class="mb-s s2"></i><svg viewBox="0 0 200 110"><path d="M70 40 C100 40 104 70 132 70" /></svg></span>
          <span><b class="t-title">${esc(vm.board.title)}</b><small class="t-cap muted">${esc(vm.board.subtitle)} · ${vm.board.items.length ? `카드 ${vm.board.items.length}` : "아직 비어 있어요"}</small></span>${icon("chev")}
        </a>
      </section>`;
  }

  function build(el: HTMLElement) {
    host = el;
    el.innerHTML = `
      <div class="td-wrap td-live" id="d-today">
        <header class="idrow">
          <div class="id-l" data-lms-region="hero">
            <h1 class="t-hero" id="d-hero" tabindex="-1"></h1>
            <p class="id-sub t-label" id="d-idsub"></p>
          </div>
          <div class="id-r"><div class="ms-unit" id="d-ms-today" data-lms-region="agent"><span class="ms-img"></span><span class="ms-txt"><small class="t-cap muted">에이전트</small><b class="chip ms-word"></b></span></div></div>
        </header>
        <div id="d-needs-wrap" data-lms-region="needs"></div>
        <section class="strip" id="d-strip" aria-label="과목" data-lms-region="strip"></section>
        <div class="body-grid">
          <div class="td-main">
            <section class="inbox" id="d-inbox" aria-label="새로 온 것" data-lms-region="inbox">
              <header class="sec-h"><h2 class="t-section">새로 온 것</h2><span class="t-cap muted">공지 · 과제 · 마감</span></header>
              <div data-lms-slot="example"></div>
              <div id="d-inbox-body"></div>
            </section>
            <section class="rcard td-acct" aria-labelledby="d-td-acct-h">
              <header class="sec-h"><h2 class="t-section" id="d-td-acct-h">학생 계정</h2><span class="sp"></span><a class="lnk" href="#settings" data-go="settings">설정에서 크게 ${icon("chev", "s")}</a></header>
              <div class="d-acct-slot" id="d-today-slot"></div>
            </section>
          </div>
          <aside class="rail-col" id="d-rail-col"></aside>
        </div>
      </div>`;
    paint();
  }
  function paint() {
    if (!host) return;
    const vm = m();
    const hero = must("#d-hero", host), html = heroHTML(vm);
    if (hero.dataset.src !== html) { hero.innerHTML = html; hero.dataset.src = html; }
    must("#d-idsub", host).innerHTML = `<span class="drv ghost">${orb(vm.loading ? "working" : "")}${esc(vm.run.verdict)}</span><span>${esc(vm.run.summary)}</span>`;
    must("#d-needs-wrap", host).innerHTML = needsHTML(vm);
    must("#d-strip", host).innerHTML = stripHTML(vm);
    must("#d-inbox-body", host).innerHTML = inboxHTML(vm);
    must("#d-rail-col", host).innerHTML = railHTML(vm);
    app.placeMascot();
  }
  return {
    build,
    paint,
    show() {
      paint();
      const slot = host ? $<HTMLElement>("#d-today-slot", host) : null;
      if (slot) park ??= ctx.ui.accountSlot(slot);
    },
    hide() { park?.(); park = null; },
  };
}
