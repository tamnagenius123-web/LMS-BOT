// U52 (F4-R2): which class occurrences a notice cancels, judged from the notice BODY only. A mark needs both:
// - the notice's stored classification carries a "class-cancellation" label, whose evidence is a span quoted from the
//   body (never the title: a title that says 휴강 decides nothing);
// - the body names exactly one calendar date (U43's resolved single-day candidates), and that date is a meeting day of
//   the course in the timetable (U29.2).
// Anything less (no date, several dates, a day the course does not meet, a course with no meeting) is a 확인 전
// candidate the student confirms, never a mark. Every result cites the class-cancellation span.
import { weekdayOfDate } from "../../../../packages/contracts/src/timetable.js";
import type { NoticeBodyEvidence } from "../../../../packages/contracts/src/notice-classification.js";
import type { CourseMeeting, InboxItemView } from "../core/types.js";
import type { CourseDate } from "./course-dates.js";

export interface CancelMark { id: string; courseId: string; sourceId: string; date: string; dateText: string; evidence: NoticeBodyEvidence }
export interface CancelCandidate { id: string; courseId: string; sourceId: string; reason: string; evidence: NoticeBodyEvidence;
  /** The single-day dates the body names that are meeting days of the course (what the student may pick). */
  dates: { date: string; text: string }[] }

const DAY = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 } as const;

export function judgeCancellations(items: readonly InboxItemView[], dates: readonly CourseDate[],
  meetings: ReadonlyMap<string, readonly CourseMeeting[]>): { marks: CancelMark[]; candidates: CancelCandidate[] } {
  const marks: CancelMark[] = [], candidates: CancelCandidate[] = [];
  for (const item of items) {
    const evidence = item.classification?.categories.find(c => c.kind === "class-cancellation")?.evidence;
    const ref = item.source.readRef;
    if (!evidence || !ref) continue;
    // the body's single-day dates, once each (a period is not a class occurrence)
    const named = new Map<string, string>();
    for (const row of dates) {
      const c = row.candidate;
      if (row.courseKey !== ref.courseKey || row.artifactId !== ref.artifactId || row.revisionId !== ref.revisionId) continue;
      if (c.status === "resolved" && c.date && (c.endDate === null || c.endDate === c.date) && !named.has(c.date)) named.set(c.date, c.text);
    }
    const days = new Set((meetings.get(item.courseId) ?? []).map(m => m.day));
    const meet = [...named].filter(([date]) => { const w = weekdayOfDate(date); return w !== null && days.has(DAY[w]); })
      .map(([date, text]) => ({ date, text }));
    const id = "cancel:" + item.id, base = { id, courseId: item.courseId, sourceId: item.sourceId, evidence };
    if (named.size === 1 && meet.length === 1) { marks.push({ ...base, date: meet[0]!.date, dateText: meet[0]!.text }); continue; }
    const reason = !days.size ? "이 과목은 시간표에 수업 요일이 없어요" : !named.size ? "본문에 날짜가 없어요"
      : named.size > 1 ? "본문에 날짜가 하나로 정해져 있지 않아요" : "그날은 이 과목의 수업 요일이 아니에요";
    candidates.push({ ...base, reason, dates: days.size ? meet : [] });
  }
  return { marks, candidates };
}
