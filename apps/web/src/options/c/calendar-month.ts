// Option C 「크롬」 calendar — the pure parts the view draws from: the Monday-first month grid, the preview's dated items
// for the month (from the same view-model rows the week draws, so week, day and month agree), the calendar region's
// honest state in live, the plan's proposal-count copy, and the roving-focus steps for the view tabs and month cells.
import type { ViewModel } from "../../core/types.js";

export interface MonthCell { iso: string; n: number; out: boolean; today: boolean; week: boolean; weekend: boolean }
export interface MonthGrid { y: number; mo: number; title: string; cells: MonthCell[] }

const isoOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (iso: string) => Date.parse(iso + "T00:00:00Z");
export const addDays = (iso: string, n: number) => isoOf(utc(iso) + n * 86400000);

/** The month that holds `todayIso`, Monday first, padded with the neighbouring months' days to whole weeks. */
export function monthGrid(todayIso: string): MonthGrid {
  const y = Number(todayIso.slice(0, 4)), mo = Number(todayIso.slice(5, 7));
  const first = Date.UTC(y, mo - 1, 1), lead = (new Date(first).getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const todayIdx = lead + Number(todayIso.slice(8, 10)) - 1, row = Math.floor(todayIdx / 7);
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => {
    const iso = isoOf(first + (i - lead) * 86400000);
    return { iso, n: Number(iso.slice(8, 10)), out: i < lead || i >= lead + days, today: iso === todayIso, week: Math.floor(i / 7) === row, weekend: i % 7 >= 5 };
  });
  return { y, mo, title: `${y}년 ${mo}월`, cells };
}

/** deadline: a school deadline (LMS) · changed: replaced by a later notice · video: mentioned only in a lecture video ·
 *  candidate: an unconfirmed date option · confirmed: a candidate the student confirmed · note · material: the student's
 *  own material's date. */
export type MonthItemKind = "deadline" | "changed" | "video" | "candidate" | "confirmed" | "note" | "material";
export interface MonthItem {
  iso: string; kind: MonthItemKind; text: string; word: string; courseId: string | null; sourceId: string | null;
  /** The week day index when the date is inside the shown week (the day view opens it), else null. */
  day: number | null;
  mat?: { id: string; start: number; end: number };
}
const WORD: Record<MonthItemKind, string> = {
  deadline: "◆ 마감", changed: "변경됨", video: "▶ 영상에서만 · 확인 전", candidate: "◇ 후보 · 확인 전",
  confirmed: "내가 확정", note: "공지", material: "내 자료",
};

