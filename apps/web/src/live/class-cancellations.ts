// U52 (F4-R2): which class occurrences a notice cancels, judged from the notice BODY only. A mark needs both:
// - a stored notice whose classification carries a "class-cancellation" label, its evidence a span quoted from the body
//   (never the title: a title that says 휴강 decides nothing);
// - the body names exactly one calendar date (U43's resolved single-day candidates), and that date is a meeting day of
//   the course in the timetable (U29.2).
// Anything less (no date, several dates, a day the course does not meet, a course with no meeting) is a 확인 전
// candidate the student confirms, never a mark. Every result cites the class-cancellation span.
// U52.1: the notices are every stored notice the course-dates read returns with a cancellation span, whichever round
// stored it, so a later round with nothing new keeps the mark; a revision that withdraws the label drops it.
import { weekdayOfDate } from "../../../../packages/contracts/src/timetable.js";
import type { NoticeBodyEvidence } from "../../../../packages/contracts/src/notice-classification.js";
import type { CourseMeeting } from "../core/types.js";
import type { CourseCancellation, CourseDate } from "./course-dates.js";

export interface CancelMark { id: string; notice: CourseCancellation; courseId: string; date: string; dateText: string; evidence: NoticeBodyEvidence }
export interface CancelCandidate { id: string; notice: CourseCancellation; courseId: string; reason: string; evidence: NoticeBodyEvidence;
  /** The single-day dates the body names that are meeting days of the course (what the student may pick). */
  dates: { date: string; text: string }[] }

const DAY = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 } as const;

export function judgeCancellations(notices: readonly CourseCancellation[], dates: readonly CourseDate[],
  meetings: ReadonlyMap<string, readonly CourseMeeting[]>): { marks: CancelMark[]; candidates: CancelCandidate[] } {
  const marks: CancelMark[] = [], candidates: CancelCandidate[] = [];
  for (const notice of notices) {
    // the body's single-day dates, once each (a period is not a class occurrence)
    const named = new Map<string, string>();
    for (const row of dates) {
      const c = row.candidate;
      if (row.courseKey !== notice.courseKey || row.artifactId !== notice.artifactId || row.revisionId !== notice.revisionId) continue;
      if (c.status === "resolved" && c.date && (c.endDate === null || c.endDate === c.date) && !named.has(c.date)) named.set(c.date, c.text);
    }
    const days = new Set((meetings.get(notice.courseKey) ?? []).map(m => m.day));
    const meet = [...named].filter(([date]) => { const w = weekdayOfDate(date); return w !== null && days.has(DAY[w]); })
      .map(([date, text]) => ({ date, text }));
    const id = "cancel:" + JSON.stringify([notice.courseKey, notice.artifactId, notice.revisionId]);
    const base = { id, notice, courseId: notice.courseKey, evidence: notice.evidence };
    if (named.size === 1 && meet.length === 1) { marks.push({ ...base, date: meet[0]!.date, dateText: meet[0]!.text }); continue; }
    const reason = !days.size ? "이 과목은 시간표에 수업 요일이 없어요" : !named.size ? "본문에 날짜가 없어요"
      : named.size > 1 ? "본문에 날짜가 하나로 정해져 있지 않아요" : "그날은 이 과목의 수업 요일이 아니에요";
    candidates.push({ ...base, reason, dates: days.size ? meet : [] });
  }
  return { marks, candidates };
}
