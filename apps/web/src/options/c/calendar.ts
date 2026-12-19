// Option C 「크롬」 — 캘린더, ported from trial C js/calendar.js onto core: the planner week (lib .week/.col/.event
// restyled) where the 휴강 comes from the notice body and today's classes of unread courses show 확인 못 함; date
// candidates the student confirms by button or by dragging onto the day (only a matching day lights up); the
// student's own materials' dates with their 원문 line; and the plan Gantt on LCD (drag bars by day, dependency
// connectors, locked ◆ LMS deadlines, '마감 뒤로 밀림' never in the alert colour, agent bars accepted as a batch).
import { courseDateDays } from "../../live/course-dates.js";
import type { CandidateView, Change, MaterialView, PlanRowView, ViewModel, WeekEventView } from "../../core/types.js";
import type { AppC, ViewMod } from "./app.js";
import { afterOverlayPops, overlayClosed, overlayOpened } from "../../core/back.js";
import { $, $$, anim, closest, done, E, esc, exitAnim, h, I, keepFocus, must, quoteHTML, reduced, root, srcLine } from "./kit.js";
import { timeLanes, toMin } from "./shell.js";
import { addDays, calendarState, monthGrid, monthItems, nextTab, proposalWord, sideNotes, stepCell, weekEmptyWords, type CalState, type MonthItem } from "./calendar-month.js";

// The week's hours: 09–19, widened (U29.2) to fit a class whose published clock time falls outside them.
let H0 = 9, H1 = 19;
const PX = 56, CW = 64;
const WEEK0 = "2026-11-30";
type Mode = "day" | "week" | "month" | "plan";
const MODES: readonly (readonly [Mode, string])[] = [["day", "일"], ["week", "주"], ["month", "월"], ["plan", "플랜"]];
const MODE_KEY = "lms.c.calendar.mode";
const isMode = (x: unknown): x is Mode => MODES.some(([k]) => k === x);
/** The student's last calendar view this tab session (a blocked sessionStorage just forgets it). */
function savedMode(): Mode | null { try { const v = sessionStorage.getItem(MODE_KEY); return isMode(v) ? v : null; } catch { return null; } }
function saveMode(m: Mode) { try { sessionStorage.setItem(MODE_KEY, m); } catch { /* per-tab convenience only */ } }
const DOW = ["월", "화", "수", "목", "금", "토", "일"];
type MatDate = { m: MaterialView; d: MaterialView["analysis"]["dates"][number]; day: number | null };

