// Option C 「크롬」 — the live 오늘 / 과목 wording that comes from the view model alone (DP04.1). Pure: no DOM, so the
// words are unit-tested over a real buildLiveViewModel (tests/web-option-c-today.test.ts).
// Dates: a candidate read from a notice body is a 후보 until the student confirms it; only a confirmed applied calendar
// event is shown as a date of its own, and none of them is called a deadline (마감) — the source does not say which
// date is a deadline. Unknown stays unknown (??), loading looks like loading (--), and only a fully read source may
// print an empty answer.
import type { CourseView, ViewId, ViewModel } from "../../core/types.js";
import { studentInboxLabel } from "../../live/inbox.js";
import { courseRowPlan, type RowWord } from "./account-rows.js";
import { headOf, timetableWord } from "./shell.js";

// ---------- 오늘's status, said once (the hero names the cause; the strip, the rail and the sidebar keep short words) ----------
/** The hero names the cause in the timetable's own words: '아직 저장된 시간표가 없어요' (awaiting_collection),
 *  'LMS가 아직 연결되지 않았어요', '시간표를 읽지 못했어요' (no or unreadable answer) …; never '읽지 못했어요' for a timetable that
 *  simply is not stored yet. */
export function heroText(vm: ViewModel): string {
  const av = vm.availability.courses;
  if (vm.loading) return "학생 계정 확인 중";
  if (av.state === "ok") return `시간표 ${vm.courses.length}과목 · ${studentInboxLabel(vm)}`;
  if (av.state === "empty") return "시간표가 비어 있어요";
  return headOf(av.reason) || "시간표를 읽지 못했어요";
}

/** Advance widths of the display face in em (ClimateCrisis KR at its YEAR 1979 instance, measured in Chromium at 28px):
 *  a Hangul syllable 1.25, a digit 1.0, a Latin capital 1.04, lower case .78, a space .2, the middle dot .31, other marks .41. */
export function displayEm(text: string): number {
  let em = 0;
  for (const ch of text) em += /[ᄀ-ᇿ㄰-㆏가-힣一-鿿]/.test(ch) ? 1.25 : /\d/.test(ch) ? 1
    : /[A-Z]/.test(ch) ? 1.04 : /[a-z]/.test(ch) ? .78 : ch === " " ? .2 : ch === "·" ? .31 : .41;
  return em;
}
/** The hero keeps the display face while its status fits the hero's column on one line (the preview's '오늘 새로 온 5건 ·
 *  휴강 1', live's '시간표 14과목 · 새 항목 모름'); a longer one (core's 403 sentence) takes the reading face (.long) instead of
 *  becoming a two-line display headline. A character count cannot tell these apart: both run 18 characters and more. */
export const heroFits = (text: string, columnPx: number, fontPx: number): boolean => displayEm(text) * fontPx <= columnPx;

/** The course strip's row while the timetable cannot be shown: its state, and only what the hero leaves unsaid (the
 *  hero already names the cause). The 설정 열기 key stays only when no need band above carries the next step. */
export function stripGap(vm: ViewModel): { state: "loading" | "empty" | "unavailable"; rest: string; toSettings: boolean } | null {
  const av = vm.availability.courses;
  if (av.state === "ok") return null;
  const hero = heroText(vm);
  const rest = av.state === "loading" ? "" : av.state === "empty" || !av.reason.startsWith(hero) ? av.reason
    : av.reason.slice(hero.length).replace(/^ · /, "");
  return { state: av.state, rest, toSettings: av.state !== "loading" && !vm.needs.length };
}

/** The 오늘 수업 pane's quiet line: core's reason about today's classes over a readable timetable; otherwise the short
 *  timetable word, since the hero already says why the timetable cannot be shown. */
export const classesWhy = (vm: ViewModel): string =>
  vm.availability.courses.state === "ok" ? vm.availability.classes.reason : timetableWord(vm);

export type DateKind = "confirmed" | "candidates" | "loading" | "none" | "unknown";
/** num: the LCD figure · cap: the LCD caption · line: one phrase for a card or a rail row. */
export interface DateWords { kind: DateKind; num: string; cap: string; line: string }

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const DAY_MS = 86_400_000;
const pad2 = (n: number) => String(n).padStart(2, "0");
/** '2026-09-18' → '9/18(금)' (the date's own weekday, computed in UTC so the browser zone cannot shift it). */
export function dayLabel(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  return Number.isNaN(d.getTime()) ? date : `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEK[d.getUTCDay()]})`;
}

