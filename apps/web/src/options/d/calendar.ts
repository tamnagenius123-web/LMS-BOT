// 캘린더 — planner week (pastel class cards, now line, 휴강 hatched + struck, 영상에서만 ▶, the 쪽지시험 candidate
// confirmed by dragging it onto a day or with one click), a month view, the student's own material dates with
// their 원문 line, and 플랜: an Arc-style dark gantt whose bars drag by day with dependency highlight and
// connectors that break when a bar slips past its LMS deadline. Ported from trial D js/calendar.js; data from
// ctx.model (week, candidates, plan, materials), changes through ctx.actions.calendar / plan.
import { courseDateDays } from "../../live/course-dates.js";
import type { CandidateView, MaterialView, PlanRowView, ViewModel } from "../../core/types.js";
import type { AppD, ViewMod } from "./app.js";
import {
  $, $$, anim, cc, closest, E, esc, hm, icon, materialQuote, must, orb, quoteHtml, reduced, roundedPath, srcLine, srcRef, toast, toHours,
} from "./kit.js";

type Mode = "week" | "month" | "plan";
const H0 = 9, H1 = 19, PX = 54, DW = 80;
const DOW = ["월", "화", "수", "목", "금", "토", "일"];

export function initCalendar(app: AppD): ViewMod {
  const { ctx, life } = app;
  let host: HTMLElement;
  let mode: Mode = "week";
  const hidden = new Set<string>();
  const planUndo: { id: string; start: number }[][] = [];
  let lastAgent: string[] = [];
  const m = () => app.m();

  // ---------- dates ----------
  /** Day index in the shown week (0 = 11/30) for an ISO date, or null outside it. */
  function weekDay(iso: string | null | undefined): number | null {
    if (!iso) return null;
    const mm = iso.match(/^2026-(\d\d)-(\d\d)/);
    if (!mm) return null;
    const mo = Number(mm[1]), d = Number(mm[2]);
    if (mo === 11 && d === 30) return 0;
    if (mo === 12 && d >= 1 && d <= 6) return d;
    return null;
  }
  const decDay = (iso: string | null | undefined) => { const mm = iso?.match(/^2026-12-(\d\d)/); return mm ? Number(mm[1]) : null; };
  const whenDay = (s: string) => { const mm = s.match(/(\d+)\/(\d+)/); return mm && mm[1] === "12" ? Number(mm[2]) : null; };
  const matDates = (vm: ViewModel) => vm.materials.flatMap(x => x.analysis.dates.map(d => ({ x, d })));
  // live (DP03.2): the week and month come from core's KST clock, never the story's 11/30–12/6 or December
  const ymd = (iso: string) => { const [y, mo, d] = iso.slice(0, 10).split("-").map(Number); return { y: y ?? 1970, mo: mo ?? 1, d: d ?? 1 }; };
  const dayNo = (iso: string) => { const t = ymd(iso); return Date.UTC(t.y, t.mo - 1, t.d) / 86_400_000; };
  /** Day index (0 = Monday) of an ISO date inside the shown week, or null outside it. */
  function liveWeekDay(vm: ViewModel, iso: string | null | undefined): number | null {
    if (!iso || !/^\d{4}-\d\d-\d\d/.test(iso)) return null;
    const k = dayNo(iso) - (dayNo(vm.clock.iso) - vm.clock.dayIndex);
    return k >= 0 && k <= 6 ? k : null;
  }
  const wDay = (iso: string | null | undefined) => app.live() ? liveWeekDay(m(), iso) : weekDay(iso);
  /** The clock's month: leading days of the previous month (Monday first), its length, and today. */
  function liveMonth(vm: ViewModel) {
    const t = ymd(vm.clock.iso), first = new Date(Date.UTC(t.y, t.mo - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7, days = new Date(Date.UTC(t.y, t.mo, 0)).getUTCDate(), prev = new Date(Date.UTC(t.y, t.mo - 1, 0)).getUTCDate();
    const inMonth = (iso: string | null | undefined) => { const mm = iso?.match(/^(\d{4})-(\d\d)-(\d\d)/); return mm && Number(mm[1]) === t.y && Number(mm[2]) === t.mo ? Number(mm[3]) : null; };
    const wk0 = t.d - vm.clock.dayIndex;
    return { ...t, lead, days, prev, inMonth, inWeek: (d: number) => d >= wk0 && d <= wk0 + 6, title: `${t.y}년 ${t.mo}월` };
  }

  // ---------- side ----------
  function liveMiniMonth(vm: ViewModel) {
    const mo = liveMonth(vm), dots = courseDateDays(vm.courseDates, vm.clock.iso);
    matDates(vm).forEach(({ d }) => { const n = mo.inMonth(d.date); if (n) dots.add(n); });
    const cells = Array.from({ length: mo.lead }, (_, i) => `<span class="mm-d out">${mo.prev - mo.lead + 1 + i}</span>`);
    for (let d = 1; d <= mo.days; d++) cells.push(`<span class="mm-d ${d === mo.d ? "is-today" : ""} ${dots.has(d) ? "dot" : ""} ${mo.inWeek(d) ? "wk" : ""}">${d}</span>`);
    return `<section class="mm"><div class="mm-h"><b>${esc(mo.title)}</b></div><div class="mm-g">${DOW.map(x => `<span class="mm-w">${x}</span>`).join("")}${cells.join("")}</div></section>`;
  }
  function miniMonth(vm: ViewModel) {
    if (vm.source === "live") return liveMiniMonth(vm);
    const dots = new Set<number>();
    vm.deadlines.forEach(d => { const n = whenDay(d.when); if (n) dots.add(n); });
    matDates(vm).forEach(({ d }) => { const n = decDay(d.date); if (n) dots.add(n); });
    const cells = ['<span class="mm-d out">30</span>'];
    for (let d = 1; d <= 31; d++) cells.push(`<span class="mm-d ${d === 3 ? "is-today" : ""} ${dots.has(d) ? "dot" : ""} ${d <= 6 ? "wk" : ""}">${d}</span>`);
    return `<section class="mm"><div class="mm-h"><b>2026년 12월</b></div><div class="mm-g">${DOW.map(x => `<span class="mm-w">${x}</span>`).join("")}${cells.join("")}</div></section>`;
  }
  function candHTML(c: CandidateView, compact: boolean) {
    const course = app.course(c.courseId), src = m().sources[c.sourceId];
    if (c.confirmed) return `<div class="cand done"><span class="chip st-ok">${icon("check", "s")}직접 확정</span><b>${esc(c.title)} · ${esc(c.confirmed.label)}</b><small>원문이 모호해서 직접 골랐어요 · 이유는 그대로 남겨요</small><button type="button" class="lnk" data-uncand="${esc(c.id)}">${icon("undo", "s")}되돌리기</button></div>`;
    if (c.nodate) return `<div class="cand nodate"><span class="wc-k"><span class="sw ${cc(course)}"></span>${esc(course.name)}</span><b>${esc(c.title)}</b><p class="cand-why">${esc(c.why)}</p>${src ? srcLine(src.label, srcRef(src.id)) : ""}</div>`;
    return `<div class="cand" data-cand="${esc(c.id)}" tabindex="0" aria-label="날짜 후보: ${esc(c.title)}. 끌어서 날짜에 놓거나 버튼으로 고르기">
      <span class="wc-k">${c.kind === "영상에서만" ? `<span class="vid-k">${icon("play", "s")}영상에서만</span>` : ""}<span class="sw ${cc(course)}"></span>${esc(course.name)}</span>
      <b>${esc(c.title)}</b>
      ${compact ? "" : `<p class="cand-why">${esc(c.why)}</p>`}
      ${src ? `<blockquote class="quote">${src.timecode ? `<button type="button" class="tc" ${srcRef(src.id)}>${icon("play", "s")}<span class="num">${esc(src.timecode)}</span></button>` : ""}${quoteHtml(src)}</blockquote>${srcLine(src.label, srcRef(src.id))}` : ""}
      <div class="cand-btns">${c.options.map((o, i) => `<button type="button" class="btn sm ghost" data-pick="${esc(c.id)}" data-i="${i}">${esc(o.label)}로</button>`).join("")}</div>
      ${compact ? "" : `<span class="grip">${icon("grip")}</span>`}</div>`;
  }
  function sideHTML(vm: ViewModel) {
    const far = matDates(vm).filter(({ d }) => wDay(d.date) === null), live = vm.source === "live";
    const courseAv = vm.availability.courses;
    return `${miniMonth(vm)}
      <section class="cs-sec"><h4>과목</h4>${live && !vm.courses.length ? `<p class="t-cap muted">${esc(courseAv.reason)}</p>` : ""}${vm.courses.map(c => `<label class="cs-f"><input type="checkbox" ${hidden.has(c.id) ? "" : "checked"} data-f="${esc(c.id)}" class="sr"><span class="cb ${cc(c)} ${hidden.has(c.id) ? "off" : ""}">${icon("check", "s")}</span>${esc(c.name)}</label>`).join("")}</section>
      ${live ? `<section class="cs-sec"><h4>날짜 후보</h4><lms-course-dates calendar></lms-course-dates></section>`
        : `<section class="cs-sec"><h4>날짜 후보 <span class="t-cap muted">끌어서 확정</span></h4><div class="cs-cands">${vm.candidates.map(c => candHTML(c, false)).join("")}</div></section>`}
      <section class="cs-sec"><h4>내 자료 날짜 <span class="t-cap muted">${live && !vm.materials.length ? "" : matDates(vm).length}</span><button type="button" class="lnk" data-mat-add>${icon("plus", "s")}추가</button></h4>
        ${vm.materials.length ? far.slice(0, 5).map(({ x, d }) => matRow(x, d)).join("") + (far.length ? "" : '<p class="t-cap muted">이번 주 칸에 모두 있어요</p>') : '<p class="t-cap muted">공지나 강의노트를 붙여넣으면 날짜 후보가 여기에 와요</p>'}</section>
      ${live ? `<p class="cs-legend t-cap"><span>종일 칸의 과목 칩 = 시간표 수업 · 요일과 교시만 알아요</span></p>`
        : `<p class="cs-legend t-cap"><span><i class="lg lg-dash"></i>점선 = 확인 전</span><span><i class="lg lg-hatch"></i>빗금 = 휴강</span><span><i class="lg lg-vid">${icon("play", "s")}</i>영상에서만</span></p>`}`;
  }
  function matRow(x: MaterialView, d: MaterialView["analysis"]["dates"][number]) {
    return `<button type="button" class="mat-row ${d.needsReview ? "review" : ""}" data-mat-src="${esc(x.id)}" data-start="${d.start}" data-end="${d.end}"><span class="mat-row-h"><b class="num">${esc(d.date ?? "날짜 미정")}${d.time ? " " + esc(d.time) : ""}</b>${d.needsReview ? '<span class="chip st-draft">확인 필요</span>' : ""}</span><span class="quote">${materialQuote(x.material.body, d.start, d.end)}</span><small>${esc(x.material.title)} · ${esc(x.material.course)}</small></button>`;
  }

  // ---------- week ----------
  function weekHTML(vm: ViewModel) {
    const y = (hh: number) => (hh - H0) * PX, now = toHours(vm.clock.time), td = vm.clock.dayIndex;
    const cand = vm.candidates.find(c => !c.nodate);
    const cols = vm.week.days.map((d, i) => {
      const evs = vm.week.events.filter(e => e.day === i).map(e => {
        const c = app.course(e.courseId), short = e.end - e.start <= 1;
        const cls = ["event", "ev", cc(c), e.state === "cancelled" && "cancel", e.state === "study" && "study", e.state === "unknown" && "unknown", short && "short", hidden.has(e.courseId) && "hidden-c"].filter(Boolean).join(" ");
        const badge = e.state === "cancelled" ? '<span class="tape">휴강</span>' : e.state === "unknown" ? `<span class="ev-st">${icon("lock", "s")}공지 확인 전</span>` : e.state === "study" ? `<span class="ev-st drvb" title="내 공부 블록">${icon("note", "s")}<span class="t">내 공부 블록</span></span>` : e.sourceId ? `<span class="ev-st">${icon("note", "s")}공지 있음</span>` : "";
        return `<div role="button" tabindex="0" class="${cls}" data-ev="${esc(e.id)}" style="top:${y(e.start)}px;height:${Math.max(26, (e.end - e.start) * PX - 4)}px"><b>${esc(e.title)}</b><small class="num">${hm(e.start)}–${hm(e.end)}</small>${badge}</div>`;
      }).join("");
      return `<div class="col ${d.today ? "is-today" : ""} ${i > 4 ? "wkend" : ""}" data-d="${i}">${evs}${d.today ? `<div class="now-line" style="top:${y(now)}px"><span></span></div>` : ""}</div>`;
    }).join("");
    const allday = vm.week.days.map((d, i) => {
      const pins: string[] = app.live() ? [`<lms-applied-calendar day="${i}"></lms-applied-calendar><lms-course-dates day="${i}"></lms-course-dates>`] : [];
      const cancels = vm.week.events.filter(e => e.day === i && e.state === "cancelled").length;
      if (cancels) pins.push(`<span class="pin hatch">휴강 ${cancels}</span>`);
      for (const a of vm.week.allDay.filter(x => x.day === i)) {
        // a live timetable meeting: the course's own colour, its period wording, never a clock time
        const cls = a.kind === "milestone" ? "due" : a.kind === "superseded" ? "old" : a.kind === "video" ? "vid" : a.kind === "class" ? `cls ${cc(app.course(a.courseId))}` : "note";
        pins.push(`<button type="button" class="pin ${cls} ${hidden.has(a.courseId) ? "hidden-c" : ""}" ${a.sourceId ? srcRef(a.sourceId) : ""} title="${esc(a.note ?? a.text)}">${a.kind === "milestone" ? "◆ " : a.kind === "video" ? icon("play", "s") : ""}${esc(a.text)}${a.kind === "milestone" && i === td + 1 ? " · D-1" : ""}</button>`);
      }
      if (cand?.confirmed && cand.confirmed.day === i) pins.push(`<span class="pin conf">✓ ${esc(cand.title.split(" · ")[1] ?? cand.title)} · 직접 확정</span>`);
      if (cand && !cand.confirmed && cand.options.some(o => o.day === i)) pins.push(`<span class="pin cand-ghost">${esc(cand.title.split(" · ")[1] ?? cand.title)}?</span>`);
      for (const { x, d: md } of matDates(vm).filter(z => wDay(z.d.date) === i)) pins.push(`<button type="button" class="pin mat ${md.needsReview ? "review" : ""}" data-mat-src="${esc(x.id)}" data-start="${md.start}" data-end="${md.end}" title="${esc(x.material.title)}">${icon("file", "s")}${esc(x.material.title)}</button>`);
      return `<div class="ad ${d.today ? "is-today" : ""}" data-d="${i}">${pins.join("")}</div>`;
    }).join("");
    return `<div class="wk" id="d-wk">
      <div class="wk-head"><span></span>${vm.week.days.map((d, i) => `<span class="${d.today ? "is-today" : ""} ${i > 4 ? "wkend" : ""}"><small>${esc(d.dow)}</small><b class="num">${d.date}</b></span>`).join("")}</div>
      <div class="wk-all"><span class="t-cap muted">종일</span>${allday}</div>
      <div class="week wk-grid" style="height:${(H1 - H0) * PX}px"><div class="wk-gut">${Array.from({ length: H1 - H0 }, (_, i) => `<span class="time num" style="top:${i * PX}px">${String(H0 + i).padStart(2, "0")}:00</span>`).join("")}<span class="now-chip num" style="top:${y(now)}px">${esc(vm.clock.time)}</span></div>${cols}</div>
      ${vm.source === "live" ? "" : '<div class="next-zone" id="d-next-zone" hidden><b>12/11(금)</b><small>다음 주</small></div>'}
    </div>`;
  }
  function liveMonthHTML(vm: ViewModel) {
    const mo = liveMonth(vm), pins = new Map<number, string[]>();
    matDates(vm).forEach(({ x, d }) => { const n = mo.inMonth(d.date); if (n) pins.set(n, [...(pins.get(n) ?? []), `<i class="mp mat">${esc(x.material.title)}</i>`]); });
    let cells = Array.from({ length: mo.lead }, (_, i) => `<div class="mo-c out"><span>${mo.prev - mo.lead + 1 + i}</span></div>`).join("");
    for (let d = 1; d <= mo.days; d++) cells += `<div class="mo-c ${d === mo.d ? "is-today" : ""}"><span class="num">${d}</span>${(pins.get(d) ?? []).join("")}<lms-applied-calendar month-day="${d}"></lms-applied-calendar><lms-course-dates month-day="${d}"></lms-course-dates></div>`;
    return `<div class="mo"><div class="mo-h">${DOW.map(x => `<span>${x}</span>`).join("")}</div><div class="mo-g">${cells}</div></div>`;
  }
  function monthHTML(vm: ViewModel) {
    if (vm.source === "live") return liveMonthHTML(vm);
    const pins = new Map<number, string[]>();
    const add = (d: number | null, html: string) => { if (!d) return; pins.set(d, [...(pins.get(d) ?? []), html]); };
    add(3, '<i class="mp hatch">휴강 · 데이터 분석</i>');
    vm.deadlines.forEach(d => add(whenDay(d.when), `<i class="mp ${cc(app.course(d.courseId))}">◆ ${esc(d.title)}</i>`));
    vm.candidates.filter(c => !c.nodate).forEach(c => {
      if (c.confirmed) { const n = c.confirmed.day === null ? 11 : c.confirmed.day; add(n, `<i class="mp conf">✓ ${esc(c.title.split(" · ")[1] ?? c.title)}</i>`); }
      else c.options.forEach(o => add(o.day === null ? 11 : o.day, `<i class="mp cand-ghost">${esc(c.title.split(" · ")[1] ?? c.title)}?</i>`));
    });
    matDates(vm).forEach(({ x, d }) => add(decDay(d.date), `<i class="mp mat">${esc(x.material.title)}</i>`));
    let cells = '<div class="mo-c out"><span>30</span></div>';
    for (let d = 1; d <= 31; d++) cells += `<div class="mo-c ${d === 3 ? "is-today" : ""}"><span class="num">${d}</span>${(pins.get(d) ?? []).join("")}</div>`;
    return `<div class="mo"><div class="mo-h">${DOW.map(x => `<span>${x}</span>`).join("")}</div><div class="mo-g">${cells}</div></div>`;
  }

  // ---------- plan (gantt) ----------
  interface Lane { label: string; courseId: string; tasks: Extract<PlanRowView, { kind: "task" }>[]; ms: Extract<PlanRowView, { kind: "milestone" }>[] }
  function lanes(vm: ViewModel): Lane[] {
    const out: Lane[] = [];
    for (const r of vm.plan.rows) {
      if (r.kind === "group") { out.push({ label: r.label, courseId: "", tasks: [], ms: [] }); continue; }
      const ln = out[out.length - 1];
      if (!ln) continue;
      if (r.kind === "task") { ln.tasks.push(r); ln.courseId = r.courseId; } else { ln.ms.push(r); ln.courseId = r.courseId; }
    }
    return out;
  }
  const laneH = (ln: Lane) => Math.max(112, 24 + ln.tasks.length * 32 + 40);
  /** Live: no plan rows exist (they come from collected deadlines); an honest empty plan, no story bars. */
  function livePlanHTML(vm: ViewModel) {
    return `<div class="plan gantt d-plan-empty" id="d-plan">
      <div class="gantt-head"><b>플랜</b><span class="muted">${esc(vm.plan.range)}</span></div>
      ${vm.plan.agentCount > 0 ? `<p data-proposal-task-count>최근 제안 작업 ${vm.plan.agentCount}건</p>` : ""}
      <div class="td-unavail"><span class="td-q t-num-m" aria-hidden="true">?</span><div><b class="t-title">플랜에 올릴 것이 아직 없어요</b><p class="t-label soft">${esc(vm.availability.deadlines.reason)} · 과제와 마감을 읽어 오면 공부 계획 막대를 여기서 끌어 옮겨요.</p></div></div>
    </div>`;
  }
  function planHTML(vm: ViewModel) {
    if (vm.source === "live") return livePlanHTML(vm);
    const L = lanes(vm);
    let top = 0;
    const lab: string[] = [], body: string[] = [];
    for (const ln of L) {
      const c = app.course(ln.courseId), H = laneH(ln);
      const [name, sub] = ln.label.split(" · ");
      lab.push(`<div class="pl-lane" style="height:${H}px"><span class="sw ${cc(c)}"></span><div><b>${esc(name ?? ln.label)}</b><small>${esc(sub ?? "")}</small></div></div>`);
      ln.tasks.forEach((t, i) => {
        const w = t.span * DW - 4, ghost = t.who === "agent", narrow = ghost && w < 150;
        body.push(`<div class="bar pbar ${ghost ? "ghost" : "me"} ${narrow ? "narrow" : ""}" data-bar="${esc(t.id)}" style="left:${t.start * DW}px;width:${w}px;top:${top + 14 + i * 32}px" tabindex="0" role="slider" aria-label="${esc(t.name)} · ${esc(vm.plan.days[t.start] ?? "")}일 시작" aria-valuenow="${t.start}" aria-valuemin="0" aria-valuemax="${vm.plan.days.length - t.span}" title="${esc(t.name)}">${narrow ? "" : `<span class="pb-t">${ghost ? orb() : ""}${esc(t.name)}</span>`}${ghost ? '<button type="button" class="pb-acc" data-acc="1">수락</button>' : w > 120 ? `<span class="pct num">${Math.round(t.progress * 100)}%</span>` : ""}${narrow ? `<span class="pb-out" aria-hidden="true">${orb()}${esc(t.name)} · 에이전트 제안</span>` : ""}</div>`);
      });
      // a deadline near the right edge carries its label on the left so it never clips
      ln.ms.forEach((ms, i) => body.push(`<span class="ms ${ms.at * DW + (ms.name.length + ms.lock.length) * 8 + 48 > vm.plan.days.length * DW ? "flip" : ""}" data-ms="${esc(ms.id)}" style="left:${ms.at * DW}px;top:${top + 22 + ln.tasks.length * 32 + i * 22}px" title="${esc(ms.name)} · ${esc(ms.lock)}"><i></i><small>${esc(ms.name)} · ${esc(ms.lock)} ${icon("lock", "s")}</small></span>`));
      top += H;
    }
    const now = vm.plan.todayIndex + (toHours(vm.clock.time) / 24);
    return `<div class="plan gantt" id="d-plan">
      <div class="gantt-head"><b>플랜</b><span class="muted">막대를 끌면 앞뒤 단계가 이어져 보여요 · ◆ 마감은 원문에서 와서 잠겨 있어요</span><span class="sp"></span><span class="pl-legend"><i class="lg-pre"></i>선행<i class="lg-post"></i>후행</span></div>
      <div class="pl-grid"><div class="pl-lanes"><div class="pl-dh"></div>${lab.join("")}</div>
        <div class="pl-scroll"><div class="pl-chart" style="width:${vm.plan.days.length * DW}px">
          <div class="pl-days">${vm.plan.days.map((d, i) => `<span class="${i === vm.plan.todayIndex ? "is-today" : ""}"><small>${esc(vm.plan.dows[i] ?? "")}</small>${i === 0 ? "11/" : "12/"}${esc(d)}</span>`).join("")}</div>
          <div class="pl-body" style="height:${top}px">${body.join("")}
            <div class="today" style="left:${now * DW}px"><b>오늘 ${esc(vm.clock.time)}</b></div>
            <svg class="pl-wires" id="d-pl-wires"></svg>
            <span class="late" id="d-late" hidden>${icon("alert", "s")}마감 뒤로 밀림</span>
          </div></div></div></div>
      <div class="gantt-foot"><span class="muted">${vm.plan.agentCount ? `에이전트가 낸 막대 ${vm.plan.agentCount}개는 점선 · 수락 전에는 내 계획이 아니에요` : "모든 막대가 내 계획이에요"}</span><span class="sp"></span>${lastAgent.length ? `<button type="button" class="btn sm ghost-d" id="d-plan-unagent">${icon("undo", "s")}수락 되돌리기</button>` : ""}<button type="button" class="btn sm ghost-d" id="d-plan-undo">${icon("undo", "s")}되돌리기</button><button type="button" class="btn sm ghost-d" id="d-plan-reset">처음 계획으로</button></div>
    </div>`;
  }
  function taskRows(vm: ViewModel) { return vm.plan.rows.filter((r): r is Extract<PlanRowView, { kind: "task" }> => r.kind === "task"); }
  function chainOf(id: string) {
    const tasks = taskRows(m()), pre = new Set<string>(), post = new Set<string>();
    let curT = tasks.find(t => t.id === id);
    while (curT && curT.deps[0]) { const d = curT.deps[0]; pre.add(d); curT = tasks.find(t => t.id === d); }
    const q = [id];
    while (q.length) { const n = q.shift() ?? ""; tasks.filter(t => t.deps.includes(n)).forEach(t => { post.add(t.id); q.push(t.id); }); }
    return { pre, post, chain: new Set([id, ...pre, ...post]) };
  }
  function wires(active: ReturnType<typeof chainOf> | null) {
    const svg = $<SVGSVGElement>("#d-pl-wires", host);
    if (!svg?.parentElement) return;
    const body = svg.parentElement, br = body.getBoundingClientRect();
    svg.setAttribute("width", String(body.scrollWidth)); svg.setAttribute("height", String(body.offsetHeight));
    const R = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left - br.left, r: r.right - br.left, t: r.top - br.top, b: r.bottom - br.top, m: r.top - br.top + r.height / 2 }; };
    let html = "", late: { x: number; y: number } | null = null;
    const vm = m(), tasks = taskRows(vm);
    for (const t of tasks) {
      const el = $(`[data-bar="${CSS.escape(t.id)}"]`, host);
      if (!el) continue;
      const B = R(el);
      for (const d of t.deps) {
        const a = $(`[data-bar="${CSS.escape(d)}"]`, host);
        if (!a) continue;
        const A = R(a), hi = active && active.chain.has(t.id) && active.chain.has(d) ? "hi" : "";
        const x1 = A.r, y1 = A.m, x2 = B.l, y2 = B.m;
        const dd = x2 >= x1 + 12 ? roundedPath([[x1, y1], [x1 + 8, y1], [x1 + 8, y2], [x2, y2]], 6) : roundedPath([[x1, y1], [x1 + 8, y1], [x1 + 8, (y1 + y2) / 2], [x2 - 8, (y1 + y2) / 2], [x2 - 8, y2], [x2, y2]], 6);
        html += `<path class="${hi} ${x2 < x1 ? "bad" : ""}" d="${dd}"/>`;
      }
    }
    for (const r of vm.plan.rows) {
      if (r.kind !== "milestone") continue;
      const msEl = $(`[data-ms="${CSS.escape(r.id)}"] i`, host);
      if (!msEl) continue;
      const M = R(msEl);
      for (const d of r.deps) {
        const el = $(`[data-bar="${CSS.escape(d)}"]`, host), t = tasks.find(x => x.id === d);
        if (!el || !t) continue;
        const B = R(el), broken = t.start + t.span > r.at + 0.01;
        html += `<path class="ms-w ${broken ? "broken" : ""} ${active?.chain.has(d) ? "hi" : ""}" d="${roundedPath([[B.r, B.m], [B.r + 10, B.m], [B.r + 10, (M.t + M.b) / 2], [M.l, (M.t + M.b) / 2]], 6)}"/>`;
        if (broken) late = { x: B.r + 14, y: B.t - 26 };
      }
    }
    svg.innerHTML = html;
    const lt = $("#d-late", host);
    if (lt) { lt.hidden = !late; if (late) { lt.style.left = late.x + "px"; lt.style.top = Math.max(0, late.y) + "px"; } }
  }
  function bindPlan() {
    requestAnimationFrame(() => wires(null));
    const plan = $("#d-plan", host);
    if (!plan) return;
    plan.addEventListener("pointerdown", e => {
      const el = closest<HTMLElement>(e, ".pbar");
      if (!el || closest(e, "button")) return;
      e.preventDefault();
      const id = el.dataset.bar ?? "", t = taskRows(m()).find(x => x.id === id);
      if (!t) return;
      const x0 = e.clientX, s0 = t.start, ch = chainOf(id);
      plan.classList.add("dragging");
      $$<HTMLElement>(".pbar", plan).forEach(n => { const i = n.dataset.bar ?? ""; n.classList.toggle("pre", ch.pre.has(i)); n.classList.toggle("post", ch.post.has(i)); n.classList.toggle("dimmed", !ch.chain.has(i)); });
      el.classList.add("active"); el.setPointerCapture(e.pointerId);
      let pos = s0;
      const mv = (ev: PointerEvent) => {
        pos = Math.max(0, Math.min(m().plan.days.length - t.span, s0 + (ev.clientX - x0) / DW));
        el.style.left = pos * DW + "px";
        el.style.transform = `translateY(-2px) rotate(${Math.max(-1.5, Math.min(1.5, ev.movementX * 0.2))}deg)`;
        wires(ch);
      };
      const up = () => {
        el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
        const snapped = Math.round(pos), from = (pos - snapped) * DW;
        el.style.left = snapped * DW + "px"; el.style.transform = "";
        anim(el, [{ transform: `translateX(${from}px)` }, { transform: "none" }], { duration: 380, easing: E.snap, fill: "none" });
        plan.classList.remove("dragging");
        $$<HTMLElement>(".pbar", plan).forEach(n => n.classList.remove("pre", "post", "dimmed", "active"));
        if (snapped !== s0) { planUndo.push([{ id, start: s0 }]); app.act("calendar", () => ctx.actions.plan.move(id, snapped)); afterMove(id); }
        else wires(null);
      };
      el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    });
    plan.addEventListener("keydown", e => {
      const el = closest<HTMLElement>(e, ".pbar");
      if (!el || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      const id = el.dataset.bar ?? "", t = taskRows(m()).find(x => x.id === id);
      if (!t) return;
      planUndo.push([{ id, start: t.start }]);
      app.act("calendar", () => ctx.actions.plan.move(id, t.start + (e.key === "ArrowLeft" ? -1 : 1)));
      afterMove(id);
      $<HTMLElement>(`[data-bar="${CSS.escape(id)}"]`, host)?.focus();
    });
  }
  function afterMove(id: string) {
    paintBody();
    const ch = chainOf(id);
    requestAnimationFrame(() => {
      wires(ch);
      life.timeout(() => wires(null), 900);
      if ($$(".ms-w.broken", host).length && chainOf(id).chain.size) toast("막대가 마감 뒤로 밀렸어요 · 마감은 원문이라 그대로예요", { ms: 3200 });
    });
  }

  // ---------- render ----------
  function render() {
    const vm = m();
    host.innerHTML = `<div class="cal ${mode === "plan" ? "plan-mode" : ""}">
      <aside class="cal-side" id="d-cal-side">${sideHTML(vm)}</aside>
      <div class="cal-main">
        <header class="cal-h"><h1 class="t-page" id="d-cal-title"></h1><span class="chip">${icon("clock", "s")}${esc(vm.clock.weekLabel)}</span><span class="sp"></span>
          <div class="seg" role="tablist" id="d-cal-seg"><span class="seg-ind"></span>${(["week", "month", "plan"] as Mode[]).map(k => `<button type="button" role="tab" data-m="${k}">${{ week: "주", month: "월", plan: "플랜" }[k]}</button>`).join("")}</div>
          <span class="cal-nav"><button type="button" class="btn sm ghost" id="d-cal-today">오늘</button><button type="button" class="btn sm quiet icon" data-shift="-1" aria-label="이전">${icon("chev", "s flip")}</button><button type="button" class="btn sm quiet icon" data-shift="1" aria-label="다음">${icon("chev", "s")}</button></span></header>
        <div class="cal-cands-m" id="d-cal-cands-m"></div>
        ${app.live() ? "<lms-applied-calendar></lms-applied-calendar>" : ""}<div id="d-cal-body"></div>
      </div></div>`;
    paintBody();
  }
  function paintBody() {
    const vm = m(), body = $("#d-cal-body", host);
    if (!body) return;
    $$<HTMLElement>("#d-cal-seg button", host).forEach(b => b.setAttribute("aria-selected", String(b.dataset.m === mode)));
    segInd();
    host.querySelector(".cal")?.classList.toggle("plan-mode", mode === "plan");
    const live = vm.source === "live", av = vm.availability.calendar;
    // live: say what this calendar can and cannot show (core's reason) above the grid
    const why = live && mode !== "plan" ? `<p class="cal-why ${av.state === "ok" ? "" : "off"}">${icon(av.state === "ok" ? "eye" : av.state === "loading" ? "spin" : "lock", "s")}<span>${esc(av.reason)}</span></p>` : "";
    body.innerHTML = why + (mode === "plan" ? planHTML(vm) : mode === "month" ? monthHTML(vm) : weekHTML(vm));
    must("#d-cal-title", host).textContent = mode === "month" ? (live ? liveMonth(vm).title : "2026년 12월") : mode === "plan" ? `플랜 · ${vm.plan.range}` : vm.week.label;
    const cm = must("#d-cal-cands-m", host), open = vm.candidates.filter(c => !c.nodate);
    cm.innerHTML = mode === "plan" ? "" : open.map(c => candHTML(c, true)).join("");
    if (mode === "plan" && !live) bindPlan();
    const wk = $<HTMLElement>("#d-wk", body), tcol = wk ? $(".col.is-today", wk) : null;
    if (wk && tcol && wk.scrollWidth > wk.clientWidth + 4) wk.scrollLeft = Math.max(0, tcol.getBoundingClientRect().left - wk.getBoundingClientRect().left - 44); // today starts right at the time gutter: no sliver of the day before
    // a phone sees ~3 days of the plan: start it one day before today, where the work is
    const ps = $<HTMLElement>(".pl-scroll", body);
    if (ps && ps.scrollWidth > ps.clientWidth + 4) ps.scrollLeft = Math.max(0, (vm.plan.todayIndex - 1) * DW);
    const side = $("#d-cal-side", host); if (side) side.innerHTML = sideHTML(vm);
  }
  function segInd() {
    const on = $<HTMLElement>('#d-cal-seg [aria-selected="true"]', host), ind = $<HTMLElement>("#d-cal-seg .seg-ind", host);
    if (on && ind) { ind.style.width = on.offsetWidth + "px"; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`; }
  }
  function setMode(next: Mode, fromRoute: boolean) {
    if (next === mode && host.querySelector("#d-cal-body")?.childElementCount) return;
    mode = next;
    if (!fromRoute) { app.go("calendar", next === "week" ? null : next); return; }
    const body = $("#d-cal-body", host);
    if (!body || reduced()) { paintBody(); return; }
    body.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px)" }], { duration: 120, easing: E.out }).onfinish = () => {
      paintBody(); body.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: E.out });
    };
  }

  // ---------- interactions ----------
  function confirm(c: CandidateView, i: number | "next") {
    const o = i === "next" ? c.options.find(x => x.day === null) : c.options[i];
    if (!o) return;
    app.act("calendar", () => ctx.actions.calendar.confirm(c.id, o.day, o.label));
    paintBody();
    const pin = $(".pin.conf", host);
    anim(pin, [{ transform: "translateY(-14px) scale(1.06)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 420, easing: E.snap });
    toast(`${esc(c.title.split(" · ")[1] ?? c.title)}를 ${esc(o.label)}로 직접 확정했어요 · 모호한 이유는 카드에 남겨요`, { action: "되돌리기", onAction: () => ctx.actions.calendar.unconfirm(c.id) });
  }
  function onClick(e: MouseEvent) {
    const ev = closest<HTMLElement>(e, "[data-ev]");
    if (ev) { evPop(ev); return; }
    const b = closest<HTMLElement>(e, "button");
    if (!b || b.matches("[data-go], [data-mat-add], [data-mat-lib], [data-mat-src]")) return;
    if (b.dataset.src) { app.openSource(b.dataset.src); return; }
    if (b.dataset.m) { setMode(b.dataset.m as Mode, false); return; }
    if (b.dataset.pick) { const c = m().candidates.find(x => x.id === b.dataset.pick); if (c) confirm(c, Number(b.dataset.i)); return; }
    if (b.dataset.uncand) { app.act("calendar", () => ctx.actions.calendar.unconfirm(b.dataset.uncand ?? "")); paintBody(); return; }
    if (b.id === "d-cal-today") { const t = $(".col.is-today", host); anim(t, [{ backgroundColor: "var(--volt-soft)" }, { backgroundColor: "transparent" }], { duration: 700, fill: "none" }); t?.scrollIntoView({ block: "nearest", inline: "center", behavior: reduced() ? "auto" : "smooth" }); return; }
    if (b.dataset.shift) { toast(app.live() ? "지금은 이번 주만 보여요 · 시간표는 매주 같은 요일과 교시예요" : "데모에는 이번 주(11/30–12/6)만 있어요"); return; }
    if (b.dataset.acc) { lastAgent = app.act("calendar", () => ctx.actions.plan.acceptAgent()); paintBody(); toast("에이전트 막대를 내 계획으로 넣었어요", { action: "되돌리기", onAction: () => { ctx.actions.plan.restoreAgent(lastAgent); lastAgent = []; } }); return; }
    if (b.id === "d-plan-unagent") { ctx.actions.plan.restoreAgent(lastAgent); lastAgent = []; return; }
    if (b.id === "d-plan-undo") { const s = planUndo.pop(); if (s) { app.act("calendar", () => s.forEach(x => ctx.actions.plan.move(x.id, x.start))); paintBody(); } else toast("되돌릴 이동이 없어요"); return; }
    if (b.id === "d-plan-reset") { planUndo.length = 0; ctx.actions.plan.reset(); return; }
  }
  function onFilter(e: Event) {
    const t = e.target instanceof HTMLInputElement ? e.target : null, f = t?.dataset.f;
    if (!t || !f) return;
    if (t.checked) hidden.delete(f); else hidden.add(f);
    t.nextElementSibling?.classList.toggle("off", !t.checked);
    const c = app.course(f);
    $$<HTMLElement>(`.ev.${cc(c)}`, host).forEach(x => x.classList.toggle("hidden-c", !t.checked));
  }
  function evPop(el: HTMLElement) {
    $$(".ev-pop", document).forEach(p => p.remove());
    const vm = m(), e = vm.week.events.find(x => x.id === el.dataset.ev);
    if (!e) return;
    const c = app.course(e.courseId), src = e.sourceId ? vm.sources[e.sourceId] : undefined;
    const note = e.state === "cancelled" ? "공지 본문에서 휴강을 판정했어요 · 제목이 아니라 본문이 근거예요" : e.state === "unknown" ? "로그인 이어받기 전이라 오늘 공지는 아직 확인 못 했어요" : e.state === "study" ? "내가 넣은 공부 블록이에요 · 학교 시간표가 아니에요" : "유세인트 시간표 · 학교 데이터라 옮길 수 없어요";
    const p = document.createElement("div");
    p.className = "ev-pop src-pop"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", e.title);
    p.innerHTML = `<h4><span class="sw ${cc(c)}"></span>${esc(e.title)} <span class="t-cap muted num">${hm(e.start)}–${hm(e.end)}</span></h4>
      ${src ? `<div class="quote">${quoteHtml(src)}</div>${srcLine(src.label, srcRef(src.id), { open: "원문 보기" })}` : ""}
      <p class="t-label soft ev-note">${esc(note)}</p>
      <div class="ev-acts"><a class="btn sm ghost" href="#board" data-go="board">${icon("board", "s")}보드에서 보기</a><a class="btn sm ghost" href="#courses" data-go="courses">과목</a><button type="button" class="btn sm quiet" data-x="close">닫기</button></div>`;
    must("#d-toasts").before(p);
    const r = el.getBoundingClientRect();
    p.style.left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, r.right + 8)) + "px"; p.style.top = Math.max(12, Math.min(innerHeight - p.offsetHeight - 12, r.top)) + "px";
    anim(p, [{ opacity: 0, transform: "translateX(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: E.sheet, fill: "none" });
    const close = () => { p.remove(); document.removeEventListener("pointerdown", out, true); };
    const out = (ev: PointerEvent) => { if (!(ev.target instanceof Node) || !p.contains(ev.target)) close(); };
    life.timeout(() => document.addEventListener("pointerdown", out, true), 0);
    life.add(close);
    p.addEventListener("click", ev => { const t = ev.target instanceof Element ? ev.target.closest("[data-x], [data-go], [data-src]") : null; if (t) close(); });
  }
  /** Candidate: drag onto Friday (or the next-week zone) → user-confirmed. */
  function onCandDown(e: PointerEvent) {
    const card = closest<HTMLElement>(e, ".cand[data-cand]");
    if (!card || closest(e, "button") || mode === "plan" || e.button !== 0) return;
    const c = m().candidates.find(x => x.id === card.dataset.cand);
    if (!c) return;
    e.preventDefault();
    const r0 = card.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const ghost = card.cloneNode(true) as HTMLElement;
    ghost.classList.add("cand-fly"); Object.assign(ghost.style, { left: r0.left + "px", top: r0.top + "px", width: r0.width + "px" });
    must("#d-toasts").before(ghost); card.classList.add("picked");
    const days = c.options.flatMap(o => o.day === null ? [] : [o.day]);
    const zone = $<HTMLElement>("#d-next-zone", host);
    if (zone && c.options.some(o => o.day === null)) { zone.hidden = false; anim(zone, [{ opacity: 0, transform: "translateX(12px)" }, { opacity: 1, transform: "none" }], { duration: 200, fill: "none" }); }
    const sel = days.map(d => `.ad[data-d="${d}"], .col[data-d="${d}"]`).join(", ");
    if (sel) $$(sel, host).forEach(x => x.classList.add("can"));
    let vx = 0, lx = x0, tilt = 0, cur: [number, number] = [x0, y0], raf = 0, target: number | "next" | null = null, moved = false;
    const loop = () => {
      vx = vx * 0.8 + (cur[0] - lx) * 0.2; lx = cur[0]; tilt += ((reduced() ? 0 : Math.max(-6, Math.min(6, vx * 0.5))) - tilt) * 0.2;
      ghost.style.transform = `translate(${cur[0] - x0}px, ${cur[1] - y0}px) rotate(${tilt}deg) scale(1.03)`;
      const under = document.elementsFromPoint(cur[0], cur[1]);
      const dayEl = under.find(n => n instanceof HTMLElement && n.matches(".ad[data-d], .col[data-d]")) as HTMLElement | undefined;
      const d = dayEl ? Number(dayEl.dataset.d) : NaN;
      target = under.some(n => n.id === "d-next-zone") ? "next" : days.includes(d) ? d : null;
      $$(".can", host).forEach(x => x.classList.toggle("over", target !== null && target !== "next" && (x as HTMLElement).dataset.d === String(target)));
      zone?.classList.toggle("over", target === "next");
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const mv = (ev: PointerEvent) => { cur = [ev.clientX, ev.clientY]; if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) moved = true; };
    const up = () => {
      cancelAnimationFrame(raf); removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
      $$(".can", host).forEach(x => x.classList.remove("can", "over"));
      if (zone) zone.hidden = true;
      if (target !== null && moved) { ghost.remove(); confirm(c, target === "next" ? "next" : c.options.findIndex(o => o.day === target)); return; }
      void ghost.animate([{ transform: ghost.style.transform }, { transform: "none" }], { duration: reduced() ? 1 : 280, easing: E.io }).finished.then(() => { ghost.remove(); card.classList.remove("picked"); }, () => undefined);
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }

  return {
    mount(el) {
      host = el;
      mode = app.sub === "plan" ? "plan" : app.sub === "month" ? "month" : "week";
      render();
      host.addEventListener("click", onClick);
      host.addEventListener("change", onFilter);
      host.addEventListener("pointerdown", onCandDown);
      host.addEventListener("keydown", e => { const ev = closest<HTMLElement>(e, "[data-ev]"); if (ev && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); evPop(ev); } });
      life.on(window, "resize", () => { if (app.view === "calendar") { segInd(); if (mode === "plan") wires(null); } });
    },
    show(sub, first) {
      const want: Mode = sub === "plan" ? "plan" : sub === "month" ? "month" : "week";
      if (first) { mode = want; paintBody(); requestAnimationFrame(segInd); return; }
      if (want !== mode) setMode(want, true); else { paintBody(); requestAnimationFrame(segInd); }
    },
    hide() { $$(".ev-pop").forEach(p => p.remove()); },
    change(_vm, c, mine) {
      if (!host || !c.scopes.some(s => ["calendar", "plan", "run", "review", "materials", "todos", "inbox"].includes(s))) return;
      if (mine && c.scopes.every(s => s === "plan")) return;
      if (app.view !== "calendar") { const side = $("#d-cal-side", host); if (side) side.innerHTML = sideHTML(m()); return; }
      paintBody();
    },
  };
}