export function initCalendar(app: AppC): ViewMod {
  const { ctx, life } = app;
  const m = () => app.m();
  let mode: Mode = savedMode() ?? "week", dirty = true, drag = false;
  let lastHTML = "";
  /** The day view's week day index (null = today) and the month's selected ISO date (null = today). */
  let dayPick: number | null = null, monthPick: string | null = null;
  const dayIdx = (vm: ViewModel) => Math.max(0, Math.min(6, dayPick ?? vm.clock.dayIndex));
  const todayIso = (vm: ViewModel) => vm.source === "live" ? vm.clock.iso.slice(0, 10) : addDays(WEEK0, vm.clock.dayIndex);
  const filters = new Set<string>();
  const Y = (x: number) => (x - H0) * PX;

  /** Monday of the shown week (YYYY-MM-DD, KST): the story's fixed week in the preview, the browser clock's in live. */
  function week0(vm: ViewModel): string {
    if (vm.source !== "live") return WEEK0;
    return new Date(Date.parse(vm.clock.iso) - vm.clock.dayIndex * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
  }
  /** The mini month: the story's December in the preview; live draws the clock's month around today. */
  function miniHTML(vm: ViewModel, today: number, dl: Set<number>): string {
    const head = ["월", "화", "수", "목", "금", "토", "일"].map(d => `<span class="dw">${d}</span>`).join("");
    if (vm.source !== "live") return `<div class="mini"><div class="mh"><span>2026년 12월</span><span class="t-mono muted">${esc(vm.clock.weekLabel.replace(/^.*\s/, ""))}</span></div><div class="mg">${head}${[30, ...Array.from({ length: 34 }, (_, i) => i + 1)].map((d, i) => { const out = i === 0 || d > 31, n = d > 31 ? d - 31 : d; return `<span class="${out ? "out" : ""} ${i < 7 ? "wk" : ""} ${n === today && !out ? "td" : ""} ${dl.has(n) && !out ? "dl" : ""}">${n}</span>`; }).join("")}</div></div>`;
    const y = Number(vm.clock.iso.slice(0, 4)), mo = Number(vm.clock.iso.slice(5, 7)), td = Number(vm.clock.iso.slice(8, 10));
    const lead = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, mo, 0)).getUTCDate(), prev = new Date(Date.UTC(y, mo - 1, 0)).getUTCDate();
    const dateDays = courseDateDays(vm.courseDates, vm.clock.iso);
    const row = Math.floor((lead + td - 1) / 7), cells = Math.ceil((lead + days) / 7) * 7;
    return `<div class="mini"><div class="mh"><span>${y}년 ${mo}월</span><span class="t-mono muted">${esc(vm.clock.weekLabel)}</span></div><div class="mg">${head}${Array.from({ length: cells }, (_, i) => {
      const n = i - lead + 1, out = n < 1 || n > days, label = n < 1 ? prev + n : n > days ? n - days : n;
      return `<span class="${out ? "out" : ""} ${Math.floor(i / 7) === row ? "wk" : ""} ${!out && n === td ? "td" : ""} ${!out && dateDays.has(n) ? "dl" : ""}">${label}</span>`;
    }).join("")}</div></div>`;
  }

  /** Material dates inside the visible week land on its days; the rest list in the side. */
  function matDates(vm: ViewModel): MatDate[] {
    const base = Date.parse(week0(vm) + "T00:00:00+09:00");
    return vm.materials.flatMap(x => x.analysis.dates.map(d => {
      const t = d.date ? Date.parse(d.date + "T00:00:00+09:00") : NaN;
      const day = Number.isFinite(t) ? Math.round((t - base) / 86400000) : NaN;
      return { m: x, d, day: day >= 0 && day < 7 ? day : null };
    }));
  }
  const fmtH = (x: number) => `${String(Math.floor(x)).padStart(2, "0")}:${String(Math.round((x % 1) * 60)).padStart(2, "0")}`;

  function render() {
    // the tablist is rebuilt with the page: a tab that had focus hands it to the selected tab of the new one
    // the tab that had focus keeps it (the tablist is rebuilt with the page)
    const tabFocus = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>("#c-cal-seg [role=tab]")?.dataset.mode;
    const vm = m(), mobile = innerWidth <= 760;
    if (!filters.size) vm.courses.forEach(c => filters.add(c.id));
    const d0 = Math.min(vm.clock.dayIndex, 5), days = mode === "day" ? [dayIdx(vm)] : mobile ? [d0, d0 + 1] : [0, 1, 2, 3, 4];
    const live = vm.source === "live", av = vm.availability, st = calendarState(vm);
    const open = vm.candidates.filter(c => !c.confirmed);
    const md = matDates(vm), farMats = md.filter(x => x.day === null);
    const dl = new Set(vm.week.allDay.filter(a => a.kind === "milestone" || a.kind === "deadline").map(a => vm.week.days[a.day]?.date ?? -1));
    for (const d of vm.deadlines) { const n = /\/(\d+)/.exec(d.when)?.[1]; if (n) dl.add(Number(n)); }
    const today = vm.week.days[vm.clock.dayIndex]?.date ?? 3;
    // loading, empty and unavailable replace the grid: an empty week would read as a week without classes
    const blocked = live && mode !== "plan" && (st.kind === "loading" || st.kind === "empty" || st.kind === "unavailable");
    const body = mode === "plan" ? planHTML(vm) : blocked ? stateHTML(st) : mode === "month" ? monthHTML(vm) : weekHTML(vm, days, md);
    const side = sideNotes(vm, st, mode === "plan");
    const sel = MODES.find(([k]) => k === mode)!;
    const html = `<div class="cal">
      <aside class="cal-side" aria-label="캘린더 도구 · 미니 달력, 과목 필터, 날짜 후보">
        ${miniHTML(vm, today, dl)}
        <div class="fl"><h4>과목</h4><div class="chips" role="group" aria-label="과목 필터">${vm.courses.map(c => `<button class="chip c-${c.swatch}" type="button" title="${esc(c.name)}" aria-pressed="${filters.has(c.id)}" data-f="${esc(c.id)}"><span class="sw"></span><span class="chip-t">${esc(c.name)}</span></button>`).join("")}</div>${side.courses ? `<p class="t-cap muted cand-none">${esc(side.courses)}</p>` : ""}</div>
        <div><h4>날짜 후보 <span class="t-mono">${live ? "" : open.length}</span></h4><div class="cands">${live && open.length && !blocked ? open.map(c => candHTML(c, vm)).join("") + `<lms-course-dates calendar></lms-course-dates>` : open.length ? open.map(c => candHTML(c, vm)).join("") : live ? (blocked ? `<p class="t-cap muted cand-none">${esc(side.candidates)}</p>` : `<lms-course-dates calendar></lms-course-dates>`) : '<p class="t-cap muted cand-none">고를 후보가 없어요.</p>'}
          ${vm.candidates.filter(c => c.confirmed).map(c => `<div class="cand-done"><span class="tag ink">${I.ok}확정 · 내가</span><span>${esc(c.title)} · ${esc(c.confirmed?.label ?? "")}</span><button class="btn-link" type="button" data-unconfirm="${esc(c.id)}">되돌리기</button></div>`).join("")}</div></div>
        ${vm.materials.length ? `<div><h4>내 자료 일정 <span class="t-mono">${md.length}</span></h4><div class="mat-list">${farMats.length ? farMats.slice(0, 6).map(x => `<button type="button" class="mat-row" data-mat-src="${esc(x.m.id)}" data-s="${x.d.start}" data-e="${x.d.end}"><span class="t-mono">${esc(x.d.date ?? "날짜 미정")}</span><span class="grow-1">${esc(x.m.material.title)}</span>${x.d.needsReview ? '<span class="tag need-line">확인 필요</span>' : ""}</button>`).join("") : '<p class="t-cap muted">이번 주에 모두 올렸어요.</p>'}</div></div>` : ""}
        ${live ? '<div class="t-cap muted side-note" data-confirm-note>‘자동 확정’은 공지 원문의 날짜가 하나로 정해져 자동으로 반영된 일정이에요. ‘제안’ 일정은 목록에서 내가 확정하거나 뺄 수 있고, 저장돼서 다른 기기에서도 그대로 보여요.</div>'
          : '<div class="t-cap muted side-note">학교 시간표 수업은 옮길 수 없어요. 후보와 내 블록만 움직여요.</div>'}
      </aside>
      <section class="cal-main">
        <div class="cal-h"><h2 id="c-cal-title">${esc(titleOf(vm))}</h2><span class="t-mono ks">${esc([vm.term?.label, vm.clock.weekLabel].filter(Boolean).join(" · "))}</span>
          <div class="r">${mode === "day" ? `<button class="btn btn-ghost btn-sm" type="button" data-day-step="-1" aria-label="이전 날" ${dayIdx(vm) === 0 ? "disabled" : ""}>‹</button><button class="btn btn-ghost btn-sm" type="button" data-day-step="1" aria-label="다음 날" ${dayIdx(vm) === 6 ? "disabled" : ""}>›</button>` : ""}<button class="btn btn-ghost btn-sm" type="button" data-wk>오늘</button><div class="segm" role="tablist" aria-label="캘린더 보기" id="c-cal-seg"><span class="ind"></span>${MODES.map(([k, l]) => `<button role="tab" type="button" id="c-cal-tab-${k}" aria-controls="c-cal-body" aria-selected="${mode === k}" tabindex="${mode === k ? 0 : -1}" data-mode="${k}">${l}</button>`).join("")}</div></div></div>
        ${live && !blocked && mode !== "plan" ? (st.kind === "partial" ? stateHTML(st) : `<div class="cal-why"><p class="t-cap">${esc(av.calendar.reason)}</p></div>`) : ""}
        ${live && !blocked && mode !== "plan" ? '<div class="cal-applied" role="region" aria-label="학교 일정 · 영상 날짜 후보"><lms-applied-calendar></lms-applied-calendar></div>' : ""}<div id="c-cal-body" role="tabpanel" aria-labelledby="c-cal-tab-${sel[0]}" data-mode="${mode}">${body}</div>
      </section></div>`;
    // an unchanged page is left alone: rebuilding it would re-create the live elements' status lines, and a screen
    // reader would announce the same words again on every live refresh
    const host = must("#v-calendar");
    if (html === lastHTML && host.querySelector(".cal")) { dirty = false; return; }
    host.innerHTML = html; lastHTML = html;
    bindBody();
    if (tabFocus) $<HTMLElement>(`#c-cal-tab-${tabFocus}`)?.focus();
    requestAnimationFrame(() => moveSeg(true));
    dirty = false;
  }
  function titleOf(vm: ViewModel): string {
    if (mode === "plan") return vm.plan.range;
    if (mode === "month") return monthGrid(todayIso(vm)).title;
    if (mode === "day") { const i = dayIdx(vm), iso = addDays(live() ? week0(vm) : WEEK0, i); return `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일 (${DOW[i]})`; }
    return vm.week.label;
  }
  const live = () => m().source === "live";
  /** loading · empty · unavailable · partial, each with its own tag, words and next step (calendar-month.ts calendarState). */
  function stateHTML(st: CalState): string {
    return `<div class="cal-state" data-state="${st.kind}" role="status"><span class="tag cs-tag">${st.kind === "loading" ? '<span class="cs-dots" aria-hidden="true"></span>' : st.kind === "partial" ? I.lock : st.kind === "unavailable" ? I.x : I.wait}${esc(st.tag)}</span>
      <div class="cs-text"><b>${esc(st.title)}</b>${st.body ? `<p>${esc(st.body)}</p>` : ""}</div>${st.action ? `<a class="btn btn-sm ${st.kind === "partial" ? "btn-ghost" : ""}" href="${esc(st.action.href)}">${esc(st.action.label)}</a>` : ""}</div>`;
  }

  // ---------- month ----------
  const KIND_CLS: Record<MonthItem["kind"], string> = { deadline: "k-dl", changed: "k-chg", video: "k-vid", candidate: "k-cand", confirmed: "k-mine", note: "k-note", material: "k-mat" };
  function monthHTML(vm: ViewModel): string {
    const lv = vm.source === "live", g = monthGrid(todayIso(vm)), sel = monthPick && g.cells.some(c => c.iso === monthPick) ? monthPick : todayIso(vm);
    const items = lv ? [] : monthItems(vm, WEEK0).filter(i => !i.courseId || filters.has(i.courseId));
    const on = (iso: string) => items.filter(i => i.iso === iso);
    const rows = Array.from({ length: g.cells.length / 7 }, (_, r) => g.cells.slice(r * 7, r * 7 + 7));
    const cell = (c: (typeof g.cells)[number]) => {
      const its = on(c.iso), label = `${Number(c.iso.slice(5, 7))}월 ${c.n}일 ${DOW[(g.cells.indexOf(c)) % 7]}요일${c.today ? " · 오늘" : ""}${lv ? "" : its.length ? " · " + countWords(its) : " · 일정 없음"}`;
      const inner = lv ? (c.out ? "" : `<div class="mo-items" inert><lms-applied-calendar month-day="${c.n}"></lms-applied-calendar><lms-course-dates month-day="${c.n}"></lms-course-dates></div>`)
        : `<div class="mo-items">${its.slice(0, 3).map(i => `<span class="mo-i ${KIND_CLS[i.kind]}">${i.kind === "deadline" ? "◆ " : i.kind === "candidate" ? "◇ " : i.kind === "video" ? "▶ " : i.kind === "confirmed" ? "✓ " : ""}${esc(i.text)}</span>`).join("")}${its.length > 3 ? `<span class="mo-more">+${its.length - 3}</span>` : ""}</div>`;
      return `<div class="mo-c ${c.out ? "out" : ""} ${c.today ? "td" : ""} ${c.week ? "cw" : ""} ${c.weekend ? "we" : ""}" role="gridcell" tabindex="${c.iso === sel ? 0 : -1}" aria-selected="${c.iso === sel}" data-iso="${c.iso}" aria-label="${esc(label)}"><span class="mo-n">${c.n}</span>${inner}</div>`;
    };
    const legend = lv ? '<div class="legend mo-legend"><span><i class="lg-applied"></i>자동 확정 · 원문 날짜 그대로</span><span><i class="lg-mine"></i>내가 확정 · 내가 고른 날짜</span><span><i class="lg-cand"></i>제안 · ◇ 후보 · 확인 전</span><span class="lg-x">취소</span><span><span class="vid t-mono">▶</span>영상에서만 · 확인 전</span><span class="muted">이번 달만 읽어요</span></div>'
      : '<div class="legend mo-legend"><span><i class="lg-dl"></i>◆ 마감 (LMS)</span><span><i class="lg-cand"></i>◇ 후보 · 확인 전</span><span><span class="vid t-mono">▶</span>영상에서만</span><span><i class="lg-mine"></i>✓ 내가 확정</span></div>';
    return `${legend}<div class="mo" role="grid" aria-labelledby="c-cal-title" id="c-mo"><div class="mo-hr" role="row">${DOW.map((d, i) => `<span role="columnheader" class="${i >= 5 ? "we" : ""}">${d}</span>`).join("")}</div>
      ${rows.map(r => `<div class="mo-r" role="row">${r.map(cell).join("")}</div>`).join("")}</div>
      <section class="mo-agenda" id="c-mo-agenda" aria-live="polite">${agendaHTML(vm, sel, items)}</section>`;
  }
  function countWords(its: MonthItem[]): string {
    const n = (k: MonthItem["kind"]) => its.filter(i => i.kind === k).length;
    return ([["deadline", "마감"], ["candidate", "후보"], ["video", "영상에서만"], ["confirmed", "내가 확정"], ["changed", "변경"], ["note", "공지"], ["material", "내 자료"]] as const)
      .filter(([k]) => n(k)).map(([k, w]) => `${w} ${n(k)}`).join(", ");
  }
  function agendaHTML(vm: ViewModel, iso: string, items: MonthItem[]): string {
    const lv = vm.source === "live", g = monthGrid(todayIso(vm)), c = g.cells.find(x => x.iso === iso);
    const i = g.cells.findIndex(x => x.iso === iso), w0 = lv ? week0(vm) : WEEK0, inWeek = Math.round((Date.parse(iso) - Date.parse(w0)) / 86400000);
    const head = `<div class="ag-h"><h3>${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일 (${DOW[i % 7]})</h3>${inWeek >= 0 && inWeek < 7 ? `<button class="btn btn-ghost btn-xs" type="button" data-day-open="${inWeek}">하루 보기</button>` : ""}</div>`;
    if (lv) {
      if (!c || c.out) return head + '<p class="t-cap muted">이 달 밖의 날짜는 이번 달 보기에서 읽지 않아요.</p>';
      const known = vm.appliedCalendar?.state === "ready" && vm.courseDates?.state === "ready";
      return head + `<div class="ag-live"><lms-applied-calendar month-day="${c.n}"></lms-applied-calendar><lms-course-dates month-day="${c.n}"></lms-course-dates></div>
        <p class="t-cap muted ag-none" data-ag-none>${known ? "이 날 원문에 적힌 일정이 없어요." : `이 날 일정은 아직 다 읽지 못했어요 · ${esc(vm.availability.deadlines.reason)}`}</p>`;
    }
    const its = items.filter(x => x.iso === iso);
    if (!its.length) return head + '<p class="t-cap muted">이 날 적힌 일정이 없어요.</p>';
    return head + `<ul class="ag-list">${its.map(x => `<li class="ag-i ${KIND_CLS[x.kind]}"><span class="tag ${x.kind === "deadline" ? "ink" : x.kind === "confirmed" ? "line" : "dashed"}">${esc(x.word)}</span><span class="ag-t">${esc(x.text)}</span>${x.sourceId ? `<button class="btn-link" type="button" data-src="${esc(x.sourceId)}">원문</button>` : x.mat ? `<button class="btn-link" type="button" data-mat-src="${esc(x.mat.id)}" data-s="${x.mat.start}" data-e="${x.mat.end}">날짜 근거</button>` : ""}</li>`).join("")}</ul>`;
  }
  /** Live agenda: '없어요' only when both elements rendered nothing (they decide what belongs to the day). */
  function syncAgenda() {
    const ag = $("#c-mo-agenda .ag-live"), none = $("[data-ag-none]");
    if (ag && none) none.hidden = !!ag.querySelector(".lms-ac-event, .lms-cd-item, .lms-lecture-candidate");
    $$("#c-mo .mo-c").forEach(cell => {
      const n = cell.querySelectorAll(".mo-items .lms-ac-event, .mo-items .lms-cd-item, .mo-items .lms-lecture-candidate").length;
      if (!cell.querySelector(".mo-items[inert]")) return;
      cell.querySelector(".mo-cnt")?.remove();
      if (n) cell.querySelector(".mo-n")?.insertAdjacentHTML("afterend", `<span class="mo-cnt" aria-hidden="true">${n}</span>`);
      cell.setAttribute("aria-label", (cell.getAttribute("aria-label") ?? "").replace(/ · 원문 일정 \d+$/, "") + (n ? ` · 원문 일정 ${n}` : ""));
    });
  }
  function pickMonth(iso: string, focus: boolean) {
    monthPick = iso;
    $$("#c-mo .mo-c").forEach(c => { const on = c.dataset.iso === iso; c.setAttribute("aria-selected", String(on)); c.tabIndex = on ? 0 : -1; });
    const vm = m(), ag = $("#c-mo-agenda");
    if (ag) ag.innerHTML = agendaHTML(vm, iso, vm.source === "live" ? [] : monthItems(vm, WEEK0).filter(i => !i.courseId || filters.has(i.courseId)));
    syncAgenda();
    if (focus) $<HTMLElement>(`#c-mo .mo-c[data-iso="${iso}"]`)?.focus();
  }
  function candHTML(c: CandidateView, vm: ViewModel): string {
    const s = vm.sources[c.sourceId], course = vm.courses.find(x => x.id === c.courseId);
    const drag = c.options.some(o => o.day !== null);
    return `<div class="cand c-${course?.swatch ?? "lemon"}" data-cand="${esc(c.id)}" tabindex="0" aria-label="${esc(c.title)} — ${drag ? "날짜 칸으로 끌어서 확정" : "날짜 없음"}">
      <span class="tag dashed">${c.kind === "영상에서만" ? I.play : ""}${esc(c.kind)}</span> <span class="t-cap muted">${esc(course?.name ?? "")}</span><b>${esc(c.title.split(" · ")[1] ?? c.title)}</b>
      <div class="why">${esc(c.why)}</div>${s ? srcLine(s) : ""}
      <div class="opts">${c.nodate ? '<span class="t-cap muted">확정 공지가 오면 자동으로 바뀌어요</span>' : c.options.map(o => `<button class="btn btn-ghost btn-xs" type="button" data-pick="${esc(c.id)}" data-day="${o.day ?? ""}" data-label="${esc(o.label)}">${esc(o.label)}로 확정</button>`).join("")}</div></div>`;
  }
  function evHTML(e: WeekEventView, vm: ViewModel, lane = { lane: 0, of: 1 }): string {
    const c = vm.courses.find(x => x.id === e.courseId);
    const tall = e.end - e.start > 1.1;
    const st = e.state === "cancelled" ? `<span class="st"><span class="tag ink">${I.hatch}휴강</span></span>` : e.state === "unknown" ? `<span class="st"><span class="tag line">${I.lock}확인 못 함</span></span>` : e.state === "study" && tall ? '<span class="st"><span class="tag line">내 블록</span></span>' : "";
    const cls = e.state === "cancelled" ? "cancel" : e.state === "unknown" ? "need" : e.state === "study" ? "mine" : "";
    const room = e.day === vm.clock.dayIndex ? vm.classes.find(x => x.courseId === e.courseId)?.note.split(" · ")[1] : null;
    const across = lane.of > 1 ? `left:calc(5px + (100% - 10px) * ${lane.lane / lane.of});right:auto;width:calc((100% - 10px) / ${lane.of} - 2px);` : "";
    return `<div class="event c-${c?.swatch ?? "mint"} ${cls}" style="${across}top:${Y(e.start)}px;height:${Math.max(Y(e.end) - Y(e.start), 30)}px" data-ev="${esc(e.id)}" tabindex="0" role="button" aria-label="${esc(e.title)} ${fmtH(e.start)}–${fmtH(e.end)}">
      <b>${esc(e.title)}</b><br><small>${fmtH(e.start)}–${fmtH(e.end)}</small>${room && e.state === "class" ? `<br><small class="ev-note">${esc(room)}</small>` : ""}${st}</div>`;
  }
  function weekHTML(vm: ViewModel, days: number[], md: MatDate[]): string {
    H0 = Math.min(9, ...vm.week.events.map(e => Math.floor(e.start))); H1 = Math.max(19, ...vm.week.events.map(e => Math.ceil(e.end)));
    const hours = Array.from({ length: H1 - H0 }, (_, i) => H0 + i), now = toMin(vm.clock.time) / 60;
    const agentRows = vm.plan.rows.filter((r): r is Extract<PlanRowView, { kind: "task" }> => r.kind === "task" && r.who === "agent");
    const pins = (d: number) => {
      const out: string[] = live ? [`<lms-applied-calendar day="${d}"></lms-applied-calendar><lms-course-dates day="${d}"></lms-course-dates>`] : [];
      for (const a of vm.week.allDay.filter(x => x.day === d)) {
        const hot = a.kind === "milestone" || a.kind === "deadline";
        const dd = hot ? vm.deadlines.find(x => x.courseId === a.courseId && a.text.includes(x.title))?.dday : null;
        out.push(`<button type="button" class="pin ${hot ? "" : "soft"} ${a.kind}" ${a.sourceId ? `data-src="${esc(a.sourceId)}"` : ""} title="${esc(a.note ? `${a.text} · ${a.note}` : a.text)}">${hot ? `<span class="num">${esc(dd ?? "◆")}</span>◆ ` : a.kind === "video" ? '<span class="num">▶</span>' : a.kind === "superseded" ? '<span class="num">변경</span>' : ""}<span class="pin-t">${esc(a.text)}</span></button>`);
      }
      for (const c of vm.candidates.filter(x => x.confirmed?.day === d)) { const t = `${c.title.split(" · ")[1] ?? c.title} · 확정`; out.push(`<button type="button" class="pin soft conf" data-unconfirm="${esc(c.id)}" title="${esc(t)} · 되돌리기"><span class="num">${I.ok}</span><span class="pin-t">${esc(t)}</span></button>`); }
      for (const x of md.filter(y => y.day === d)) out.push(`<button type="button" class="pin soft mat ${x.d.needsReview ? "review" : ""}" data-mat-src="${esc(x.m.id)}" data-s="${x.d.start}" data-e="${x.d.end}" title="${esc(x.m.material.title)}"><span class="num">자료</span><span class="pin-t">${esc(x.m.material.title)}${x.d.needsReview ? " · 확인 필요" : ""}</span></button>`);
      if (d === vm.clock.dayIndex) for (const r of agentRows) out.push(`<span class="pin ghost-pin"><span class="agent-chip"><span class="orb"></span>제안</span><span class="pin-t">${esc(r.name)}</span><button class="btn btn-acc btn-xs" type="button" data-plan-accept>수락</button></span>`);
      return out.join("");
    };
    const lines = (d: number) => vm.week.allDay.filter(a => a.day === d && a.kind === "milestone").map(a => { const t = /(\d{2}):(\d{2})/.exec(a.text); return t ? `<div class="dlmark" style="top:${Y(Number(t[1]) + Number(t[2]) / 60)}px"><b>◆ ${esc(a.text.replace(/^\d{2}:\d{2}\s*/, ""))} 마감 ${t[1]}:${t[2]}</b></div>` : ""; }).join("");
    const weTotal = vm.week.allDay.filter(a => a.day >= 5).length + md.filter(x => (x.day ?? 0) >= 5).length;
    const live = vm.source === "live", one = days.length === 1 && mode === "day";
    // live: classes at their period-table times (U29.2), else weekday chips; 휴강 only from a notice body (U52)
    const weWord = !live ? (weTotal ? `일정 ${weTotal}` : "일정 없음") : vm.availability.courses.state !== "ok" ? "모름" : weTotal ? `수업 ${weTotal}` : "수업 없음";
    const timed = live && vm.week.events.some(e => e.kind === "class"), untimed = vm.week.allDay.some(a => a.kind === "class");
    const classLegend = !timed ? '<span><i class="lg-class"></i>수업 · 요일과 교시만 (종일 줄)</span>'
      : `<span><i class="lg-class"></i>수업 · ${esc(vm.periodCitation ?? "시간표 시각")}</span>${untimed ? '<span>시각 모르는 수업 · 요일과 교시만 (종일 줄)</span>' : ""}`;
    const cancelLegend = live && (vm.week.events.some(e => e.state === "cancelled") || vm.week.allDay.some(a => a.text.startsWith("휴강 · ")))
      ? '<span><i class="lg-cancel"></i>휴강 · 공지 본문 기준</span>' : "";
    return `<div class="legend">${live ? classLegend + cancelLegend + '<span><i class="lg-applied"></i>자동 확정 · 원문 날짜 그대로</span><span><i class="lg-mine"></i>내가 확정 · 내가 고른 날짜</span><span><i class="lg-cand"></i>제안 · ◇ 후보 · 확인 전</span><span class="lg-x">취소</span><span><span class="vid t-mono">▶</span>영상에서만 · 확인 전</span>' : '<span><i class="lg-class"></i>수업 (과목 색)</span><span><i class="lg-cancel"></i>휴강 · 공지 본문 판정</span><span><i class="lg-cand"></i>확정 전 (후보·제안)</span><span><i class="lg-mine"></i>내 블록</span><span><span class="vid t-mono">▶</span>영상에서만</span>'}</div>
      <div class="wk ${one ? "one" : ""}" style="--days:${days.length}">
        <div class="wk-h"><div></div>${days.map(i => { const d = vm.week.days[i]; const inner = `${esc(d?.dow ?? "")} <span class="dn">${d?.date ?? ""}</span>${d?.today ? '<span class="tag acc today-tag">오늘</span>' : ""}`; return `<div class="${d?.today ? "today-h" : ""}">${one ? inner : `<button type="button" class="wk-day" data-day-open="${i}" aria-label="${esc(d?.dow ?? "")}요일 ${d?.date ?? ""}일 하루 보기">${inner}</button>`}</div>`; }).join("")}${one ? "" : '<div class="we we-h">토·일</div>'}</div>
        <div class="wk-ad"><div>종일</div>${days.map(i => `<div data-ad="${i}">${pins(i)}</div>`).join("")}${one ? "" : '<div class="we-a"></div>'}</div>
        <div class="week" style="height:${(H1 - H0) * PX}px">
          <div class="time">${hours.map(hh => `<span style="top:${(hh - H0) * PX}px">${String(hh).padStart(2, "0")}</span>`).join("")}</div>
          ${days.map(i => `<div class="col ${vm.week.days[i]?.today ? "td" : ""}" data-day="${i}">${((evs: WeekEventView[]) => { const ln = timeLanes(evs); return evs.map((e, k) => evHTML(e, vm, ln[k])).join(""); })(vm.week.events.filter(e => e.day === i && filters.has(e.courseId)))}${lines(i)}
            ${vm.week.days[i]?.today ? `<div class="now-line" style="top:${Y(now)}px"><span></span><b>${esc(vm.clock.time)}</b></div>` : ""}</div>`).join("")}
          ${one ? "" : `<div class="col we"><span>${esc(weWord)}</span></div>`}${((w: string | null) => w ? `<p class="wk-empty t-cap">${esc(w)}</p>` : "")(weekEmptyWords(vm, days, id => filters.has(id)))}
        </div></div>`;
  }

  // ---------- plan gantt ----------
  function planHTML(vm: ViewModel): string {
    const rows = vm.plan.rows;
    if (vm.source === "live" && !rows.length) {
      return `<div class="gantt" id="c-gantt"><div class="gantt-head"><b>플랜</b> <span class="t-mono g-sub">${esc(vm.plan.range)}</span></div>
        ${vm.plan.agentCount > 0 ? `<p data-proposal-task-count>${esc(proposalWord(vm.plan.agentCount, true))}</p>` : `<p class="t-cap muted" data-proposal-none>${esc(proposalWord(0, vm.availability.agent.state === "ok"))}</p>`}<div class="row unknown live-gap"><div><div class="row-meta"><span class="t-label">플랜</span><span class="tag line">연결 전</span></div><h3>${esc(vm.availability.deadlines.reason)}</h3><p class="t-cap muted">플랜은 LMS 마감과 내가 넣은 공부 블록으로 채워져요.</p></div></div></div>`;
    }
    let yy = 0;
    const ys = rows.map(r => { const y = yy; yy += r.kind === "group" ? 32 : 40; return y; });
    const ghost = vm.plan.agentCount > 0;
    const bars = rows.map((r, i) => {
      if (r.kind !== "task") return "";
      return `<div class="bar ${r.who === "agent" ? "ghost" : ""}" data-bar="${esc(r.id)}" style="left:${r.start * CW + 3}px;width:${r.span * CW - 6}px;top:${(ys[i] ?? 0) + 7}px" tabindex="0" role="slider" aria-label="${esc(r.name)}" aria-valuetext="${esc(vm.plan.days[r.start] ?? "")}일 시작"><span class="pg" style="width:${r.progress * 100}%"></span>${esc(r.name)}<span class="pct">${Math.round(r.progress * 100)}%</span></div>`;
    }).join("");
    const ms = rows.map((r, i) => r.kind === "milestone" ? `<span class="ms" style="left:${r.at * CW}px;top:${(ys[i] ?? 0) + 12}px" title="${esc(r.name)} — 잠김"></span><span class="msl" style="left:${r.at * CW}px;top:${(ys[i] ?? 0) + 11}px">◆ ${esc(r.name)} <span class="num">${esc(r.lock)}</span></span>` : "").join("");
    return `<div class="gantt" id="c-gantt">
      <div class="gantt-head"><b>플랜</b> <span class="t-mono g-sub">LMS 마감 ◆은 잠김 · 막대는 끌어서 옮기기 · 올리면 앞뒤 단계가 켜져요</span></div>
      <div class="gantt-grid">
        <div class="gantt-lanes"><div class="group g-pad"></div>${rows.map(r => r.kind === "group" ? `<div class="group">${esc(r.label)}</div>` : `<div class="lane">${r.kind === "milestone" ? "◆ " : ""}${esc(r.name)}</div>`).join("")}</div>
        <div class="gantt-chart" id="c-g-chart">
          <div class="gantt-days">${vm.plan.days.map((d, i) => `<span class="${vm.plan.dows[i] === "토" || vm.plan.dows[i] === "일" ? "we" : ""}">${i === vm.plan.todayIndex ? `<b class="g-today">${esc(d)}</b>` : esc(d)} ${esc(vm.plan.dows[i] ?? "")}</span>`).join("")}</div>
          <div class="g-rows" style="height:${yy}px" id="c-g-rows"><svg class="deps" id="c-g-deps"></svg>${bars}${ms}</div>
          <div class="today" style="left:${vm.plan.todayIndex * CW + CW * (toMin(vm.clock.time) / 1440)}px"><b>${esc(vm.plan.days[vm.plan.todayIndex] ?? "")}일 ${esc(vm.clock.time)}</b></div>
        </div></div>
      <div class="gantt-foot">${ghost ? `<span class="agent-chip"><span class="orb"></span>에이전트 제안 ${vm.plan.agentCount}</span><span>점선 막대 · LMS 마감 기준으로 넣었어요</span><button class="btn btn-acc btn-xs" type="button" data-plan-accept>수락</button>` : `<span class="agent-chip ok">${I.ok}모두 내 블록</span>`}<button class="btn btn-ghost btn-xs" type="button" data-plan-reset>처음대로</button><span class="g-hint">끌어서 옮기기 · ←→ 키로 하루씩</span></div></div>`;
  }
  function drawDeps(active: string | null = null) {
    const svg = $("#c-g-deps"), rowsEl = $("#c-g-rows"); if (!svg || !rowsEl) return;
    const r0 = rowsEl.getBoundingClientRect();
    const box = (id: string) => { const e = $(`[data-bar="${CSS.escape(id)}"]`, rowsEl); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left - r0.left, r: r.right - r0.left, y: r.top - r0.top + r.height / 2 }; };
    $$(".late", rowsEl).forEach(x => x.remove());
    let d = "";
    const rows = m().plan.rows;
    for (const r of rows) {
      if (r.kind === "task") for (const dep of r.deps) {
        const a = box(dep), z = box(r.id); if (!a || !z) continue;
        d += `<path class="${active && (active === r.id || active === dep) ? "hlx" : ""}" d="M${a.r} ${a.y} H ${a.r + 10} V ${z.y} H ${z.l}"/>`;
      }
      if (r.kind === "milestone") for (const dep of r.deps) {
        const last = box(dep); if (!last) continue;
        const ms = $(`.ms[title^="${CSS.escape(r.name)}"]`, rowsEl), mr = ms?.getBoundingClientRect();
        const mx = r.at * CW, my = mr ? mr.top - r0.top + mr.height / 2 : last.y;
        const late = last.r > mx + 2;
        d += `<path class="${late ? "broken" : ""} ${active === dep ? "hlx" : ""}" d="M${last.r} ${last.y} C ${last.r + 16} ${last.y}, ${mx - 16} ${my}, ${mx - 8} ${my}"/>`;
        if (late) rowsEl.append(h("span", { class: "late", style: `left:${last.r}px;top:${last.y}px` }, "마감 뒤로 밀림"));
      }
    }
    svg.innerHTML = d;
  }
  function bindPlan() {
    drawDeps();
    $$("#c-g-rows .bar").forEach(bar => {
      const id = bar.dataset.bar ?? "";
      const rel = () => { const rows = m().plan.rows, me = rows.find(r => r.kind === "task" && r.id === id); const pre = me?.kind === "task" ? me.deps : []; const post = rows.filter(r => r.kind === "task" && r.deps.includes(id)).map(r => (r as { id: string }).id); return { pre, post }; };
      const hl = (on: boolean) => {
        $("#c-gantt")?.classList.toggle("hl", on);
        $$("#c-g-rows .bar").forEach(x => x.classList.remove("hlx", "pre", "post"));
        if (on) { bar.classList.add("hlx"); const r = rel(); r.pre.forEach(p => $(`[data-bar="${CSS.escape(p)}"]`)?.classList.add("hlx", "pre")); r.post.forEach(p => $(`[data-bar="${CSS.escape(p)}"]`)?.classList.add("hlx", "post")); }
        drawDeps(on ? id : null);
      };
      bar.addEventListener("pointerenter", () => { if (!drag) hl(true); });
      bar.addEventListener("pointerleave", () => { if (!drag) hl(false); });
      bar.addEventListener("focus", () => hl(true)); bar.addEventListener("blur", () => hl(false));
      if (bar.classList.contains("ghost")) return;
      bar.addEventListener("pointerdown", e => {
        e.preventDefault(); bar.setPointerCapture(e.pointerId); drag = true; hl(true); bar.classList.add("dragging");
        const sx = e.clientX, sl = parseFloat(bar.style.left);
        const mv = (ev: PointerEvent) => { const left = Math.max(3, Math.round((sl + ev.clientX - sx - 3) / CW) * CW + 3); if (left !== parseFloat(bar.style.left)) { bar.style.left = left + "px"; drawDeps(id); } };
        const up = () => {
          bar.removeEventListener("pointermove", mv); bar.removeEventListener("pointerup", up);
          drag = false; bar.classList.remove("dragging");
          const start = Math.round((parseFloat(bar.style.left) - 3) / CW);
          ctx.actions.plan.move(id, start);
          life.timeout(() => { if ($("#c-g-rows .late")) app.toast("마감 뒤로 밀렸어요 · LMS 마감은 그대로예요", { mono: "◆ 잠김" }); }, 30);
        };
        bar.addEventListener("pointermove", mv); bar.addEventListener("pointerup", up);
      });
      bar.addEventListener("keydown", e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const row = m().plan.rows.find(r => r.kind === "task" && r.id === id); if (row?.kind !== "task") return;
        ctx.actions.plan.move(id, row.start + (e.key === "ArrowLeft" ? -1 : 1));
        life.timeout(() => $<HTMLElement>(`[data-bar="${CSS.escape(id)}"]`)?.focus(), 0);
      });
    });
  }

  // ---------- interactions ----------
  function moveSeg(instant = false) {
    const seg = $("#c-cal-seg"); if (!seg) return;
    const on = $<HTMLElement>('[aria-selected="true"]', seg), ind = $(".ind", seg); if (!on || !ind) return;
    if (instant) ind.style.transition = "none";
    ind.style.width = on.offsetWidth + "px"; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`;
    if (instant) { void ind.offsetWidth; ind.style.transition = ""; }
  }
  /** After a re-render the tab that had focus gets it back (the tablist is rebuilt with the page). */
  function focusTab() { $<HTMLElement>(`#c-cal-tab-${mode}`)?.focus(); }
  function setMode(next: Mode, viaRoute = false) {
    if (next === mode && !viaRoute) return;
    const had = !!document.activeElement?.closest?.("#c-cal-seg");
    mode = next; saveMode(mode);
    const body = $("#c-cal-body");
    if (!body || reduced()) { render(); if (had) focusTab(); return; }
    $$("[data-mode]").forEach(x => { const on = x.dataset.mode === mode; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; }); moveSeg();
    void done(exitAnim(body, [{ opacity: 1 }, { opacity: 0, transform: "translateY(-4px)" }], 160)).then(() => {
      const still = had || !!document.activeElement?.closest?.("#c-cal-seg");
      render();
      if (still) focusTab();
      anim($("#c-cal-body"), [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 280 });
    });
  }
  function goMode(k: Mode) { saveMode(k); closePop(false); afterOverlayPops(() => ctx.go("calendar", k)); }
  function bindBody() { if (mode === "plan") bindPlan(); if (mode === "month") syncAgenda(); }
  let popFrom: HTMLElement | null = null, popEntry = 0; // the popover's history entry (back.ts): Back closes it
  function closePop(refocus: boolean, fromHistory = false) {
    const entry = popEntry; popEntry = 0; if (entry && !fromHistory) overlayClosed(entry);
    const had = $$(".ev-pop").length > 0, from = popFrom; popFrom = null;
    $$(".ev-pop").forEach(p => p.remove());
    if (!had || !refocus || !from) return;
    (from.isConnected ? from : $<HTMLElement>(`.event[data-ev="${CSS.escape(from.dataset.ev ?? "")}"]`))?.focus();
  }
  function pop(ev: HTMLElement) {
    $$(".ev-pop").forEach(p => p.remove());
    const vm = m(), e = vm.week.events.find(x => x.id === ev.dataset.ev); if (!e) return;
    const host = $(".cal-main"); if (!host) return;
    const hr = host.getBoundingClientRect(), r = ev.getBoundingClientRect(), s = e.sourceId ? vm.sources[e.sourceId] : undefined;
    const item = s ? vm.board.tray.find(t => t.item.sourceId === s.id) : undefined;
    const p = h("div", { class: "ev-pop pane", role: "dialog", "aria-label": e.title });
    const body = e.state === "cancelled" && s ? `<p>${quoteHTML(s)}</p>${srcLine(s)}${s.note ? `<p class="t-cap muted">${esc(s.note)}</p>` : ""}`
      : e.state === "unknown" ? "<p>로그인 전이라 오늘 공지를 확인하지 못했어요. 수업은 시간표대로 표시해요.</p>"
      : e.state === "study" ? "<p>내가 넣은 공부 블록이에요. 플랜에서 옮길 수 있어요.</p>"
      : `<p>학교 시간표에서 가져온 수업이에요. 옮길 수 없어요.</p>${s ? srcLine(s) : ""}`;
    p.innerHTML = `<h5>${esc(e.title)}</h5><span class="t-mono ks muted">${fmtH(e.start)}–${fmtH(e.end)} · ${esc(vm.week.days[e.day]?.dow ?? "")} ${vm.week.days[e.day]?.date ?? ""}</span>${body}
      <div class="acts">${e.state === "unknown" ? '<button class="btn btn-sm" type="button" data-tk>로그인 이어받기</button>' : ""}${item && !item.placed ? `<button class="btn btn-ghost btn-sm" type="button" data-toboard="${esc(item.item.id)}">보드에 올리기</button>` : ""}${e.state === "study" ? '<button class="btn btn-ghost btn-sm" type="button" data-mode-go="plan">플랜에서 보기</button>' : ""}</div>`;
    p.style.left = Math.min(r.right - hr.left + 8, hr.width - 340) + "px"; p.style.top = r.top - hr.top + "px";
    host.style.position = "relative"; host.append(p);
    if (!popEntry) popEntry = overlayOpened(() => closePop(true, true)); // one entry however many events are opened in turn
    // a dialog the keyboard opened takes focus; Esc hands it back to the event (popFrom)
    popFrom = ev; p.tabIndex = -1; p.focus({ preventScroll: true });
    anim(p, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: 200, ease: E.sheet });
  }
  function confirmCand(id: string, day: number | null, label: string) {
    const c = m().candidates.find(x => x.id === id); if (!c) return;
    ctx.actions.calendar.confirm(id, day, label);
    const pin = $(`[data-unconfirm="${CSS.escape(id)}"].pin`); anim(pin, [{ transform: "scale(.9)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 490, ease: E.snap });
    app.log(`캘린더 · ${c.title} 날짜를 학생이 확정 (${label}) — ${m().sources[c.sourceId]?.chip ?? "원문"} 근거`);
    app.toast(`${c.title.split(" · ")[1] ?? c.title} ${label}로 확정했어요 · 학생 확정`, { undo: () => ctx.actions.calendar.unconfirm(id) });
  }
  const sec = must("#v-calendar");
  sec.addEventListener("click", e => {
    const md = closest(e, "[data-mode]");
    if (md && md.closest("#c-cal-seg")) { const k = md.dataset.mode; if (isMode(k)) goMode(k); return; }
    const dop = closest(e, "[data-day-open]"); if (dop) { dayPick = Number(dop.dataset.dayOpen); if (mode === "day") render(); else goMode("day"); return; }
    const dst = closest(e, "[data-day-step]"); if (dst) { dayPick = Math.max(0, Math.min(6, dayIdx(m()) + Number(dst.dataset.dayStep))); render(); ($<HTMLElement>(`[data-day-step="${dst.dataset.dayStep}"]:not([disabled])`) ?? $<HTMLElement>("[data-day-step]:not([disabled])"))?.focus(); return; }
    const mc = closest(e, "#c-mo .mo-c"); if (mc) { pickMonth(mc.dataset.iso ?? "", true); return; }
    const mg = closest(e, "[data-mode-go]"); if (mg) { closePop(false); afterOverlayPops(() => ctx.go("calendar", "plan")); return; }
    const f = closest(e, "[data-f]");
    if (f) { const id = f.dataset.f ?? ""; if (filters.has(id)) filters.delete(id); else filters.add(id); if (!filters.size) filters.add(id); render(); return; }
    const pk = closest(e, "[data-pick]"); if (pk) { confirmCand(pk.dataset.pick ?? "", pk.dataset.day ? Number(pk.dataset.day) : null, pk.dataset.label ?? ""); return; }
    const un = closest(e, "[data-unconfirm]"); if (un) { ctx.actions.calendar.unconfirm(un.dataset.unconfirm ?? ""); app.toast("확정을 되돌렸어요 · 다시 후보로"); return; }
    if (closest(e, "[data-plan-accept]")) { const ids = ctx.actions.plan.acceptAgent(); app.log(`플랜 · 에이전트 제안 ${ids.length}개를 내 블록으로`); app.toast("플랜에 넣었어요 · 내 블록", { undo: () => ctx.actions.plan.restoreAgent(ids) }); return; }
    if (closest(e, "[data-plan-reset]")) { ctx.actions.plan.reset(); return; }
    if (closest(e, "[data-wk]")) {
      if (mode === "day" && dayPick !== null && dayPick !== m().clock.dayIndex) { dayPick = null; render(); }
      if (mode === "month") { pickMonth(todayIso(m()), true); return; }
      $(".now-line, .gantt .today")?.scrollIntoView({ block: "center", inline: "center", behavior: reduced() ? "auto" : "smooth" }); return;
    }
    if (closest(e, "[data-tk]")) { app.overlays.takeover.open(); return; }
    const tb = closest(e, "[data-toboard]");
    if (tb) {
      const t = m().board.tray.find(x => x.item.id === tb.dataset.toboard); if (!t) return;
      const x = t.item, inv = ctx.actions.board.apply({ op: "add-item", item: { id: "c-" + x.id, type: "card", x: 64, y: Math.max(0, ...m().board.items.map(i => i.y)) + 240, kind: x.kind, courseId: x.courseId, title: x.title, body: x.summary, sourceId: x.source.id, sourceLabel: "원문 · " + x.source.label, timecode: x.source.timecode, from: x.id, by: "student" } });
      closePop(false);
      app.toast(`보드 ‘${m().board.title}’에 올렸어요 · 원문 유지`, { undo: inv ? () => ctx.actions.board.apply(inv) : undefined });
      return;
    }
    const ev = closest(e, ".event[data-ev]"); if (ev) { pop(ev); return; }
    if (!closest(e, ".ev-pop")) closePop(false);
  });
  sec.addEventListener("keydown", e => {
    const tab = closest(e, '#c-cal-seg [role="tab"]');
    if (tab) {
      const i = MODES.findIndex(([k]) => k === tab.dataset.mode), to = nextTab(e.key, i, MODES.length);
      if (to === null) return;
      e.preventDefault();
      const k = MODES[to]![0]; $<HTMLElement>(`#c-cal-tab-${k}`)?.focus(); goMode(k); return;
    }
    const cell = closest(e, "#c-mo .mo-c");
    if (cell && e.target === cell) {
      const cells = $$("#c-mo .mo-c"), i = cells.indexOf(cell);
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const vm = m(), d = Math.round((Date.parse(cell.dataset.iso ?? "") - Date.parse(vm.source === "live" ? week0(vm) : WEEK0)) / 86400000);
        if (e.key === "Enter" && cell.getAttribute("aria-selected") === "true" && d >= 0 && d < 7) { dayPick = d; goMode("day"); return; }
        pickMonth(cell.dataset.iso ?? "", true); return;
      }
      const to = stepCell(e.key, i, cells.length);
      if (to === null) return;
      e.preventDefault(); pickMonth(cells[to]!.dataset.iso ?? "", true); return;
    }
    const ev = closest(e, ".event[data-ev]"); if (ev && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pop(ev); } if (e.key === "Escape" && $(".ev-pop")) { e.preventDefault(); closePop(true); } });
  // drag a candidate onto its day (only the matching day lights up; others explain)
  sec.addEventListener("pointerdown", e => {
    const cand = closest(e, ".cand[data-cand]"); if (!cand || closest(e, "button") || e.button !== 0 || mode !== "week") return;
    const c = m().candidates.find(x => x.id === cand.dataset.cand); if (!c || c.nodate) return;
    e.preventDefault();
    const r = cand.getBoundingClientRect(), g = cand.cloneNode(true) as HTMLElement;
    g.classList.add("cand-ghost"); Object.assign(g.style, { width: r.width + "px" });
    root().append(g); cand.style.visibility = "hidden";
    const off = { x: e.clientX - r.left, y: e.clientY - r.top }, okDays = new Set(c.options.filter(o => o.day !== null).map(o => String(o.day)));
    let vx = 0, tilt = 0, last = e.clientX, over: HTMLElement | null = null;
    const place = (x: number, y: number) => { g.style.transform = `translate(${x - off.x}px, ${y - off.y}px) rotate(${reduced() ? 0 : tilt}deg) scale(1.03)`; };
    place(e.clientX, e.clientY);
    const mv = (ev: PointerEvent) => {
      vx += ((ev.clientX - last) - vx) * 0.3; last = ev.clientX; tilt += (Math.max(-6, Math.min(6, vx * 0.5)) - tilt) * 0.2; place(ev.clientX, ev.clientY);
      over = $$(".week .col[data-day]").find(col => { const b = col.getBoundingClientRect(); return ev.clientX > b.left && ev.clientX < b.right && ev.clientY > b.top - 60 && ev.clientY < b.bottom; }) ?? null;
      $$(".week .col").forEach(col => col.classList.toggle("drop", col === over && okDays.has(col.dataset.day ?? "")));
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
      $$(".week .col").forEach(col => col.classList.remove("drop"));
      const day = over?.dataset.day;
      if (over && day && okDays.has(day)) {
        const tb = over.getBoundingClientRect(), opt = c.options.find(o => String(o.day) === day);
        void done(g.animate([{ transform: g.style.transform }, { transform: `translate(${tb.left + 5}px, ${tb.top}px) scale(.6)`, opacity: 0.2 }], { duration: reduced() ? 1 : 490, easing: E.snap, fill: "forwards" }))
          .then(() => { g.remove(); confirmCand(c.id, Number(day), opt?.label ?? ""); });
      } else {
        if (over) app.toast(`이 후보는 ${c.options.map(o => o.label).join(" 또는 ")}만 맞아요`);
        void done(g.animate([{ transform: g.style.transform }, { transform: `translate(${r.left}px, ${r.top}px)` }], { duration: reduced() ? 1 : 280, easing: E.io, fill: "forwards" })).then(() => { g.remove(); cand.style.visibility = ""; });
      }
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  life.on(document, "pointerdown", e => { if (!(e.target as Element).closest?.(".ev-pop, .event")) closePop(false); });
  let lastW = innerWidth;
  life.on(window, "resize", () => { if (app.view === "calendar" && (innerWidth <= 760) !== (lastW <= 760)) render(); lastW = innerWidth; });

  return {
    show(sub) {
      // '#calendar' with no sub opens the view the student last chose this session
      const want: Mode = isMode(sub) ? sub : savedMode() ?? "week";
      saveMode(want);
      if (dirty || !$("#v-calendar .cal")) { mode = want; render(); }
      else if (want !== mode) setMode(want, true);
    },
    onChange(_vm: ViewModel, c: Change) {
      if (!c.scopes.some(s => ["calendar", "plan", "run", "review", "materials", "inbox", "board"].includes(s))) return;
      if (app.view !== "calendar") { dirty = true; return; }
      if (drag) return;
      // the focused control (a plan bar, a month day, a view tab, any button) comes back by its id or data-* hook
      keepFocus(must("#v-calendar"), render);
    },
  };
}
