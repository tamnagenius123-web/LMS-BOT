// DP04.17: heavy and edge-case synthetic student data for option C, served through tests/live-failure-injection.mjs's
// `answer` hook. Everything is synthetic (테스트 과목, test-* ids). The clock is 2026-09-30T15:30Z, which is
// 2026-10-01 00:30 in Asia/Seoul (Thursday): the student's "today" is October 1st while UTC is still September 30th,
// so a UTC slip shows the wrong day, the wrong month and the wrong week.
//   heavyData()     14 courses (names up to the contract's 300 characters, Korean and Latin mixed, some without
//                   meetings), 16 inbox items with long titles on both sides of midnight, 6 date candidates on today
//                   (two at the same minute), past-due ones (yesterday and 23:59 the evening before), very long bodies.
//   emptyTerm()     a ready timetable with no courses at all.
export const NOW = new Date("2026-09-30T15:30:00Z");
export const TODAY_KST = { label: "10월 1일", short: "10/1", dow: "목" };
const TERM = "2026-2", key = n => `${TERM}/TST${2000 + n}/01`, TENANT = "app:test";
const ref = (artifactId, revisionId = "1") => ({ tenantId: TENANT, artifactId, revisionId });

const LONG = "고급 Machine Learning 및 Data Science 응용 세미나 (Advanced Topics in Natural Language Processing, 영어 강의) ";
export const MAX_NAME = (LONG.repeat(4)).slice(0, 300).trim();
const NAMES = [MAX_NAME, "자료구조", "선형대수학 및 응용 Linear Algebra with Applications", "대학영어 2: Academic Writing & Presentation",
  "컴퓨터 네트워크", "운영체제", "확률과 통계 (Probability and Statistics for Engineers)", "창의적 공학설계",
  "인공지능 윤리와 사회 Ethics of AI", "데이터베이스 시스템", "알고리즘 설계와 분석 Algorithm Design and Analysis",
  "졸업프로젝트 캡스톤디자인 Capstone Design Project (팀 프로젝트, 산학협력)", "현대 한국 사회의 이해", "체육: 배드민턴"];
const SCHEDULES = ["목 1-2 · 화 3-4", "월 1-2 · 수 1-2", "목 3-4", "화 5-6 · 목 5-6", null, "금 1-3", "목 1-2", "월 7-8",
  null, "수 5-6", "목 7-8", "토 1-4", "화 1-2", "목 9-10"];
export const COURSES = NAMES.map((name, i) => ({ id: key(i + 1), name, schedule: SCHEDULES[i], room: i % 3 ? `테스트관 ${100 + i}호` : null }));

/** Bodies long enough to scroll inside an original reader (~20k characters), with the date text the candidates cite. */
const body = (n, dateText) => `테스트용 합성 공지 ${n}입니다. ${dateText}까지 제출합니다.\n` + "이 문단은 긴 본문을 시험하기 위한 합성 텍스트입니다. ".repeat(600);
const TITLE = n => `테스트 공지 ${n}: ${"중간 프로젝트 보고서 제출 형식과 평가 기준, 팀 구성 변경 신청 방법에 관한 아주 긴 안내 ".repeat(3)}(Long Latin Title ${n})`.slice(0, 300);
const STAMPS = ["2026-09-30T14:59:00Z", "2026-09-30T15:01:00Z", "2026-09-30T15:29:00Z", "2026-08-31T15:00:00Z", "2026-09-29T14:59:59Z"];
const DUE = [ // date text, date, time — six on today (two at 23:59), two past-due, one later
  ["10월 1일 09:00", "2026-10-01", "09:00"], ["10월 1일 12:00", "2026-10-01", "12:00"], ["10월 1일 18:00", "2026-10-01", "18:00"],
  ["10월 1일 21:30", "2026-10-01", "21:30"], ["10월 1일 23:59", "2026-10-01", "23:59"], ["10월 1일 23:59까지", "2026-10-01", "23:59"],
  ["9월 29일 18:00", "2026-09-29", "18:00"], ["9월 30일 23:59", "2026-09-30", "23:59"], ["10월 8일", "2026-10-08", null],
];
export const ORIGINALS = Object.fromEntries(DUE.map(([text], i) => [`test-heavy-${i + 1}`, {
  courseKey: COURSES[i % COURSES.length].id, kind: i % 2 ? "assignment" : "notice", title: TITLE(i + 1),
  modifiedAt: STAMPS[i % STAMPS.length], body: body(i + 1, text) }]));
