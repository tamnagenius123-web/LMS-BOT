// Option C 「크롬」 — the live 오늘 / 과목 wording that comes from the view model alone (DP04.1). Pure: no DOM, so the
// words are unit-tested over a real buildLiveViewModel (tests/web-option-c-today.test.ts).
// Dates: a candidate read from a notice body is a 후보 until the student confirms it; only a confirmed applied calendar
// event is shown as a date of its own, and none of them is called a deadline (마감) — the source does not say which
// date is a deadline. Unknown stays unknown (??), loading looks like loading (--), and only a fully read source may
// print an empty answer.
import type { CourseView, ViewId, ViewModel } from "../../core/types.js";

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
