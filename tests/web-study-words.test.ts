// U115: the 복습 노트 page names a draft's course and week the way the student reads them: the course's own name from the
// student's overview (never the timetable key), the week as a Monday–Sunday date range or the LMS's own week number,
// and a draft as 초안 · 확인 전 or 확정본 (never a bare revision id). Unknown stays unknown.
import assert from "node:assert/strict";
import test from "node:test";
import { studyCourseName, studyRowWords } from "../apps/web/src/live/study-words.js";

const COURSES = [{ id: "2026-2/TST1001/01", name: "테스트 과목 A" }, { id: "2026-2/TST1002/01", name: "테스트 과목 B" }];
const row = (courseKey: string, weekKey: string, publication: { artifactId: string; revisionId: string } | null = null) =>
  ({ courseKey, weekKey, publication });

test("a draft's course is the student's own course name, matched on the timetable key", () => {
  const w = studyRowWords(row("2026-2/TST1001/01", "2026-W38"), COURSES);
  assert.equal(w.course, "테스트 과목 A");
  assert.equal(w.courseKnown, true);
});

test("a course the loaded overview no longer lists is not on the timetable; an unread overview leaves the name unknown", () => {
  const dropped = studyRowWords(row("2026-2/2150123401/01", "2026-W38"), COURSES);
  assert.equal(dropped.course, "지금 시간표에 없는 과목");
  assert.equal(dropped.courseKnown, false);
  const unread = studyRowWords(row("2026-2/TST1001/01", "2026-W38"), null);
  assert.equal(unread.course, "과목 이름 모름");
  assert.equal(unread.courseKnown, false);
  assert.equal(studyCourseName("2026-2/2150123401/01", COURSES), "지금 시간표에 없는 과목", "the one lookup the 복습 노트 rows share");
});

test("an ISO week key reads as its Monday–Sunday dates; a week number as N주차; anything else as 주 모름", () => {
  assert.equal(studyRowWords(row("x", "2026-W38"), COURSES).week, "9/14(월)–9/20(일)");
  assert.equal(studyRowWords(row("x", "2026-W01"), COURSES).week, "12/29(월)–1/4(일)", "ISO week 1 of 2026 starts in 2025");
  assert.equal(studyRowWords(row("x", "2026-W53"), COURSES).week, "12/28(월)–1/3(일)", "2026 has 53 ISO weeks");
  assert.equal(studyRowWords(row("x", "2025-W53"), COURSES).week, "주 모름", "2025 has no week 53");
  assert.equal(studyRowWords(row("x", "week-3"), COURSES).week, "3주차");
  assert.equal(studyRowWords(row("x", "3주차"), COURSES).week, "3주차");
  for (const k of ["", "2026-W00", "2026-W99", "spring"]) assert.equal(studyRowWords(row("x", k), COURSES).week, "주 모름", k);
});

test("a draft is 초안 · 확인 전 until it is published, then 확정본; never a bare revision id", () => {
  assert.equal(studyRowWords(row("x", "2026-W38"), COURSES).status, "초안 · 확인 전");
  assert.equal(studyRowWords(row("x", "2026-W38", { artifactId: "pub", revisionId: "1" }), COURSES).status, "확정본");
});