export function dateWords(vm: ViewModel, courseId?: string): DateWords {
  const today = vm.clock.iso.slice(0, 10), now = vm.clock.time;
  const mine = (key: string) => !courseId || key === courseId;
  // U74: a timed event today whose KST time has passed is over (a 10:00 quiz at 15:00 is not D-0); an untimed one
  // stays today's date all day
  const ahead = (date: string, time: string | null) => date > today || (date === today && (!time || time >= now));
  const cal = vm.appliedCalendar, cd = vm.courseDates;
  const next = cal && cal.state !== "unavailable" ? cal.events
    .filter(e => e.status === "confirmed" && e.date && ahead(e.date, e.time) && mine(e.courseKey))
    .sort((a, b) => a.date!.localeCompare(b.date!) || (a.time ?? "").localeCompare(b.time ?? ""))[0] : undefined;
  if (next?.date) {
    const days = Math.round((Date.parse(next.date) - Date.parse(today)) / DAY_MS), day = dayLabel(next.date);
    return { kind: "confirmed", num: `D-${days}`, cap: `${day} · 확정 날짜`, line: `${day}${next.time ? " " + next.time : ""} · 확정` };
  }
  if (cd?.state === "ready") {
    const n = cd.rows.filter(r => mine(r.courseKey)).length;
    if (n) return { kind: "candidates", num: pad2(n), cap: "날짜 후보 · 확인 전", line: `후보 ${n} · 확인 전` };
    // a course without rows may be one whose bodies were not read: then its answer is not known
    if (cd.unreadCourses) return { kind: "unknown", num: "??", cap: "날짜 · 일부 모름", line: "모름 · 일부 과목 본문을 읽지 못했어요" };
    return { kind: "none", num: "00", cap: "날짜 후보 없음", line: "본문에 날짜 후보 없음" };
  }
  if (cd?.state === "loading" || (!cd && vm.loading)) return { kind: "loading", num: "--", cap: "날짜 · 읽는 중", line: "날짜 후보 읽는 중" };
  return { kind: "unknown", num: "??", cap: "날짜 · 모름", line: "모름" };
}

/** LCD cell 1: the inbox read's own count; '--' while anything is still read, '??' when it cannot be counted. */
export function inboxCell(vm: ViewModel): { num: string } {
  const n = vm.inboxRead?.count;
  if (n != null) return { num: String(n) };
  return { num: vm.loading || vm.availability.inbox.state === "loading" ? "--" : "??" };
}

/** The rail's 복습 노트 pane: the study source's state and the way to the study page (notes.ts's #notes/study). */
export function studyWords(vm: ViewModel): { text: string; href: string | null; cta: string } {
  const av = vm.availability.study;
  if (av.state === "unavailable") return { text: av.reason, href: null, cta: "" };
  if (vm.study.state === "draft") return { text: "확인할 복습 노트 초안이 있어요. 확인한 리비전만 게시돼요.", href: "#notes/study", cta: "초안 확인하기" };
  if (vm.study.state === "confirmed") return { text: "확정한 복습 노트가 있어요.", href: "#notes/study", cta: "복습 노트 보기" };
  return { text: av.reason || "복습 노트 초안 목록을 볼 수 있어요.", href: "#notes/study", cta: "복습 노트 보기" };
}

/** A 과목 card's quiet line: only what its tag (core's word) and its big numeral (첫 수집 · 새 항목 n · 모름) leave out —
 *  '이전 수집 결과', a fault, '변경 n개', a queued course's detail. Core's caption repeats both ('공지 수집 전 · 새 항목 모름'),
 *  so a card that has nothing more to say ends at its rows. */
export function cardNote(c: CourseView): string {
  const said = new Set([c.statusWord, "첫 수집", "새 항목 모름", ...(c.newCount === null ? [] : [`새 항목 ${c.newCount}개`])]);
  return c.caption.split(" · ").filter(part => part && !said.has(part)).join(" · ");
}
/** The 오늘 strip's said-once parts: a state every course shares is one line over the chips (as on the account card,
 *  account-rows.ts), and a timetable that gives no course a weekday is one line in the summary, not one on each chip. */
export function stripOnce(vm: ViewModel): { shared: RowWord | null; noMeet: boolean } {
  return { shared: courseRowPlan(vm, vm.courses.map(c => c.id)).shared, noMeet: vm.courses.length > 1 && vm.courses.every(c => !c.next) };
}
export type CourseTone = "ok" | "need" | "fail" | "wait";
/** One course's collection state for its page: core's own words, the tone, and the one next step it has (if any). */
export function courseStateWords(vm: ViewModel, c: CourseView): { tone: CourseTone; title: string; body: string; action: { view: ViewId; label: string } | null } {
  const retained = vm.run.round?.retained ? "이전 · " : "";
  switch (c.status) {
    case "collected":
      return { tone: "ok", title: retained + c.statusWord, body: c.detail || (c.firstCollection ? "첫 수집이라 새 항목 수는 다음 수집부터 세요." : ""), action: null };
    case "awaiting-auth":
      return { tone: "need", title: retained + c.statusWord, body: c.detail || "학교 로그인을 다시 확인해야 이 과목을 수집할 수 있어요.",
        action: { view: "settings", label: "설정에서 로그인 확인" } };
    case "failed":
      return { tone: "fail", title: retained + c.statusWord, body: c.detail || "학교에서 이 과목을 읽지 못했어요.",
        action: { view: "settings", label: "설정에서 다시 수집" } };
    default:
      return { tone: "wait", title: c.statusWord, body: c.detail, action: null };
  }
}
