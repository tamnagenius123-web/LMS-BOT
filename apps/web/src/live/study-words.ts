// U115: how the 복습 노트 page names a draft's course, week and state for the student. Pure: no DOM
// (tests/web-study-words.test.ts). The keys themselves stay on the card as data attributes for evidence.
// - course: the course's own name from the student's overview, matched on the timetable key (the overview projects that
//   key as the course id). A loaded overview that no longer lists it (dropped at 수강정정) is 지금 시간표에 없는 과목; an
//   overview that cannot be read is 과목 이름 모름. Never the key.
// - week: a week key is the LMS item's own label. An ISO week (2026-W38) reads as its Monday–Sunday dates; a week
//   number (week-3, 3주차) as N주차; anything else as 주 모름. No term start is known, so no N주차 is derived from a date.
// - status: 확정본 once the draft is published, else 초안 · 확인 전 (a revision id means nothing to a student).

export interface StudyRowWords { course: string; courseKnown: boolean; week: string; status: string }

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const DAY_MS = 86_400_000;
const label = (t: number) => { const d = new Date(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEK[d.getUTCDay()]})`; };

/** The Monday of ISO week `w` of `year` (UTC midnight), or null when that year has no such week. */
function isoMonday(year: number, w: number): number | null {
  const jan4 = Date.UTC(year, 0, 4), week1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY_MS;
  const monday = week1 + (w - 1) * 7 * DAY_MS;
  // a week belongs to the ISO year that holds its Thursday
  return w >= 1 && new Date(monday + 3 * DAY_MS).getUTCFullYear() === year ? monday : null;
}

export function weekWords(weekKey: string): string {
  const iso = /^(\d{4})-W(\d{2})$/.exec(weekKey.trim());
  if (iso) {
    const monday = isoMonday(Number(iso[1]), Number(iso[2]));
    return monday === null ? "주 모름" : `${label(monday)}–${label(monday + 6 * DAY_MS)}`;
  }
  const n = /^(?:week-(\d{1,2})|(\d{1,2})주차)$/i.exec(weekKey.trim());
  const num = n ? Number(n[1] ?? n[2]) : 0;
  return num >= 1 ? `${num}주차` : "주 모름";
}

export const COURSE_NOT_LISTED = "지금 시간표에 없는 과목", COURSE_UNKNOWN = "과목 이름 모름";

/** The one course-name lookup the 복습 노트 rows share (drafts here; recording rows reuse it): `courses` is the ready
 *  overview's course list, null when the overview cannot be read. */
export function studyCourseName(courseKey: string, courses: readonly { id: string; name: string }[] | null): string {
  if (!courses) return COURSE_UNKNOWN;
  return courses.find(c => c.id === courseKey)?.name.trim() || COURSE_NOT_LISTED;
}

export function studyRowWords(row: { courseKey: string; weekKey: string; publication: unknown },
  courses: readonly { id: string; name: string }[] | null): StudyRowWords {
  const course = studyCourseName(row.courseKey, courses);
  return { course, courseKnown: course !== COURSE_UNKNOWN && course !== COURSE_NOT_LISTED, week: weekWords(row.weekKey),
    status: row.publication ? "확정본" : "초안 · 확인 전" };
}