/** `M/D` in a label like '12/11(금)' or '12/7(월) 23:59', in the year of `week0`. */
function labelIso(label: string, week0: string): string | null {
  const m = /(\d{1,2})\/(\d{1,2})/.exec(label); if (!m) return null;
  return `${week0.slice(0, 4)}-${m[1]!.padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
}

/** Preview: every dated row the week draws, placed on its ISO date, plus the rows outside the shown week (deadlines by
 *  their date, candidate options by their label, material dates). Candidates stay candidates until the student confirms. */
export function monthItems(vm: ViewModel, week0: string): MonthItem[] {
  const out: MonthItem[] = [];
  const dayOf = (iso: string) => { const d = Math.round((utc(iso) - utc(week0)) / 86400000); return d >= 0 && d < 7 ? d : null; };
  const push = (iso: string, kind: MonthItemKind, text: string, courseId: string | null, sourceId: string | null, mat?: MonthItem["mat"]) =>
    out.push({ iso, kind, text, word: WORD[kind], courseId, sourceId, day: dayOf(iso), ...(mat ? { mat } : {}) });
  for (const a of vm.week.allDay) {
    if (a.kind === "class") continue;
    const kind: MonthItemKind = a.kind === "milestone" || a.kind === "deadline" ? "deadline" : a.kind === "superseded" ? "changed" : a.kind === "video" ? "video" : "note";
    push(addDays(week0, a.day), kind, a.text.replace(/^영상에서만 · /, ""), a.courseId, a.sourceId);
  }
  for (const d of vm.deadlines) {
    const iso = labelIso(d.when, week0); if (!iso) continue;
    if (out.some(i => i.iso === iso && i.kind === "deadline" && i.courseId === d.courseId && i.text.includes(d.title))) continue;
    push(iso, "deadline", `${d.title} · ${d.when.replace(/^\S+\s*/, "") || d.dday}`.replace(/ · $/, ""), d.courseId, null);
  }
  for (const c of vm.candidates) {
    const short = c.title.split(" · ")[1] ?? c.title;
    if (c.confirmed) {
      const iso = c.confirmed.day !== null ? addDays(week0, c.confirmed.day) : labelIso(c.confirmed.label, week0);
      if (iso) push(iso, "confirmed", short, c.courseId, c.sourceId);
      continue;
    }
    for (const o of c.options) {
      const iso = o.day !== null ? addDays(week0, o.day) : labelIso(o.label, week0);
      if (iso) push(iso, "candidate", `${short} · ${c.kind}`, c.courseId, c.sourceId);
    }
  }
  for (const x of vm.materials) for (const d of x.analysis.dates) {
    if (d.date) push(d.date, "material", x.material.title + (d.needsReview ? " · 확인 필요" : ""), null, null, { id: x.id, start: d.start, end: d.end });
  }
  return out;
}

export type CalStateKind = "ok" | "loading" | "empty" | "unavailable" | "partial";
export interface CalState { kind: CalStateKind; tag: string; title: string; body: string; action: { label: string; href: string } | null }

/** The calendar region's state in live (preview is always ok): loading, empty, unavailable and partial each get their own
 *  words and the one thing the student can do. Partial = some courses failed or wait for a school login, or some courses'
 *  bodies could not be read for dates. */
export function calendarState(vm: ViewModel): CalState {
  const ok: CalState = { kind: "ok", tag: "", title: "", body: "", action: null };
  if (vm.source !== "live") return ok;
  const c = vm.availability.courses;
  if (c.state === "loading") return { kind: "loading", tag: "확인 중", title: "시간표를 읽고 있어요", body: "읽는 대로 수업 요일과 교시가 칸에 들어와요. 기다리는 동안 다른 화면을 봐도 돼요.", action: null };
  if (c.state === "empty") return { kind: "empty", tag: "비어 있음", title: "아직 칸에 넣을 수업이 없어요", body: c.reason, action: { label: "수집 상태 보기", href: "#settings" } };
  if (c.state === "unavailable") return { kind: "unavailable", tag: "볼 수 없음", title: "지금은 캘린더를 볼 수 없어요", body: c.reason,
    action: { label: /인증|로그인|만료/.test(c.reason) ? "학교 로그인 다시 확인" : /연결/.test(c.reason) ? "학생 계정 연결하기" : "설정에서 다시 확인", href: "#settings" } };
  const login = vm.courses.filter(x => x.status === "awaiting-auth"), failed = vm.courses.filter(x => x.status === "failed");
  const unread = vm.courseDates?.state === "ready" ? vm.courseDates.unreadCourses : 0;
  if (login.length || failed.length || unread) {
    const parts = [
      login.length ? `${login.map(x => x.name).join(", ")} · 학교 로그인 확인이 필요해요` : "",
      failed.length ? `${failed.map(x => x.name).join(", ")} · 이번 수집에서 읽지 못했어요` : "",
      unread ? "일부 과목의 본문을 읽지 못해 날짜 후보가 빠졌을 수 있어요" : "",
    ].filter(Boolean);
    return { kind: "partial", tag: "일부만", title: "일부 과목만 들어왔어요", body: parts.join(" · "),
      action: { label: login.length ? "학교 로그인 다시 확인" : "수집 상태 보기", href: "#settings" } };
  }
  return ok;
}

/** The side column's two notes (과목 · 날짜 후보). While the calendar cannot show (loading · empty · unavailable) its state card
 *  in the body is the one place that gives the reason; the side column only says what each section will hold, so the
 *  reason is not printed three times. In 플랜 (no state card) the 과목 note keeps core's reason. */
export function sideNotes(vm: ViewModel, st: CalState, plan: boolean): { courses: string; candidates: string } {
  const blocked = !plan && (st.kind === "loading" || st.kind === "empty" || st.kind === "unavailable");
  const courses = vm.source !== "live" || vm.availability.courses.state === "ok" ? ""
    : blocked ? "시간표의 과목이 여기 필터로 놓여요" : vm.availability.courses.reason;
  return { courses, candidates: blocked ? "공지 본문에서 찾은 날짜 후보가 여기 모여요" : "" };
}

/** The live week's empty time grid says why it is empty and what fills it; null when a class sits in the shown days. */
export function weekEmptyWords(vm: ViewModel, days: number[], shown: (courseId: string) => boolean): string | null {
  if (vm.source !== "live") return null;
  const here = vm.week.events.filter(e => days.includes(e.day));
  if (here.some(e => shown(e.courseId))) return null;
  if (here.length) return "고른 과목의 수업이 시간 칸에 없어요 · 왼쪽 과목 필터에서 다른 과목을 골라 보세요";
  if (vm.week.allDay.some(a => a.kind === "class" && days.includes(a.day))) return "수업 시각을 아직 몰라 시간 칸이 비어 있어요 · 수업은 위 종일 줄에 요일·교시로 놓였어요";
  return "시간 칸에 놓을 수업이 없어요 · 시간표에 요일·교시가 있는 수업이 여기 놓여요";
}
/** The plan's proposal-count line: zero, one and many read naturally; unknown never prints a number. */
export function proposalWord(n: number, known: boolean): string {
  if (!known) return "제안 작업은 아직 모름";
  return n > 0 ? `최근 제안 작업 ${n}건` : "최근 제안 작업이 없어요";
}

/** Tablist roving focus (automatic activation): ←/→ wrap, Home/End jump; null for keys the tabs do not take. */
export function nextTab(key: string, i: number, n: number): number | null {
  if (key === "ArrowRight") return (i + 1) % n;
  if (key === "ArrowLeft") return (i - 1 + n) % n;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return null;
}
/** Month grid roving focus: ←/→ one day, ↑/↓ one week, Home/End the row's ends; clamped to the grid. */
export function stepCell(key: string, i: number, n: number): number | null {
  const row = Math.floor(i / 7) * 7;
  const to = key === "ArrowRight" ? i + 1 : key === "ArrowLeft" ? i - 1 : key === "ArrowDown" ? i + 7 : key === "ArrowUp" ? i - 7
    : key === "Home" ? row : key === "End" ? row + 6 : null;
  if (to === null) return null;
  return to < 0 || to >= n ? i : to;
}
