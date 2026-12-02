// 캘린더 (planner): week grid with a now-line, pastel class cards, 휴강 hatched + struck, 영상에서만 dashed,
// candidate dates confirmed by drag or one click (user-confirmed), event popover with the 원문, month view and
// the plan Gantt. Ported from trial A js/calendar.js; candidates and confirmations live in core.
// Live (DP03.2): the real month from the browser clock, the week as 요일 × 수업 chips from the timetable (period wording
// only: no class is placed on a clock hour it does not have), and core's reasons where deadlines, candidates and the
// plan have no real source yet.
import { courseDateDays } from "../../live/course-dates.js";
import type { Change, ViewModel, WeekEventView } from "../../core/types.js";
import type { AppA } from "./app.js";
import { $, $$, anim, clamp, closest, E, esc, hhmm, icon, kindClass, lerp, M, must, quoteHTML, reduced, STATUS_ICON, tabsIndicator, toast, root } from "./kit.js";

const H0 = 9, H1 = 18, PX = 60;

export function initCalendar(app: AppA) {
  const { ctx } = app;
  must("#v-calendar").innerHTML = `<div class="cview"><aside class="cpanel" id="cpanel"></aside><div class="cmain" id="cmain"></div></div>`;
  const K = { view: "week" as "week" | "month" | "plan", off: new Set<string>(), ganttHost: null as HTMLElement | null };
  const m = () => app.m();
  const nowY = () => { const [h = 9, mm = 41] = m().clock.time.split(":").map(Number); return (h + mm / 60 - H0) * PX; };
  const live = () => app.live();
  const unavail = (tag: string, reason: string) => `<div class="a-unavail"><span class="tag line">${esc(tag)}</span><p>${esc(reason)}</p></div>`;
  /** Live: this month from the browser clock (KST date in clock.iso), Monday first, padded with the neighbours' days. */
  function realMonth() {
    const [y = 2026, mo = 1, d = 1] = m().clock.iso.slice(0, 10).split("-").map(Number);
    const lead = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, mo, 0)).getUTCDate(), prev = new Date(Date.UTC(y, mo - 1, 0)).getUTCDate();
    const cells: { n: number; out: boolean }[] = [];
    for (let i = lead; i > 0; i--) cells.push({ n: prev - i + 1, out: true });
    for (let n = 1; n <= days; n++) cells.push({ n, out: false });
    for (let n = 1; cells.length % 7; n++) cells.push({ n, out: true });
    return { y, mo, d, cells, row: Math.floor((lead + d - 1) / 7) };
  }

  function monthCells(render: (n: number, out: boolean, r: number, c: number) => string) {
    let d = 30, o = true, html = "";
    for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) {
      const n = d, out = o; d++;
      if (o && d > 30) { d = 1; o = false; } else if (!o && d > 31) { d = 1; o = true; }
      html += render(n, out, r, c);
    }
    return html;
  }
  function panelLive() {
    const vm = m(), mm = realMonth();
    const dateDays = courseDateDays(vm.courseDates, vm.clock.iso);
    const cells = mm.cells.map((c, i) => { const r = Math.floor(i / 7), col = i % 7, wk = r === mm.row, td = !c.out && c.n === mm.d;
      return `<span class="d ${c.out ? "o" : ""} ${wk && !td ? "wk" : ""} ${wk && col === 0 ? "s" : ""} ${wk && col === 6 ? "e" : ""} ${td ? "td" : ""}">${c.n}${!c.out && dateDays.has(c.n) ? " ·" : ""}</span>`; }).join("");
    must("#cpanel").innerHTML = `
      <div><h4>${mm.y}년 ${mm.mo}월</h4><div class="mmonth">${["월", "화", "수", "목", "금", "토", "일"].map(x => `<span class="dh">${x}</span>`).join("")}${cells}</div></div>
      <div><h4>보기</h4><div class="tabs" id="cal-tabs" role="tablist">${(["week", "month", "plan"] as const).map(v => `<button type="button" role="tab" aria-selected="${K.view === v}" data-v="${v}">${{ week: "주", month: "월", plan: "플랜" }[v]}</button>`).join("")}</div></div>
      <div><h4>과목</h4>${vm.courses.length ? `<div class="cfilt">${vm.courses.map(c => `<button type="button" aria-pressed="${!K.off.has(c.id)}" data-c="${c.id}"><span class="dot sw-${c.swatch}"></span>${esc(c.name)}<span class="ck"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></span></button>`).join("")}</div>` : `<p class="a-note">${esc(vm.availability.courses.reason)}</p>`}</div>
      <div><h4>날짜 후보 <span class="sp"></span></h4><lms-course-dates calendar></lms-course-dates></div>`;
    requestAnimationFrame(() => tabsIndicator($("#cal-tabs")));
  }
  function panel() {
    if (live()) { panelLive(); return; }
    const vm = m(), today = vm.week.days.find(x => x.today)?.date ?? 3;
    const cells = monthCells((n, out, r, c) => {
      const wk = r === 0, td = !out && n === today, pin = !out && [4, 7, 10].includes(n);
      return `<span class="d ${out && r ? "o" : ""} ${wk && !td ? "wk" : ""} ${wk && c === 0 ? "s" : ""} ${wk && c === 6 ? "e" : ""} ${td ? "td" : ""}">${n}${pin ? `<i class="pdot"></i>` : ""}</span>`;
    });
    must("#cpanel").innerHTML = `
      <div><h4>2026년 12월 <span class="sp"></span><button class="ibtn" type="button" style="width:24px;height:24px" aria-label="이전 달">${icon("back")}</button><button class="ibtn" type="button" style="width:24px;height:24px" aria-label="다음 달">${icon("car")}</button></h4>
        <div class="mmonth">${["월", "화", "수", "목", "금", "토", "일"].map(x => `<span class="dh">${x}</span>`).join("")}${cells}</div></div>
      <div><h4>보기</h4><div class="tabs" id="cal-tabs" role="tablist">${(["week", "month", "plan"] as const).map(v => `<button type="button" role="tab" aria-selected="${K.view === v}" data-v="${v}">${{ week: "주", month: "월", plan: "플랜" }[v]}</button>`).join("")}</div></div>
      <div><h4>과목</h4><div class="cfilt">${vm.courses.map(c => `<button type="button" aria-pressed="${!K.off.has(c.id)}" data-c="${c.id}"><span class="dot sw-${c.swatch}"></span>${esc(c.name)}<span class="ck"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></span></button>`).join("")}</div></div>
      <div><h4>날짜 후보 <span class="t-num" style="color:var(--ink)">${vm.candidates.filter(x => !x.confirmed).length}</span><span class="sp"></span><span style="font-weight:500">캘린더 밖에 둠</span></h4>
        <div id="cands">${vm.candidates.map(candHTML).join("")}</div>
        <p class="t-cap muted" style="margin:4px 2px 0">요일 칸으로 끌어다 놓거나 날짜를 누르면 내가 확정한 일정이 돼요.</p></div>`;
    requestAnimationFrame(() => tabsIndicator($("#cal-tabs")));
  }
  function candHTML(x: ViewModel["candidates"][number]) {
    const c = app.course(x.courseId), s = app.source(x.sourceId);
    if (x.confirmed) return `<div class="cand confirmed" data-cand="${x.id}"><div class="c-top"><span class="tag ok">${icon("check")}내가 확정</span><span class="t-cap muted">${esc(x.confirmed.label)}</span></div><b>${esc(x.title)}</b><p class="why">${esc(s.chip)} · 확정은 내가 했어요</p><div class="opts"><button class="btn btn-ghost btn-xs" type="button" data-undo="${x.id}">${icon("undo")}되돌리기</button></div></div>`;
    return `<div class="cand ${x.nodate ? "nodate" : ""}" data-cand="${x.id}" ${x.nodate ? "" : 'tabindex="0" aria-label="끌어서 날짜 확정"'}>
      <div class="c-top"><span class="tag ${kindClass(x.kind)}">${x.kind}</span><span class="tag line">후보</span><span class="t-cap muted">${esc(c.name)}</span></div>
      <b>${esc(x.title)}</b><p class="why">${esc(x.why)}</p><p class="src" style="margin-bottom:8px"><button type="button" class="src-btn" data-cand-src="${x.id}">${esc(s.label)} ↗</button></p>
      ${x.options.length ? `<div class="opts">${x.options.map(o => `<button class="btn btn-ghost btn-xs" type="button" data-pick="${x.id}" data-day="${o.day ?? ""}" data-label="${esc(o.label)}">${esc(o.label)}</button>`).join("")}</div>` : `<span class="t-cap muted">확정 공지가 오면 자동으로 바뀌어요</span>`}</div>`;
  }
  /** Live main: the week as weekday columns of timetable chips, the real month grid, and the plan's missing source. */
  function mainLive() {
    const vm = m(), mEl = must("#cmain"), av = vm.availability.calendar, mm = realMonth();
    const title = K.view === "month" ? `${mm.y}년 ${mm.mo}월` : K.view === "plan" ? "플랜 · " + esc(vm.plan.range) : esc(vm.week.label);
    const head = `<div class="c-head"><h1 class="t-page">${title}</h1><span class="t-cap c-sub">${esc(vm.clock.weekLabel)} · 학생 계정 시간표</span><span class="sp"></span>
        <div class="c-nav"><button class="btn btn-ghost btn-sm" type="button" data-cal="today">오늘</button><button class="ibtn" type="button" data-cal="prev" aria-label="이전 ${K.view === "month" ? "달" : "주"}">${icon("back")}</button><button class="ibtn" type="button" data-cal="next" aria-label="다음 ${K.view === "month" ? "달" : "주"}">${icon("car")}</button></div></div>`;
    let body = "";
    if (K.view === "plan") body = unavail("플랜 없음", `${app.reason("deadlines")} · 공부 블록은 마감이 들어오면 만들어요`) + `${vm.plan.agentCount > 0 ? `<p data-proposal-task-count>최근 제안 작업 ${vm.plan.agentCount}건</p>` : ""}`;
    else if (K.view === "month") body = `<p class="a-why t-cap">${esc(app.reason("deadlines"))}</p><div class="mview">${["월", "화", "수", "목", "금", "토", "일"].map(x => `<div class="mh">${x}</div>`).join("")}${mm.cells.map(c => `<div class="mc ${c.out ? "o" : ""} ${!c.out && c.n === mm.d ? "td" : ""}"><span class="n t-num">${c.n}</span>${!c.out ? `<lms-applied-calendar month-day="${c.n}"></lms-applied-calendar><lms-course-dates month-day="${c.n}"></lms-course-dates>` : ""}</div>`).join("")}</div>`;
    else if (av.state !== "ok") body = unavail(av.state === "loading" ? "확인 중" : av.state === "empty" ? "시간표 없음" : "시간표 모름", av.reason);
    else body = `<p class="a-why t-cap">${esc(av.reason)}</p><div class="legend"><span><i class="sw-mint"></i>시간표 · 요일과 교시만</span></div>
      <div class="wkwrap"><div class="week a-week-live" id="week">${weekLiveHTML()}</div></div>`;
    mEl.innerHTML = head + "<lms-applied-calendar></lms-applied-calendar>" + body;
    if (K.view === "week") showToday(false);
  }
  function weekLiveHTML() {
    const vm = m();
    return `<div class="hd"></div>${vm.week.days.map(d => `<div class="hd ${d.today ? "td" : ""}"><span class="dn t-num">${d.date}</span>${d.dow}${d.today ? `<span class="t-cap" style="margin-left:auto;color:var(--muted)">오늘</span>` : ""}</div>`).join("")}`
      + `<div class="ad lab">종일</div>${vm.week.days.map((d, i) => { const chips = vm.week.allDay.filter(a => a.day === i);
        return `<div class="ad ${d.today ? "td" : ""}" data-ad="${i}"><lms-applied-calendar day="${i}"></lms-applied-calendar><lms-course-dates day="${i}"></lms-course-dates>${chips.map(a => `<span class="pinx sw-${app.course(a.courseId).swatch} ${K.off.has(a.courseId) ? "dimf" : ""}" data-course="${esc(a.courseId)}" title="${esc(a.note ?? "")}">${esc(a.text)}</span>`).join("") || `<span class="a-none">—</span>`}</div>`; }).join("")}`;
  }
  function main() {
    const vm = m(), mEl = must("#cmain");
    if (K.ganttHost) { app.gantt.unmount(K.ganttHost); K.ganttHost = null; }
    if (live()) { mainLive(); return; }
    const unit = K.view === "month" ? "달" : "주";
    // 오늘 ‹ › stay one group on the title row; at ≤760px the subtitle wraps below them instead of pushing › onto its own line
    mEl.innerHTML = `<div class="c-head"><h1 class="t-page">${K.view === "month" ? "2026년 12월" : K.view === "plan" ? "플랜 · " + esc(vm.plan.range) : esc(vm.week.label)}</h1><span class="t-cap c-sub">${esc(vm.clock.weekLabel)} · 시간표와 공지에서 만든 일정</span><span class="sp"></span>
        <div class="c-nav"><button class="btn btn-ghost btn-sm" type="button" data-cal="today">오늘</button><button class="ibtn" type="button" data-cal="prev" aria-label="이전 ${unit}">${icon("back")}</button><button class="ibtn" type="button" data-cal="next" aria-label="다음 ${unit}">${icon("car")}</button></div></div>
      ${K.view === "week" ? `<div class="legend"><span><i class="sw-mint"></i>시간표</span><span><i class="lg-c"></i>휴강 (이 회차만, 시간표 유지)</span><span><i class="lg-v"></i>영상에서만 · 확인 덜 됨</span><span><i class="lg-s" style="text-decoration:line-through"></i><s>변경됨</s> = 수정된 공지가 대체</span><span><i class="lg-mine"></i>내 공부 블록</span></div>
        <div class="wkwrap"><div class="week" id="week"></div></div>` : K.view === "month" ? `<div class="mview" id="mview"></div>` : `<div id="gantt-cal"></div>`}`;
    if (K.view === "week") week();
    else if (K.view === "month") month();
    else { K.ganttHost = must("#gantt-cal"); app.gantt.mount(K.ganttHost, { title: "공부 플랜" }); }
  }
  function confirmedPins(day: number) {
    return m().candidates.filter(c => c.confirmed && c.confirmed.day === day).map(c => `<span class="pinx mine" data-conf="${c.id}">${icon("check")}${esc(c.title.split(" · ")[1] ?? c.title)} · 내가 확정</span>`).join("");
  }
  function week() {
    const vm = m(), w = must("#week"), y = nowY();
    let h = `<div class="hd"></div>${vm.week.days.map((d, i) => `<div class="hd ${d.today ? "td" : ""}"><span class="dn t-num">${d.date}</span>${d.dow}${d.today ? `<span class="t-cap" style="margin-left:auto;color:var(--muted)">오늘</span>` : ""}</div>`).join("")}`;
    h += `<div class="ad lab">종일</div>${vm.week.days.map((d, i) => `<div class="ad ${d.today ? "td" : ""}" data-ad="${i}">${vm.week.allDay.filter(a => a.day === i).map(a => `<span class="pinx ${a.kind === "superseded" ? "sup" : ""} ${a.kind === "video" ? "video" : "sw-" + app.course(a.courseId).swatch}" title="${esc(a.note ?? "")}" data-pin-src="${esc(a.sourceId ?? "")}">${a.kind === "milestone" ? `<i class="ms"></i>` : a.kind === "video" ? icon("play") : ""}${esc(a.text)}${a.kind === "superseded" ? " · 변경됨" : ""}</span>`).join("")}${confirmedPins(i)}</div>`).join("")}`;
    let times = ""; for (let t = H0; t < H1; t++) times += `<span style="top:${(t - H0) * PX}px">${String(t).padStart(2, "0")}:00</span>`;
    h += `<div class="time" style="height:${(H1 - H0) * PX}px">${times}<b class="t-num now-chip" style="top:${y - 11}px">${esc(vm.clock.time)}</b></div>`;
    h += vm.week.days.map((d, i) => `<div class="col ${d.today ? "td" : ""}" data-day="${i}" style="height:${(H1 - H0) * PX}px">${vm.week.events.filter(e => e.day === i).map(evHTML).join("")}${d.today ? `<div class="now-line" style="top:${y}px"><span></span></div>` : `<div class="now-ghost" style="top:${y}px"></div>`}</div>`).join("");
    w.innerHTML = h;
    showToday(false);
  }
  /** Phones scroll the day columns so today is the first one after the (sticky) time gutter. */
  function showToday(pulse: boolean) {
    const wrap = $(".wkwrap"), col = $(".week .col.td") ?? $(".week .ad.td"), gutter = $(".week .time") ?? $(".week .ad.lab");
    if (!wrap || !col) return;
    if (wrap.scrollWidth > wrap.clientWidth) wrap.scrollLeft += col.getBoundingClientRect().left - wrap.getBoundingClientRect().left - (gutter?.offsetWidth ?? 56);
    if (pulse) anim($(".week .hd.td .dn"), [{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(1)" }], { dur: M.snap, ease: E.snap });
  }
  function evHTML(e: WeekEventView) {
    const c = app.course(e.courseId), top = (e.start - H0) * PX + 2, hgt = (e.end - e.start) * PX - 4;
    const cls = e.state === "cancelled" ? "cancel" : e.state === "study" ? "study" : "sw-" + c.swatch;
    const st = e.state === "cancelled" ? `<span class="tag k-cancel st">휴강</span>` : e.state === "unknown" ? `<span class="tag ${c.tone} st">${icon(STATUS_ICON[c.status])}${c.statusWord}</span>` : ""; // the course's own reason (인증 대기, 실패…), not a fixed one
    return `<button type="button" class="event ${cls} ${K.off.has(e.courseId) ? "dimf" : ""}" data-ev="${e.id}" data-course="${e.courseId}" style="top:${top}px;height:${hgt}px" aria-label="${esc(e.title)} ${hhmm(e.start)}${e.state === "cancelled" ? " 휴강" : ""}">
      <b>${esc(e.title)}</b><small>${hhmm(e.start)}–${hhmm(e.end)}${e.state === "cancelled" ? " · 학회 휴강" : e.state === "unknown" ? " · 소식 모름" : e.state === "study" ? " · 내 블록" : ""}</small>${st}</button>`;
  }
  function month() {
    const vm = m(), today = vm.week.days.find(x => x.today)?.date ?? 3, c1 = vm.candidates.find(x => x.id === "c1")?.confirmed;
    const evs = (n: number): [string, string][] => {
      const out: [string, string][] = [];
      if (n === today) out.push(["휴강 · 데이터", "cancel"]);
      if (n === 4) out.push(["◆ 18:00 퀴즈 3", "sw-mint"]);
      if (n === 7) out.push(["◆ 실습 2 23:59", "sw-lilac"]);
      if (n === 8) out.push(["초안 제출 (변경)", "sw-rose"]);
      if (n === 10) out.push(["◆ 기말 조 명단", "sw-sky"]);
      if (c1 && ((c1.day === 4 && n === 4) || (c1.label.startsWith("12/11") && n === 11))) out.push(["쪽지시험 · 확정", "sw-lemon"]);
      if (n === 11 && !c1) out.push(["후보 · 쪽지시험?", "cand"]);
      return out;
    };
    must("#mview").innerHTML = ["월", "화", "수", "목", "금", "토", "일"].map(x => `<div class="mh">${x}</div>`).join("")
      + monthCells((n, out, r) => `<div class="mc ${out && r ? "o" : ""} ${!out && n === today ? "td" : ""}"><span class="n t-num">${n}</span>${out ? "" : evs(n).map(([t, cl]) => `<span class="mev ${cl}">${esc(t)}</span>`).join("")}</div>`);
  }
  function popover(btn: HTMLElement) {
    let pop = $("#evpop");
    if (!pop) { pop = document.createElement("div"); pop.id = "evpop"; pop.className = "evpop"; pop.setAttribute("popover", "auto"); root().append(pop); }
    const vm = m(), e = vm.week.events.find(x => x.id === btn.dataset.ev); if (!e) return;
    const c = app.course(e.courseId), day = vm.week.days[e.day], s = e.sourceId ? vm.sources[e.sourceId] : undefined;
    const item = vm.board.tray.find(t => t.item.sourceId === e.sourceId)?.item;
    pop.innerHTML = `<div style="display:flex;gap:6px;align-items:center">${e.state === "cancelled" ? `<span class="tag k-cancel">휴강 확정</span>` : `<span class="tag line">${e.state === "study" ? "내 블록" : "시간표"}</span>`}<span class="t-cap muted">${esc(c.name)} · 12/${day?.date}(${day?.dow})</span></div>
      <h5>${esc(e.title)}${e.state === "cancelled" ? " · 이 회차만 휴강" : ""}</h5>
      ${s && (e.state === "cancelled" || e.state === "unknown" || vm.run.handoff.phase === "resumed") ? `<p class="quote" style="margin-top:6px">${quoteHTML(s)}</p><p class="src" style="margin-top:8px">원문 · <b>${esc(s.label)}</b> · 본문에서 판정</p>${s.note ? `<p class="t-cap muted" style="margin:8px 0 0">${esc(s.note)} 매주 시간표는 그대로예요.</p>` : ""}`
        : `<p class="t-sm soft" style="margin:4px 0 0">${esc(c.room)} · 학교 시간표에서 가져온 수업이라 옮길 수 없어요.</p>`}
      <div class="acts">${s ? `<button class="btn btn-sm" type="button" data-pop="src">근거 따라가기</button>` : ""}${item ? `<button class="btn btn-ghost btn-sm" type="button" data-pop="board">${icon("board")}보드에 올리기</button>` : ""}</div>`;
    try { pop.showPopover(); } catch { pop.style.display = "block"; }
    const r = btn.getBoundingClientRect(), pw = 320;
    let left = r.right + 10; if (left + pw > innerWidth - 12) left = r.left - pw - 10; if (left < 12) left = 12;
    pop.style.left = left + "px"; pop.style.top = Math.min(innerHeight - pop.offsetHeight - 12, Math.max(12, r.top)) + "px";
    anim(pop, [{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    const popEl = pop;
    popEl.onclick = ev => {
      const b = closest(ev, "[data-pop]"); if (!b) return;
      try { popEl.hidePopover(); } catch { popEl.style.display = "none"; }
      if (b.dataset.pop === "board" && item) { const id = ctx.actions.inbox.sendToBoard(item.id); toast(`<span class="ok">${icon("check")}</span>${id ? `보드 ‘${esc(vm.board.title)}’에 올렸어요` : "이미 보드에 있어요"}`); }
      else if (s) ctx.actions.openSource({ sourceId: s.id });
    };
  }
  function confirm(id: string, day: number | null, label: string, fromRect: DOMRect | null) {
    app.act("calendar", () => ctx.actions.calendar.confirm(id, day, label));
    panel(); main();
    const pin = $(`[data-conf="${id}"]`);
    if (pin && fromRect && !reduced()) {
      const r = pin.getBoundingClientRect();
      anim(pin, [{ transform: `translate(${fromRect.left - r.left}px, ${fromRect.top - r.top}px) scale(.9)`, opacity: 0.6 }, { transform: "none", opacity: 1 }], { dur: M.snap, ease: E.snap });
    }
    const cand = m().candidates.find(x => x.id === id), chip = cand ? app.source(cand.sourceId).chip : "";
    toast(`<span class="ok">${icon("check")}</span>${esc(cand?.title.split(" · ")[1] ?? "일정")}을 ${esc(label)}로 확정했어요 · 근거 ${esc(chip)}`, { undo: () => ctx.actions.calendar.unconfirm(id) });
  }
  function candDrag(card: HTMLElement, e: PointerEvent) {
    if (card.classList.contains("nodate") || card.classList.contains("confirmed") || closest(e, "button")) return;
    e.preventDefault();
    const r = card.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    const g = card.cloneNode(true) as HTMLElement; g.classList.add("ghost-drag", "cand-ghost"); g.style.width = r.width + "px"; g.style.left = "0"; g.style.top = "0";
    root().append(g); card.style.opacity = ".35";
    let over: string | null = null, tilt = 0, lx = e.clientX;
    const move = (ev: PointerEvent) => {
      tilt = lerp(tilt, clamp((ev.clientX - lx) * 0.6, -6, 6), 0.3); lx = ev.clientX;
      g.style.transform = `translate(${ev.clientX - ox}px, ${ev.clientY - oy}px) rotate(${reduced() ? 0 : tilt}deg) scale(1.03)`;
      const col = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-day], [data-ad]");
      $$(".col.over, .ad.over").forEach(c => c.classList.remove("over"));
      over = col ? (col.dataset.day ?? col.dataset.ad ?? null) : null; col?.classList.add("over");
    };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); $$(".col.over, .ad.over").forEach(c => c.classList.remove("over"));
      const gr = g.getBoundingClientRect(); g.remove(); card.style.opacity = "";
      if (over !== null && over !== "") { const d = Number(over), day = m().week.days[d]; if (day) confirm(card.dataset.cand ?? "", d, `12/${day.date}(${day.dow})`, gr); }
    };
    move(e);
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }
  const cp = must("#cpanel");
  cp.addEventListener("click", e => {
    const t = closest(e, "#cal-tabs button"); if (t) { K.view = (t.dataset.v ?? "week") as typeof K.view; panel(); main(); return; }
    const f = closest(e, "[data-c]");
    if (f) { const id = f.dataset.c ?? ""; if (K.off.has(id)) K.off.delete(id); else K.off.add(id); f.setAttribute("aria-pressed", String(!K.off.has(id))); $$(`.event[data-course="${id}"], .pinx[data-course="${id}"]`).forEach(ev => ev.classList.toggle("dimf", K.off.has(id))); return; }
    const p = closest(e, "[data-pick]"); if (p) { confirm(p.dataset.pick ?? "", p.dataset.day === "" ? null : Number(p.dataset.day), p.dataset.label ?? "", p.getBoundingClientRect()); return; }
    const u = closest(e, "[data-undo]"); if (u) { app.act("calendar", () => ctx.actions.calendar.unconfirm(u.dataset.undo ?? "")); panel(); main(); return; }
    const cs = closest(e, "[data-cand-src]"); if (cs) { const c = m().candidates.find(x => x.id === cs.dataset.candSrc); if (c) ctx.actions.openSource({ sourceId: c.sourceId }); }
  });
  cp.addEventListener("pointerdown", e => { const c = closest(e, ".cand"); if (c) candDrag(c, e); });
  cp.addEventListener("keydown", e => {
    const c = closest(e, ".cand"); if (!c || (e.key !== "Enter" && e.key !== " ") || closest(e, "button")) return;
    const cand = m().candidates.find(x => x.id === c.dataset.cand), o = cand?.options[0];
    if (cand && o) { e.preventDefault(); confirm(cand.id, o.day, o.label, c.getBoundingClientRect()); }
  });
  must("#cmain").addEventListener("click", e => {
    const nav = closest(e, "[data-cal]");
    if (nav) {
      if (nav.dataset.cal === "today") { if (K.view === "week") showToday(true); else { K.view = "week"; panel(); main(); } }
      else toast(live() ? `${icon("cal")}지금은 이번 ${K.view === "month" ? "달" : "주"}만 보여요 · 다른 ${K.view === "month" ? "달" : "주"}의 일정은 아직 연결 전이에요`
        : `${icon("cal")}시연 데이터는 이번 ${K.view === "month" ? "달" : "주"}만 있어요 · 실제 앱에서는 앞뒤로 넘겨요`);
      return;
    }
    const ev = closest(e, ".event"); if (ev) { popover(ev); return; }
    const pin = closest(e, "[data-pin-src]"); if (pin?.dataset.pinSrc) ctx.actions.openSource({ sourceId: pin.dataset.pinSrc });
  });

  app.calendar = {
    onShow(sub: string | null) { if (sub === "plan" || sub === "week" || sub === "month") K.view = sub; panel(); main(); },
    onChange(_m: ViewModel, c: Change) {
      if (app.view !== "calendar" || app.origin === "calendar") return;
      if (c.scopes.some(s => s === "calendar" || s === "run" || s === "review" || s === "plan" || s === "prefs")) { panel(); if (live() || K.view !== "plan") main(); }
    },
  };
}
