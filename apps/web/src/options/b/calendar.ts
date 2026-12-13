// Option B 「스튜디오」 — 캘린더. Ported from trial B js/calendar.js: the planner week (library .week/.event/
// .now-line), 휴강 hatched from the notice body, the 인증 대기 outline, the video-only date as a dashed candidate
// you drag onto a day (spring snap → core calendar.confirm), locked LMS deadlines, the student's own materials'
// dates with their 원문 line, and the plan Gantt (drag bars → core plan.move, dependency chain on hover).
import { courseDateDays } from "../../live/course-dates.js";
import type { AllDayFixture, CandidateView, Change, MaterialView, PlanRowView, ViewModel, WeekEventView } from "../../core/types.js";
import { cname, course, cvar, hm, hours, isLive, sw, unavailHTML, type AppB, type ViewMod } from "./app.js";
import { $, $$, anim, clamp, closest, E, esc, evidenceHTML, ICON, lerp, must, reduced, roundedPath, svgEl, toast, undoToast } from "./kit.js";

const H0 = 9, H1 = 20, PH = 44, COLW = 56, ROWH = 44, LANEPAD = 12;
const y = (h: number) => (h - H0) * PH;
type Mode = "week" | "plan";
const DAY = 86_400_000;
/** UTC midnight of a 'YYYY-MM-DD…' date (calendar arithmetic only; the clock itself is core's KST). */
const ymd = (iso: string) => { const [yy, mo, dd] = iso.slice(0, 10).split("-").map(Number); return Date.UTC(yy ?? 1970, (mo ?? 1) - 1, dd ?? 1); };
const md = (t: number) => { const d = new Date(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };

export function initCalendar(app: AppB): ViewMod {
  const { ctx, life } = app, m = () => app.m();
  const host = must("#v-calendar");
  host.innerHTML = `<div class="cal" id="cal"></div>`;
  const cal = must("#cal");
  let mode: Mode = "week";
  const hiddenCourses = new Set<string>();
  const live = isLive(m());
  const weekStart = () => { const d = m().week.days[0]; return !d ? { m: 12, d: 1 } : d.date > 20 ? { m: 11, d: d.date } : { m: 12, d: d.date }; };
  /** Live: the shown week's Monday, from core's clock (today minus its weekday), as a UTC midnight. */
  const week0 = () => ymd(m().clock.iso) - m().clock.dayIndex * DAY;
  /** Day index (0–6) of a YYYY-MM-DD date in the shown week, or null. */
  function dayOf(iso: string | null): number | null {
    if (!iso) return null;
    if (live) { const off = Math.round((ymd(iso) - week0()) / DAY); return off >= 0 && off < 7 ? off : null; }
    const [, mo, dd] = iso.split("-").map(Number), s = weekStart();
    const off = mo === s.m ? (dd ?? 0) - s.d : mo === s.m + 1 || (s.m === 12 && mo === 1) ? (dd ?? 0) + (s.m === 11 ? 30 : 31) - s.d : -99;
    return off >= 0 && off < 7 ? off : null;
  }
  const dayLabel = (i: number) => {
    const d = m().week.days[i];
    if (!d) return "";
    return live ? `${md(week0() + i * DAY)}(${d.dow})` : `${d.date > 20 && i < 3 ? 11 : 12}/${d.date}(${d.dow})`;
  };

  // ---------- side ----------
  /** Live month: today's month from core's clock; the week's days are marked by full date, not day number. */
  function liveMonth(vm: ViewModel) {
    const t = new Date(ymd(vm.clock.iso)), yy = t.getUTCFullYear(), mo = t.getUTCMonth(), w0 = week0();
    const lead = (new Date(Date.UTC(yy, mo, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(yy, mo + 1, 0)).getUTCDate();
    const prefix = `${yy}-${String(mo + 1).padStart(2, "0")}-`, dots = courseDateDays(vm.courseDates, vm.clock.iso);
    vm.materials.forEach(mv => mv.analysis.dates.forEach(d => { if (d.date?.startsWith(prefix)) dots.add(Number(d.date.slice(8, 10))); }));
    let out = "<span></span>".repeat(lead);
    for (let d = 1; d <= days; d++) {
      const at = Date.UTC(yy, mo, d), cls = d === t.getUTCDate() ? "is-today" : at >= w0 && at < w0 + 7 * DAY ? "wk" : "";
      out += `<span class="md ${cls}">${d}${dots.has(d) ? "<i></i>" : ""}</span>`;
    }
    return { title: `${yy}년 ${mo + 1}월`, grid: out };
  }
  function miniMonth(vm: ViewModel) {
    const dots = new Set<number>();
    vm.deadlines.forEach(d => { const mt = d.when.match(/12\/(\d+)/); if (mt) dots.add(Number(mt[1])); });
    vm.materials.forEach(mv => mv.analysis.dates.forEach(d => { if (d.date?.startsWith("2026-12-")) dots.add(Number(d.date.slice(8, 10))); }));
    const today = vm.week.days.find(d => d.today)?.date ?? 3, wk = new Set(vm.week.days.map(d => d.date));
    let out = "<span></span>"; // Dec 1 2026 is a Tuesday
    for (let d = 1; d <= 31; d++) out += `<span class="md ${d === today ? "is-today" : wk.has(d) ? "wk" : ""}">${d}${dots.has(d) ? "<i></i>" : ""}</span>`;
    return out;
  }
  function candHTML(c: CandidateView) {
    const s = m().sources[c.sourceId];
    if (c.confirmed) return `<div class="cand done-c"><div class="cand-h"><span class="status done">${ICON("check")}내가 확정</span>${sw(app, c.courseId)}<span class="dim">${esc(cname(app, c.courseId))}</span></div><b>${esc(c.title)} · ${esc(c.confirmed.label)}</b>
      <p class="why">모호했던 이유는 남겨 둬요 — ${esc(c.why)}</p><div class="cand-f"><button class="btn quiet sm" type="button" data-src="${c.sourceId}">원문</button><span class="grow"></span><button class="btn quiet sm" type="button" data-unconfirm="${c.id}">되돌리기</button></div></div>`;
    return `<div class="cand" data-cand="${c.id}" tabindex="0" aria-label="날짜 후보: ${esc(c.title)} — 끌어서 날짜에 놓기">
      <div class="cand-h"><span class="kind ${c.kind === "영상에서만" ? "video" : ""}">${c.kind === "영상에서만" ? ICON("play") : ""}${esc(c.kind)}</span><span class="ci-course">${sw(app, c.courseId)}${esc(cname(app, c.courseId))}</span></div>
      <b>${esc(c.title)}</b>${s ? `<p class="cand-ev">${evidenceHTML(s)}</p>` : ""}<p class="why">${esc(c.why)}</p>
      <div class="cand-f">${c.options.length ? `<span class="dim">끌어서 날짜에 놓기</span><span class="grow"></span>${c.options.map(o => `<button class="btn quiet sm" type="button" data-pick="${c.id}" data-day="${o.day ?? ""}" data-label="${esc(o.label)}">${esc(o.label)}로 확정</button>`).join("")}`
        : `<span class="dim">날짜가 본문에 없어요 · 확정 공지가 오면 바뀌어요</span><span class="grow"></span><button class="btn quiet sm" type="button" data-src="${c.sourceId}">원문</button>`}</div></div>`;
  }
  function matLine(mv: MaterialView, start: number, end: number) {
    const b = mv.material.body, ls = b.lastIndexOf("\n", start - 1) + 1, nl = b.indexOf("\n", end), le = nl < 0 ? b.length : nl;
    return `${esc(b.slice(ls, start))}<mark>${esc(b.slice(start, end))}</mark>${esc(b.slice(end, le))}`;
  }
  function sideHTML(vm: ViewModel) {
    const open = vm.candidates.filter(c => !c.confirmed).length;
    const matDates = vm.materials.flatMap(mv => mv.analysis.dates.map(d => ({ mv, d }))).filter(x => dayOf(x.d.date) === null);
    const month = live ? liveMonth(vm) : { title: "2026년 12월", grid: miniMonth(vm) };
    return `<aside class="cal-side">
      <div class="mm"><div class="mm-h"><b>${month.title}</b><span class="mono dim">${esc(vm.clock.weekLabel.replace("2학기 ", ""))}</span></div>
        <div class="mm-g">${["월", "화", "수", "목", "금", "토", "일"].map(d => `<span class="dow">${d}</span>`).join("")}${month.grid}</div></div>
      <div class="cal-sec"><span class="sec-s">과목</span>${live && vm.availability.courses.state !== "ok" ? unavailHTML(vm.availability.courses.reason) : `<div class="chips">${vm.courses.map(c => `<button class="chip" type="button" aria-pressed="${!hiddenCourses.has(c.id)}" data-cf="${c.id}">${sw(app, c.id)}${esc(c.name)}</button>`).join("")}</div>`}</div>
      ${live ? `<div class="cal-sec"><span class="sec-s">날짜 후보 </span><lms-course-dates calendar></lms-course-dates></div>`
        : `<div class="cal-sec"><span class="sec-s">날짜 후보 <span class="mono">${open}</span></span><div class="tray-c" id="candTray">${vm.candidates.map(candHTML).join("")}</div></div>`}
      ${vm.materials.length ? `<div class="cal-sec"><span class="sec-s">내 자료 날짜 <span class="mono">${vm.materials.reduce((a, x) => a + x.analysis.dates.length, 0)}</span></span>
        ${matDates.length ? matDates.slice(0, 6).map(({ mv, d }) => `<div class="cand mat-c"><div class="cand-h"><span class="kind">내 자료</span><span class="dim">${esc(mv.material.course)}</span>${d.needsReview ? `<span class="lms-badge lms-badge--review">확인 필요</span>` : ""}</div><b class="mono">${esc(d.date ?? "날짜 미정")}${d.time ? " " + esc(d.time) : ""}</b><p class="cand-ev">${matLine(mv, d.start, d.end)}</p><div class="cand-f"><span class="dim">${esc(mv.material.title)}</span><span class="grow"></span><button class="btn quiet sm" type="button" data-mat-src="${esc(mv.id)}" data-start="${d.start}" data-end="${d.end}">원문</button></div></div>`).join("") : `<p class="dim empty-c">이번 주 칸에 표시했어요.</p>`}</div>` : ""}
      ${live ? `<div class="cal-legend"><span><i class="lg cls"></i>시간표 · 요일과 교시만</span><span><i class="lg mine"></i>내 자료 날짜</span></div>`
        : `<div class="cal-legend"><span><i class="lg off"></i>휴강 · 공지 본문</span><span><i class="lg ghost"></i>후보 · 확인 전</span><span><i class="lg vid">${ICON("play")}</i>영상에서만</span><span><i class="lg mine"></i>내 일정</span><span><i class="lg dl">◆</i>LMS 마감 (잠김)</span></div>`}
    </aside>`;
  }

  // ---------- week ----------
  function evHTML(e: WeekEventView) {
    const top = y(e.start) + 2, h = y(e.end) - y(e.start) - 4, c = course(app, e.courseId);
    if (e.state === "study") return `<div class="event mine" style="top:${top}px;height:${h}px" data-ev="${e.id}" data-course="${e.courseId}" tabindex="0"><b>${esc(e.title)}</b><small>${hm(e.start)}–${hm(e.end)} · 내 일정</small></div>`;
    const cls = e.state === "cancelled" ? " off" : e.state === "unknown" ? " auth" : "";
    const tag = e.state === "cancelled" ? `<span class="kind off">휴강</span>` : e.state === "unknown" ? `<span class="status auth">${ICON("lock")}확인 전</span>` : "";
    // today's classes carry the model's own note (e.g. the room change read after the hand-off resumed)
    const vm = m(), cl = vm.week.days[e.day]?.today ? vm.classes.find(x => x.courseId === e.courseId && Math.abs(x.start - e.start) < .01) : undefined;
    const sub = e.state === "cancelled" ? "공지 본문 · 보강 미정" : cl?.note ? cl.note.split(" · ").slice(1).join(" · ") || (c?.room ?? "") : c?.room ?? "";
    return `<div class="event ev-c${cls}" style="top:${top}px;height:${h}px;--ev-c:${cvar(app, e.courseId)}" data-ev="${e.id}" data-course="${e.courseId}" tabindex="0"><b class="t">${esc(e.title)}</b><small>${hm(e.start)}–${hm(e.end)} · ${esc(sub)}</small>${tag}</div>`;
  }
  function adHTML(a: AllDayFixture) {
    if (a.kind === "class") return `<div class="ad cls-ad" style="--ev-c:${cvar(app, a.courseId)}" data-ad="${a.id}" role="button" tabindex="0" title="${esc(a.note ?? "")}">${sw(app, a.courseId)}${esc(a.text)}</div>`;
    const cls = a.kind === "superseded" ? "changed" : a.kind === "video" ? "vid" : "";
    return `<div class="ad ${cls}" data-ad="${a.id}" role="button" tabindex="0">${a.kind === "superseded" ? `<s>${esc(a.text)}</s><span>${esc(a.note ?? "")}</span>` : `${a.kind === "video" ? ICON("play") : ""}${esc(a.text)}`}</div>`;
  }
  function weekHTML(vm: ViewModel) {
    const now = hours(vm.clock.time), todayI = vm.week.days.findIndex(d => d.today);
    const cols = vm.week.days.map((d, i) => {
      const evs = vm.week.events.filter(e => e.day === i && !hiddenCourses.has(e.courseId)).map(evHTML).join("");
      const pins = vm.week.allDay.filter(a => a.day === i && a.kind === "milestone").map(a => { const t = a.text.match(/^(\d{1,2}):(\d{2})\s*(.*)$/); return t ? `<div class="dl-pin" style="top:${y(Number(t[1]) + Number(t[2]) / 60) - 11}px" data-ad="${a.id}" role="button" tabindex="0"><span>◆</span>${esc(t[1])}:${esc(t[2])} ${esc(t[3])}<i>${ICON("lock")}</i></div>` : ""; }).join("");
      const nowL = d.today && now >= H0 && now <= H1 ? `<div class="now-line" style="top:${y(now)}px"><span></span><b class="mono">${esc(vm.clock.time)}</b></div>` : "";
      return `<div class="col day${d.today ? " is-today" : ""}${i > 4 ? " wkend" : ""}" data-day="${i}">${evs}${pins}${nowL}</div>`;
    }).join("");
    const allday = vm.week.days.map((d, i) => {
      const off = vm.week.events.filter(e => e.day === i && e.state === "cancelled").length;
      const items = vm.week.allDay.filter(a => a.day === i && !(a.kind === "milestone" && /^\d{1,2}:\d{2}/.test(a.text)) && !(a.kind === "class" && hiddenCourses.has(a.courseId))).map(adHTML).join("");
      const cands = vm.candidates.filter(c => !c.confirmed && c.options.some(o => o.day === i)).map(c => `<div class="ad ghost" data-cand-ghost="${c.id}">후보 · ${esc(c.title.split(" · ").pop() ?? c.title)}?</div>`).join("");
      const conf = vm.candidates.filter(c => c.confirmed?.day === i).map(c => `<div class="ad cand-ad" data-cand-src="${c.id}" role="button" tabindex="0">${ICON("play")}${esc(c.title.split(" · ").pop() ?? c.title)} · 내가 확정</div>`).join("");
      const mats = vm.materials.flatMap(mv => mv.analysis.dates.filter(dt => dayOf(dt.date) === i).map(dt => `<div class="ad mat-ad${dt.needsReview ? " review" : ""}" data-mat-src="${esc(mv.id)}" data-start="${dt.start}" data-end="${dt.end}" role="button" tabindex="0" title="${esc(mv.material.title)}"><i class="sw" style="--c:var(--lime)"></i>${dt.time ? esc(dt.time) + " " : ""}${esc(mv.material.title)}${dt.needsReview ? " · 확인 필요" : ""}</div>`)).join("");
      return `<div class="ad-cell${d.today ? " is-today" : ""}${i > 4 ? " wkend" : ""}" data-drop="${i}">${off ? `<div class="ad off-ad">휴강 ${off}</div>` : ""}${items}${cands}${conf}${mats}${live ? `<lms-applied-calendar day="${i}"></lms-applied-calendar><lms-course-dates day="${i}"></lms-course-dates>` : ""}</div>`;
    }).join("");
    return `<div class="week planner" id="week">
      <div class="wk-head"><span></span>${vm.week.days.map((d, i) => `<span class="wk-d${d.today ? " is-today" : ""}${i > 4 ? " wkend" : ""}"><small>${esc(d.dow)}</small><b>${d.date}</b></span>`).join("")}</div>
      <div class="wk-ad"><span class="mono dim">종일</span>${allday}</div>
      <div class="wk-grid"><div class="times">${Array.from({ length: H1 - H0 + 1 }, (_, i) => `<span style="top:${i * PH}px">${String(H0 + i).padStart(2, "0")}:00</span>`).join("")}</div>${cols}${todayI >= 0 && now >= H0 && now <= H1 ? `<div class="now-all" style="top:${y(now)}px"></div>` : ""}</div>
    </div>`;
  }

  // ---------- plan Gantt ----------
  interface Bar { row: PlanRowView & { kind: "task" | "milestone" }; lane: number; r: number }
  /** One task per row; a milestone shares its dependency's row. An agent suggestion's label (제안 · … · 수락)
   *  gets the row under its dashed bar, so it never covers the ◆ deadline that follows the bar (V-DEF-11). */
  function planLayout(vm: ViewModel) {
    const lanes: { label: string; courseId: string; bars: Bar[]; rows: number; next: number }[] = [];
    for (const row of vm.plan.rows) {
      if (row.kind === "group") { lanes.push({ label: row.label, courseId: "", bars: [], rows: 1, next: 0 }); continue; }
      const lane = lanes[lanes.length - 1] ?? (lanes.push({ label: "", courseId: "", bars: [], rows: 1, next: 0 }), lanes[0]!);
      lane.courseId ||= row.courseId;
      const r = row.kind === "task" ? lane.next : Math.max(0, lane.bars.find(b => row.deps.includes(b.row.id))?.r ?? 0);
      if (row.kind === "task") lane.next += row.who === "agent" ? 2 : 1;
      lane.bars.push({ row, lane: lanes.length - 1, r }); lane.rows = Math.max(lane.rows, r + 1, lane.next);
    }
    return lanes;
  }
  const laneH = (rows: number) => rows * ROWH + LANEPAD * 2;
  /** Live plan header: the month only where it starts (first column, the 1st), the day number elsewhere. */
  const planDay = (i: number) => { const t = week0() + i * DAY, d = new Date(t).getUTCDate(); return i === 0 || d === 1 ? md(t) : String(d); };
  function planHTML(vm: ViewModel) {
    const lanes = planLayout(vm), N = vm.plan.days.length, total = lanes.reduce((a, l) => a + laneH(l.rows), 0);
    return `<div class="gantt plan-g" id="planG">
      <div class="gantt-head pg-head"><span class="sec">플랜</span><span class="dim">${live ? "마감과 수집 결과가 연결되면 여기에 단계가 생겨요" : "막대를 끌면 앞뒤 단계가 같이 보여요 · ◆ LMS 마감은 원문에서 와서 잠겨 있어요"}</span><span class="grow"></span><span class="mono dim" id="planMsg"></span></div>
      <div class="pg-wrap"><div class="pg-lanes">${lanes.map(l => `<div class="pg-lane" style="height:${laneH(l.rows)}px">${sw(app, l.courseId)}<b>${esc(l.label.split(" · ").pop() ?? l.label)}</b><small>${esc(cname(app, l.courseId))}</small></div>`).join("")}</div>
        <div class="pg-chart" id="pgChart" style="width:${N * COLW}px">
          <div class="pg-days">${vm.plan.days.map((d, i) => `<span class="${i === vm.plan.todayIndex ? "is-today" : ""}${vm.plan.dows[i] === "토" || vm.plan.dows[i] === "일" ? " wkend" : ""}" style="left:${i * COLW}px;width:${COLW}px" title="${esc(vm.plan.dows[i])}">${live ? planDay(i) : `${Number(d) > 20 ? "11" : "12"}/${esc(d)}`}</span>`).join("")}</div>
          <div class="pg-body" style="height:${total}px">${vm.plan.days.map((_, i) => `<i class="pg-col${vm.plan.dows[i] === "토" || vm.plan.dows[i] === "일" ? " wkend" : ""}" style="left:${i * COLW}px;width:${COLW}px"></i>`).join("")}
            ${lanes.map((_, i) => `<i class="pg-sep" style="top:${lanes.slice(0, i).reduce((a, l) => a + laneH(l.rows), 0)}px"></i>`).join("")}<svg class="g-wires" id="pgWires" aria-hidden="true"></svg>
            <div class="today" style="left:${(vm.plan.todayIndex + hours(vm.clock.time) / 24) * COLW}px"><b>오늘 ${esc(vm.clock.time)}</b></div></div></div></div>
      ${live ? `<div class="pg-foot">${vm.plan.agentCount > 0 ? `<p data-proposal-task-count>최근 제안 작업 ${vm.plan.agentCount}건</p>` : ""}${unavailHTML(vm.availability.deadlines.reason)}</div>` : `<div class="pg-foot"><span class="dim">막대를 끌어 보세요 · 마감 뒤로 밀리면 연결선이 끊겨요${vm.plan.agentCount ? ` · 에이전트 제안 ${vm.plan.agentCount}` : ""}</span><span class="grow"></span><button class="btn quiet sm" type="button" data-plan="reset">${ICON("undo")}처음대로</button></div>`}</div>`;
  }
  function placeBars(vm: ViewModel) {
    const body = $(".pg-body", cal); if (!body) return;
    $$(".bar, .ms, .ghost-lab", body).forEach(n => n.remove());
    const lanes = planLayout(vm);
    let top0 = 0;
    for (const l of lanes) {
      for (const b of l.bars) {
        const top = top0 + LANEPAD + b.r * ROWH + 8, n = document.createElement("div");
        if (b.row.kind === "milestone") { n.className = "ms"; n.dataset.id = b.row.id; n.style.cssText = `left:${b.row.at * COLW - 3}px;top:${top}px`; n.innerHTML = `<i>◆</i><span>${esc(b.row.name)}</span>${ICON("lock")}`; body.append(n); continue; }
        const t = b.row, x = t.start * COLW + 3, w = t.span * COLW - 6;
        if (t.who === "agent") {
          n.className = "bar ghost-bar"; n.dataset.id = t.id; n.style.cssText = `left:${x}px;top:${top}px;width:${w}px`; body.append(n);
          const lab = document.createElement("div"); lab.className = "ghost-lab"; lab.style.cssText = `left:${x}px;top:${top + ROWH - 8}px`;
          lab.innerHTML = `${ICON("agent")}<span>제안 · ${esc(t.name)}</span><span class="gl-d">파생 · 근거 퀴즈 3 공지</span><button type="button" data-gh="ok">수락</button>`;
          body.append(lab); continue;
        }
        n.className = "bar plan-bar" + (w < 120 ? " nopct" : ""); n.dataset.id = t.id; n.tabIndex = 0;
        n.style.cssText = `left:${x}px;top:${top}px;width:${w}px;--c:${cvar(app, t.courseId)}`;
        n.setAttribute("aria-label", `${t.name} · ←→로 하루씩 옮기기`); n.title = t.name;
        n.innerHTML = `<span class="bt">${esc(t.name)}</span><span class="pct mono">${Math.round(t.progress * 100)}%</span><span class="pfill" style="width:${t.progress * 100}%"></span>`;
        body.append(n);
      }
      top0 += laneH(l.rows);
    }
    labelOutside(body);
    planWires(vm);
  }
  /** A name that does not fit its bar goes outside it — never cut mid-word — on the side where nothing else
   *  sits in the same row (a milestone right after a short bar pushes its name to the left). */
  function labelOutside(body: HTMLElement) {
    const things = $$(".plan-bar, .ms, .ghost-bar, .ghost-lab", body);
    for (const n of $$(".plan-bar", body)) {
      const bt = n.querySelector<HTMLElement>(".bt");
      if (!bt || bt.scrollWidth <= bt.clientWidth + 1) continue;
      n.classList.add("outside", "nopct");
      const lw = bt.offsetWidth + 8, L = n.offsetLeft, R = L + n.offsetWidth;
      const hit = (a: number, b: number) => things.some(o => o !== n && Math.abs(o.offsetTop - n.offsetTop) < 4 && o.offsetLeft < b && o.offsetLeft + o.offsetWidth > a);
      if (hit(R, R + lw) && !hit(L - lw, L) && L - lw >= 0) n.classList.add("flip");
    }
  }
  function chain(vm: ViewModel, id: string) {
    const rows = vm.plan.rows.filter((r): r is PlanRowView & { kind: "task" | "milestone" } => r.kind !== "group"), pre = new Set<string>(), post = new Set<string>();
    const up = (x: string) => rows.find(r => r.id === x)?.deps.forEach(d => { if (!pre.has(d)) { pre.add(d); up(d); } });
    const dn = (x: string) => rows.filter(r => r.deps.includes(x)).forEach(r => { if (!post.has(r.id)) { post.add(r.id); dn(r.id); } });
    up(id); dn(id); return { id, pre, post };
  }
  function planWires(vm: ViewModel, focus?: ReturnType<typeof chain>, live?: Map<string, number>) {
    const svg = $("#pgWires", cal), body = $(".pg-body", cal); if (!svg || !body) return;
    svg.innerHTML = "";
    const late: string[] = [];
    const rows = vm.plan.rows.filter((r): r is PlanRowView & { kind: "task" | "milestone" } => r.kind !== "group");
    for (const b of rows) for (const a of b.deps) {
      const A = rows.find(r => r.id === a), na = $<HTMLElement>(`[data-id="${a}"]`, body), nb = $<HTMLElement>(`[data-id="${b.id}"]`, body);
      if (!A || !na || !nb) continue;
      const startA = live?.get(a) ?? (A.kind === "task" ? A.start : A.at), endA = A.kind === "task" ? startA + A.span : startA;
      const startB = live?.get(b.id) ?? (b.kind === "task" ? b.start : b.at);
      const x1 = na.offsetLeft + (A.kind === "task" ? na.offsetWidth : 7), y1 = na.offsetTop + 12, x2 = nb.offsetLeft + (b.kind === "task" ? 0 : -4), y2 = nb.offsetTop + 12;
      const broken = endA > startB + 0.01, mx = Math.max(x1 + 10, Math.min(x2 - 10, x1 + 14));
      const d = broken ? `M${x1},${y1} L${x1 + 12},${y1} L${x1 + 12},${(y1 + y2) / 2} L${x2 - 12},${(y1 + y2) / 2} L${x2 - 12},${y2} L${x2},${y2}` : roundedPath([[x1, y1], [mx, y1], [mx, y2], [x2, y2]], 8);
      let cls = broken ? "broken" : "";
      if (focus) { if (focus.pre.has(a) && (focus.pre.has(b.id) || b.id === focus.id)) cls += " pre"; if ((a === focus.id || focus.post.has(a)) && focus.post.has(b.id)) cls += " post"; }
      svgEl("path", { d, class: cls }, svg);
      if (broken && A.kind === "task") late.push(A.name);
    }
    const msg = $("#planMsg", cal); if (msg) msg.textContent = late.length ? `마감 뒤로 밀림 · ${late.join(", ")}` : "";
    $("#planG", cal)?.classList.toggle("late", late.length > 0);
  }

  // ---------- render ----------
  function render() {
    const vm = m();
    const av = vm.availability.calendar;
    cal.innerHTML = `${sideHTML(vm)}<section class="cal-main"><header class="cal-h"><div><h2 class="cal-title">${esc(vm.week.label)}</h2><span class="mono dim">${live ? `${esc(vm.clock.weekLabel)} · 학생 계정 시간표에서 만든 일정` : `2026-2학기 · ${esc(vm.clock.weekLabel.replace("2학기 ", ""))} · 시간표와 공지에서 만든 일정`}</span>${live && av.reason ? unavailHTML(av.reason, "cal-note") : ""}</div><span class="grow"></span>
        <div class="tabs" role="tablist"><button role="tab" type="button" aria-selected="${mode === "week"}" data-cv="week">주</button><button role="tab" type="button" aria-selected="${mode === "plan"}" data-cv="plan">플랜</button></div></header>
      ${live ? "<lms-applied-calendar></lms-applied-calendar>" : ""}<div class="cal-body" id="calBody">${mode === "plan" ? planHTML(vm) : weekHTML(vm)}</div></section><div popover id="evPop" class="ev-pop"></div>`;
    if (mode === "plan") life.frame(() => placeBars(m()));
  }

  // ---------- popover ----------
  function openPop(anchor: HTMLElement, html: string) {
    const pop = must("#evPop", cal);
    pop.innerHTML = html;
    try { pop.showPopover(); } catch { pop.hidden = false; }
    const r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = r.right + 10; if (left + pw > innerWidth - 12) left = r.left - pw - 10; if (left < 12) left = 12;
    pop.style.left = left + "px"; pop.style.top = clamp(r.top, 12, innerHeight - ph - 12) + "px";
    anim(pop, [{ opacity: 0, transform: "translateY(4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 180 });
  }
  const closePop = () => { const pop = $("#evPop", cal); try { pop?.hidePopover(); } catch { /* not open */ } };
  function sourceBlock(sourceId: string | null) {
    const s = sourceId ? m().sources[sourceId] : undefined;
    return s ? `<div class="r-body">${evidenceHTML(s)}<div class="judge"><span class="orig">원문</span><b>${esc(s.note ?? "본문에서 판정")}</b></div></div><div class="src"><span>원문 · ${esc(s.label)}</span><span class="ok">${ICON("check")}본문 확인</span></div>` : "";
  }
  function eventPop(el: HTMLElement) {
    const vm = m(), e = vm.week.events.find(x => x.id === el.dataset.ev);
    if (!e) return;
    const head = e.state === "study" ? `<span class="mine-tag">내 일정</span>` : e.state === "cancelled" ? `<span class="kind off">휴강</span>` : sw(app, e.courseId);
    const body = e.state === "study" ? `<p class="pp-p">내가 만든 일정이에요. 에이전트는 확정된 일정을 바꾸지 않아요.</p>` : e.sourceId ? sourceBlock(e.sourceId) : `<p class="pp-p">${hm(e.start)}–${hm(e.end)} · ${esc(course(app, e.courseId)?.room ?? "")}</p><div class="src"><span>원문 · 학교 시간표 · 2학기</span></div>`;
    openPop(el, `<div class="pp-h">${head}<b>${esc(e.title)} · ${esc(dayLabel(e.day))} ${hm(e.start)}</b></div>${body}<div class="pp-f">${e.sourceId ? `<button class="btn quiet sm" type="button" data-pp-src="${e.sourceId}">원문 보기</button>` : ""}<button class="btn quiet sm" type="button" data-pp-go="courses/${e.courseId}">과목으로</button></div>`);
  }
  function adPop(el: HTMLElement) {
    const a = m().week.allDay.find(x => x.id === el.dataset.ad);
    if (!a) return;
    const kind = a.kind === "milestone" ? `<span class="kind due">◆ 마감</span>` : a.kind === "superseded" ? `<span class="kind">변경됨</span>` : a.kind === "video" ? `<span class="kind video">${ICON("play")}영상에서만</span>` : sw(app, a.courseId);
    const note = a.kind === "milestone" ? "LMS에서 온 마감이라 잠겨 있어요. 제출은 LMS에서 직접 해요." : a.kind === "superseded" ? "옛 일정은 지우지 않고 줄을 그어 남겨요." : a.note ?? "";
    const room = a.kind === "class" ? course(app, a.courseId)?.room : "";
    openPop(el, `<div class="pp-h">${kind}<b>${esc(a.text)}</b></div><p class="pp-p">${esc(note)}${room ? ` · ${esc(room)}` : ""}</p>${sourceBlock(a.sourceId)}<div class="pp-f">${a.sourceId ? `<button class="btn quiet sm" type="button" data-pp-src="${a.sourceId}">원문 보기</button>` : ""}${a.kind === "class" ? `<button class="btn quiet sm" type="button" data-pp-go="courses/${esc(a.courseId)}">과목으로</button>` : ""}</div>`);
  }

  // ---------- interactions ----------
  function confirmCand(id: string, day: number | null, label: string) {
    const c = m().candidates.find(x => x.id === id);
    if (!c) return;
    ctx.actions.calendar.confirm(id, day, label);
    const ev = $(`.ad.cand-ad[data-cand-src="${id}"]`, cal);
    if (ev) anim(ev, [{ transform: "scale(.92)", opacity: .4 }, { transform: "none", opacity: 1 }], { dur: 380, ease: E.snap });
    undoToast(`${esc(c.title)}을 ${esc(label)}로 정했어요 · 내가 확정 · 모호했던 이유는 카드에 남겨 뒀어요`, () => ctx.actions.calendar.unconfirm(id));
  }
  life.on(cal, "click", e => {
    const t = e.target as Element;
    const cv = closest<HTMLButtonElement>(e, "[data-cv]");
    if (cv && !cv.disabled) { mode = cv.dataset.cv as Mode; app.go("calendar", mode === "plan" ? "plan" : null); return; }
    const cf = closest<HTMLElement>(e, "[data-cf]");
    if (cf) { const id = cf.dataset.cf ?? ""; if (hiddenCourses.has(id)) hiddenCourses.delete(id); else hiddenCourses.add(id); render(); return; }
    const pick = closest<HTMLElement>(e, "[data-pick]");
    if (pick) { confirmCand(pick.dataset.pick ?? "", pick.dataset.day ? Number(pick.dataset.day) : null, pick.dataset.label ?? ""); return; }
    const un = closest<HTMLElement>(e, "[data-unconfirm]");
    if (un) { ctx.actions.calendar.unconfirm(un.dataset.unconfirm ?? ""); return; }
    const s = closest<HTMLElement>(e, "[data-src], [data-pp-src]");
    if (s) { closePop(); ctx.actions.openSource({ sourceId: s.dataset.src ?? s.dataset.ppSrc ?? "" }); return; }
    const ms = closest<HTMLElement>(e, "[data-mat-src]");
    if (ms) { ctx.actions.openSource({ materialId: ms.dataset.matSrc ?? "", start: Number(ms.dataset.start), end: Number(ms.dataset.end) }); return; }
    const cs = closest<HTMLElement>(e, "[data-cand-src]");
    if (cs) { const c = m().candidates.find(x => x.id === cs.dataset.candSrc); if (c) openPop(cs, `<div class="pp-h"><span class="kind video">${ICON("play")}${esc(c.kind)}</span><b>${esc(c.title)} · ${esc(c.confirmed?.label ?? "")} · 내가 확정</b></div>${sourceBlock(c.sourceId)}<div class="pp-f"><button class="btn quiet sm" type="button" data-pp-src="${c.sourceId}">원문 보기</button><button class="btn quiet sm" type="button" data-unconfirm="${c.id}">되돌리기</button></div>`); return; }
    const go = closest<HTMLElement>(e, "[data-pp-go]");
    if (go) { closePop(); const [v, sub] = (go.dataset.ppGo ?? "").split("/"); app.go(v as "courses", sub ?? null); return; }
    const ev = t.closest<HTMLElement>(".event[data-ev]");
    if (ev) { eventPop(ev); return; }
    const ad = t.closest<HTMLElement>("[data-ad]");
    if (ad) { adPop(ad); return; }
    if (closest(e, "[data-plan='reset']")) { ctx.actions.plan.reset(); toast("플랜을 처음대로 되돌렸어요"); return; }
    if (closest(e, "[data-gh='ok']")) { const ids = ctx.actions.plan.acceptAgent(); undoToast(`에이전트 제안 ${ids.length}개를 플랜에 넣었어요 · 확정`, () => ctx.actions.plan.restoreAgent(ids), { agent: true }); }
  });
  life.on(cal, "keydown", e => {
    const t = e.target as HTMLElement;
    if ((e.key === "Enter" || e.key === " ") && t.matches(".event[data-ev], [data-ad], [data-cand-src], [data-mat-src]")) { e.preventDefault(); t.click(); return; }
    const bar = t.closest<HTMLElement>(".plan-bar");
    if (bar && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const r = m().plan.rows.find(x => x.kind === "task" && x.id === bar.dataset.id);
      if (r?.kind === "task") { ctx.actions.plan.move(r.id, r.start + (e.key === "ArrowRight" ? 1 : -1)); $<HTMLElement>(`.plan-bar[data-id="${r.id}"]`, cal)?.focus(); }
    }
  });
  // candidate drag → day (spring snap)
  life.on(cal, "pointerdown", e => {
    const c = closest<HTMLElement>(e, ".cand[data-cand]");
    if (c && !(e.target as Element).closest("button")) { candDrag(e, c); return; }
    const bar = closest<HTMLElement>(e, ".plan-bar");
    if (bar) barDrag(e, bar);
  });
  function candDrag(e: PointerEvent, c: HTMLElement) {
    const id = c.dataset.cand ?? "", r0 = c.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top;
    const g = c.cloneNode(true) as HTMLElement;
    g.classList.add("cand-ghost-drag"); g.style.cssText = `left:0;top:0;width:${r0.width}px;transform:translate(${r0.left}px,${r0.top}px)`; must("#b-float").append(g);
    c.style.opacity = ".35";
    let px = e.clientX, py = e.clientY, vx = 0, tilt = 0, lift = 1, raf = 0, over: number | null = null;
    const cells = $$(".ad-cell, .col.day", cal);
    const frame = () => { tilt = lerp(tilt, clamp(vx * 0.05, -6, 6), 0.2); lift = lerp(lift, 1.04, 0.35); vx *= .85; g.style.transform = `translate(${px - ox}px, ${py - oy}px) rotate(${tilt}deg) scale(${lift})`; raf = requestAnimationFrame(frame); };
    raf = requestAnimationFrame(frame);
    const mv = (ev: PointerEvent) => {
      vx = ev.clientX - px; px = ev.clientX; py = ev.clientY;
      const hit = document.elementsFromPoint(px, py).find(n => n.matches?.(".ad-cell, .col.day")) as HTMLElement | undefined;
      over = hit ? Number(hit.dataset.drop ?? hit.dataset.day) : null;
      cells.forEach(n => n.classList.toggle("drop-hot", over !== null && Number(n.dataset.drop ?? n.dataset.day) === over));
    };
    const up = async () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); cancelAnimationFrame(raf);
      cells.forEach(n => n.classList.remove("drop-hot"));
      if (over === null) { await anim(g, [{ transform: g.style.transform }, { transform: `translate(${r0.left}px, ${r0.top}px)` }], { dur: 280, ease: E.io }).finished.catch(() => undefined); g.remove(); c.style.opacity = ""; return; }
      const cell = $(`.ad-cell[data-drop="${over}"]`, cal), cr = cell?.getBoundingClientRect();
      if (cr) await anim(g, [{ transform: g.style.transform }, { transform: `translate(${cr.left + 4}px, ${cr.top + 4}px) scale(${(cr.width - 8) / r0.width}, .4)`, opacity: .6 }], { dur: 380, ease: E.snap }).finished.catch(() => undefined);
      g.remove();
      confirmCand(id, over, dayLabel(over));
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
    life.add(() => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); cancelAnimationFrame(raf); g.remove(); });
  }
  function barDrag(e: PointerEvent, n: HTMLElement) {
    const vm = m(), r = vm.plan.rows.find(x => x.kind === "task" && x.id === n.dataset.id);
    if (r?.kind !== "task") return;
    const body = must(".pg-body", cal), f = chain(vm, r.id), x0 = e.clientX, N = vm.plan.days.length;
    must("#planG", cal).classList.add("focus");
    $$(".plan-bar, .ms", body).forEach(x => { x.classList.toggle("pre", f.pre.has(x.dataset.id ?? "")); x.classList.toggle("post", f.post.has(x.dataset.id ?? "")); x.classList.toggle("hot", x === n); });
    try { n.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    n.classList.add("lifted");
    let raw = r.start;
    const mv = (ev: PointerEvent) => { raw = clamp(r.start + (ev.clientX - x0) / COLW, 0, N - r.span); n.style.left = raw * COLW + 3 + "px"; planWires(m(), f, new Map([[r.id, raw]])); };
    const up = () => {
      n.removeEventListener("pointermove", mv); n.removeEventListener("pointerup", up); n.classList.remove("lifted");
      const to = Math.round(raw), from = raw * COLW + 3;
      ctx.actions.plan.move(r.id, to);
      const nn = $<HTMLElement>(`.plan-bar[data-id="${r.id}"]`, cal);
      if (nn && !reduced()) nn.animate([{ transform: `translateX(${from - (to * COLW + 3)}px)` }, { transform: "none" }], { duration: 380, easing: E.snap });
      life.timeout(() => { $("#planG", cal)?.classList.remove("focus"); $$(".plan-bar, .ms", cal).forEach(x => x.classList.remove("pre", "post", "hot")); }, 900);
    };
    n.addEventListener("pointermove", mv); n.addEventListener("pointerup", up);
  }

  return {
    enter(sub) {
      mode = sub === "plan" ? "plan" : "week"; render();
      const id = app.focusCand; app.focusCand = null;
      const c = id ? $<HTMLElement>(`.cand[data-cand="${CSS.escape(id)}"]`, cal) : null;
      if (!c) return;
      life.frame(() => {
        c.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }); c.focus({ preventScroll: true });
        anim(c, [{ boxShadow: "0 0 0 0 var(--lime-line)" }, { boxShadow: "0 0 0 6px transparent" }], { dur: 720, delay: 200, fill: "none" });
      });
    },
    onChange(vm: ViewModel, c: Change) {
      if (app.quiet || app.view !== "calendar") return;
      if (c.scopes.length === 0 && mode === "plan") { placeBars(vm); return; }
      if (mode === "plan" && c.scopes.length === 1 && c.scopes[0] === "plan") { placeBars(vm); const fm = $("#planG .pg-foot .dim", cal); if (fm) fm.textContent = `막대를 끌어 보세요 · 마감 뒤로 밀리면 연결선이 끊겨요${vm.plan.agentCount ? ` · 에이전트 제안 ${vm.plan.agentCount}` : ""}`; return; }
      if (c.scopes.some(s => ["calendar", "plan", "run", "review", "materials", "todos"].includes(s))) render();
    },
  };
}