const candidate = (id, [text, date, time]) => {
  const start = ORIGINALS[id].body.indexOf(text);
  return { text, span: { start, end: start + text.length }, status: "resolved", basis: "absolute", date, endDate: null, time,
    weekday: null, reason: null, flags: [], segmentIndex: null };
};
const DATES = Object.fromEntries(DUE.map((due, i) => [`test-heavy-${i + 1}`, [candidate(`test-heavy-${i + 1}`, due)]]));
const INBOX_IDS = Object.keys(ORIGINALS);
const inbox = () => ({ roundId: "test-round-9", sequence: 9, baseline: false, cursor: null,
  courses: COURSES.map(c => ({ courseKey: c.id, state: "known", items: INBOX_IDS.filter(id => ORIGINALS[id].courseKey === c.id)
    .map(id => ({ artifactId: id, revisionId: "1", kind: ORIGINALS[id].kind, title: ORIGINALS[id].title, modifiedAt: ORIGINALS[id].modifiedAt,
      classification: null })) })) });
export const INBOX_COUNT = INBOX_IDS.length;
const event = (id, status, i) => ({ eventKey: `test-heavy-event-${i}`, courseKey: ORIGINALS[id].courseKey, status,
  date: DATES[id][0].date, time: DATES[id][0].time, periodStart: null, reason: null, source: { artifactId: id, revisionId: "1" }, candidate: DATES[id][0] });
const CALENDAR = { events: INBOX_IDS.map((id, i) => event(id, i % 3 ? "confirmed" : "proposed", i)), pending: false, cursor: null,
  lectureComparisons: { items: [], cursor: null, state: "ready" } };
const round = { roundId: "test-round-9", sequence: 9, snapshotRef: ref("test/collection/round-9"), status: "collected",
  courses: COURSES.map(c => ({ courseKey: c.id, status: "collected", added: 1, changed: 0 })), baselineRoundId: "test-round-8" };
const VERIFIED = { state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "committed", reason: null, result: round }, updatedAt: "2026-09-30T15:20:00.000Z" };

const STUDY_DRAFT = { draft: { artifactId: "test-study/heavy-draft-1", revisionId: "1" }, title: "테스트 과목 복습 초안",
  overview: "테스트용 합성 복습 초안입니다.", courseKey: COURSES[0].id, weekKey: "2026-W40", state: "draft",
  observedAt: "2026-09-30T15:00:00.000Z", publication: null,
  units: [{ unitId: "test-heavy-unit-1", header: "테스트 단원", summary: "테스트용 요약이에요.",
    selfTest: [{ question: "테스트 질문?", answer: "테스트 답" }], checkpoints: [{ text: "테스트 확인" }] }], violations: [] };

/** answer(method, path, body) for mountLiveApp: the heavy term. */
export function heavyData() {
  return (method, path, body) => {
    if (path === "/api/student/connection") return [200, VERIFIED];
    if (path === "/api/student/overview") return [200, { status: "ready", courses: COURSES, updatedAt: "2026-09-30T15:20:00.000Z" }];
    if (path === "/api/student/inbox") return [200, inbox()];
    if (path === "/api/student/calendar") return [200, CALENDAR];
    // one review draft for a course on this timetable (DP04.29: drafts of courses the timetable does not list are not shown)
    if (path === "/api/student/study-drafts") return [200, { cursor: null, drafts: [STUDY_DRAFT] }];
    if (path === "/api/student/course-notices") {
      if (body?.action === "dates") return [200, { cursor: null, sources: INBOX_IDS.filter(id => ORIGINALS[id].courseKey === body.courseKey)
        .map(id => ({ artifactId: id, revisionId: "1", title: ORIGINALS[id].title, kind: ORIGINALS[id].kind, dates: DATES[id] })) }];
      const o = ORIGINALS[body?.artifactId];
      if (o && o.courseKey === body.courseKey) return [200, { title: o.title, body: o.body }];
      return [404, { status: "not_found" }];
    }
    return undefined;
  };
}

/** answer(...) for an empty term: verified, a ready timetable with no courses, nothing collected. */
export function emptyTerm() {
  return (method, path) => {
    if (path === "/api/student/connection") return [200, { ...VERIFIED, collection: { status: "not_started", reason: null } }];
    if (path === "/api/student/overview") return [200, { status: "ready", courses: [], updatedAt: "2026-09-30T15:20:00.000Z" }];
    if (path === "/api/student/inbox") return [200, { roundId: "test-round-1", sequence: 1, baseline: true, cursor: null, courses: [] }];
    if (path === "/api/student/calendar") return [200, { events: [], pending: false, cursor: null, lectureComparisons: { items: [], cursor: null, state: "ready" } }];
    if (path === "/api/student/course-notices") return [200, { cursor: null, sources: [] }];
    return undefined;
  };
}
