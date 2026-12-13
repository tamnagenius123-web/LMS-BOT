// U52 (F4-R2): a class is marked 휴강 on its calendar occurrence only from the notice BODY: the notice's stored
// classification carries a class-cancellation span quoted from the body, and the body names exactly one date that is a
// meeting day of the course (U29.2). Anything less is a 확인 전 candidate the student confirms, never a mark. A title
// that says 휴강 decides nothing. U52.1: the judgement reads every STORED notice (the course-dates read, with each
// notice's cancellation span), not the latest round's inbox, so a later round with no new items keeps the mark.
// Synthetic notices and courses only.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { judgeCancellations } from "../apps/web/src/live/class-cancellations.js";
import type { CourseCancellation, CourseDate } from "../apps/web/src/live/course-dates.js";
import type { StudentInboxRead } from "../apps/web/src/student-inbox.js";
import type { DateCandidate } from "../packages/contracts/src/digest.js";
import { SOONGSIL_PERIOD_TABLE } from "../packages/contracts/src/timetable.js";

if (SOONGSIL_PERIOD_TABLE.status !== "published") throw new Error("U52 needs the published Soongsil table");
const REF = { status: "published" as const, version: SOONGSIL_PERIOD_TABLE.version, source: SOONGSIL_PERIOD_TABLE.source };
const P3 = SOONGSIL_PERIOD_TABLE.entries[2]!;
const A = "2099-1/FIX-A/01", B = "2099-1/FIX-B/01", C = "2099-1/FIX-C/01";
const OVERVIEW: Extract<StudentOverview, { status: "ready" }> = { status: "ready", updatedAt: null, periodTable: REF, courses: [
  { id: A, name: "합성 과목 가", schedule: P3.periodText, room: "R-1",
    meetings: [{ dayOfWeek: "tue", periodText: P3.periodText, room: "R-1", start: P3.start, end: P3.end }] },
  { id: B, name: "합성 과목 나", schedule: "3-4", room: null, meetings: [{ dayOfWeek: "wed", periodText: "3-4", room: null, start: null, end: null }] },
  { id: C, name: "합성 과목 다", schedule: null, room: null, meetings: [] },
] };

const span = (body: string, text: string) => { const start = body.indexOf(text); assert.ok(start >= 0, text); return { start, end: start + text.length, text }; };
type Notice = { course: string; id: string; title: string; body: string; cancel: string | null; dates: string[] };
const NOTICES: Notice[] = [
  // a body that cancels one stated meeting day → a mark on that occurrence (Tue 2026-09-15)
  { course: A, id: "a-cancel", title: "안내", body: "9월 15일 수업은 휴강합니다. 보강은 추후 공지합니다.", cancel: "수업은 휴강합니다", dates: ["2026-09-15"] },
  // a title that says 휴강 but a body that does not cancel (no class-cancellation label) → nothing
  { course: A, id: "a-title", title: "휴강? 본문 확인", body: "이번 주 수업은 정상 진행합니다. 9월 15일 실습은 합니다.", cancel: null, dates: ["2026-09-15"] },
  // a cancellation naming two dates → 확인 전 candidate
  { course: B, id: "b-two", title: "공지", body: "9월 16일 또는 9월 23일 중 하루 휴강합니다.", cancel: "하루 휴강합니다", dates: ["2026-09-16", "2026-09-23"] },
  // a cancellation for a course with no timetable meeting → 확인 전 candidate
  { course: C, id: "c-none", title: "공지", body: "9월 17일 휴강입니다.", cancel: "휴강입니다", dates: ["2026-09-17"] },
];
const candidate = (body: string, date: string): DateCandidate => {
  const text = `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;
  return { text, span: span(body, text), status: "resolved", basis: "inferred", date, endDate: null, time: null, weekday: null,
    reason: null, flags: [], segmentIndex: null };
};
const inbox: StudentInboxRead = { kind: "ready", value: { roundId: "round-1", baseline: true, cursor: null,
  courses: [A, B, C].map(courseKey => ({ courseKey, state: "known" as const, items: NOTICES.filter(n => n.course === courseKey).map(n => ({
    kind: "notice" as const, artifactId: n.id, revisionId: n.id + "-r1", title: n.title, modifiedAt: "2026-09-14T00:00:00Z",
    classification: n.cancel ? { categories: [{ kind: "class-cancellation" as const, evidence: span(n.body, n.cancel) }],
      urgency: { level: "unspecified" as const, evidence: [] } } : { categories: [{ kind: "general" as const, evidence: span(n.body, n.body.split(".")[0]!) }],
      urgency: { level: "unspecified" as const, evidence: [] } } })) })) } } as never;
const rows: CourseDate[] = NOTICES.flatMap(n => n.dates.map(d => ({ courseKey: n.course, artifactId: n.id, revisionId: n.id + "-r1",
  title: n.title, kind: "notice" as const, candidate: candidate(n.body, d) })));
// The read's cancellation spans: only notices whose stored classification is class-cancellation (the server sends no other)
const cancellations: CourseCancellation[] = NOTICES.filter(n => n.cancel).map(n => ({ courseKey: n.course, artifactId: n.id,
  revisionId: n.id + "-r1", title: n.title, evidence: span(n.body, n.cancel!) }));
const view: StudentConnectionView = { state: "connected", loginId: "synthetic-student-a", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null };
const live = (patch: Record<string, unknown> = {}): ViewModel => buildLiveViewModel({ overview: OVERVIEW, connection: view,
  now: new Date("2026-09-15T09:00:00+09:00"), state: liveInitialState(), analyses: new Map(), inbox,
  courseDates: { state: "ready", rows, unreadCourses: 0, cancellations }, ...patch } as never);

test("the judgement marks only a body-cancelled single meeting date; everything else is a 확인 전 candidate", () => {
  const vm = live();
  const meetings = new Map(vm.courses.map(c => [c.id, c.meetings]));
  const j = judgeCancellations(cancellations, rows, meetings);
  assert.deepEqual(j.marks.map(m => [m.courseId, m.date, m.evidence.text, m.dateText]), [[A, "2026-09-15", "수업은 휴강합니다", "9월 15일"]]);
  assert.deepEqual(j.candidates.map(c => [c.courseId, c.reason, c.dates.map(d => d.date)]), [
    [B, "본문에 날짜가 하나로 정해져 있지 않아요", ["2026-09-16", "2026-09-23"]],
    [C, "이 과목은 시간표에 수업 요일이 없어요", []],
  ]);
});

test("the week and today show the cancelled occurrence, with the timetable class still visible and the span cited", () => {
  const vm = live();
  const tue = vm.week.events.filter(e => e.courseId === A);
  assert.deepEqual(tue.map(e => [e.day, e.start, e.end, e.state, e.cancelled]), [[1, 10.5, 11.75, "cancelled", true]]);
  const src = vm.sources[tue[0]!.sourceId!]!;
  assert.equal(src.body, "수업은 휴강합니다");
  assert.deepEqual(src.highlight, { start: 0, end: "수업은 휴강합니다".length });
  assert.equal(src.readRef?.artifactId, "a-cancel", "본문 확인 opens the original notice");
  assert.deepEqual(vm.classes.map(c => [c.courseId, c.state, c.sourceId]), [[A, "cancelled", tue[0]!.sourceId]]);
  assert.match(vm.availability.calendar.reason, /휴강 1건 · 공지 본문 기준/);
});

test("확인 전 candidates are listed for the student; confirming one marks its occurrence", () => {
  const vm = live();
  assert.deepEqual(vm.candidates.map(c => [c.courseId, c.kind, c.options.map(o => [o.label, o.day]), c.confirmed]), [
    [B, "휴강", [["9/16(수)", 2], ["9/23(수)", null]], null], [C, "휴강", [], null]]);
  assert.match(vm.candidates[0]!.title, /합성 과목 나 · 휴강 확인 전/);
  assert.match(vm.candidates[0]!.why, /본문에 날짜가 하나로 정해져 있지 않아요 · “하루 휴강합니다”/);
  assert.equal(vm.week.allDay.find(a => a.courseId === B)?.text, "합성 과목 나 3-4", "no mark before the student confirms");
  const state = { ...liveInitialState(), candidates: { [vm.candidates[0]!.id]: { day: 2, label: "9/16(수)" } } };
  const after = live({ state });
  const chip = after.week.allDay.find(a => a.courseId === B)!;
  assert.equal(chip.text, "휴강 · 합성 과목 나 3-4");
  assert.match(chip.note ?? "", /내가 확정/);
});

test("without a read of the notice dates nothing is judged, and a title alone never marks", () => {
  const unread = live({ courseDates: { state: "loading" } });
  assert.ok(unread.week.events.every(e => e.state === "class"));
  assert.deepEqual(unread.candidates, []);
  const titleOnly = live({ courseDates: { state: "ready", rows: rows.filter(r => r.artifactId === "a-title"), unreadCourses: 0, cancellations: [] } });
  assert.ok(titleOnly.week.events.every(e => e.state === "class"), "the 휴강? title with a normal body marks nothing");
});

test("U52.1: round 2 brings no new items, and the class cancelled in round 1 is still 휴강", () => {
  const round2: StudentInboxRead = { kind: "ready", value: { roundId: "round-2", sequence: 2, baseline: false, cursor: null,
    courses: [A, B, C].map(courseKey => ({ courseKey, state: "known" as const, items: [] })) } } as never;
  const vm = live({ inbox: round2 });
  assert.deepEqual(vm.inbox, [], "the latest round lists nothing new");
  const a = vm.week.events.find(e => e.courseId === A)!;
  assert.deepEqual([a.state, vm.sources[a.sourceId!]?.body], ["cancelled", "수업은 휴강합니다"]);
  assert.equal(vm.sources[a.sourceId!]?.readRef?.artifactId, "a-cancel", "본문 확인 opens the stored notice");
  // a later revision that withdraws the cancellation is no longer in the read's cancellation spans: un-marked
  const withdrawn = live({ inbox: round2, courseDates: { state: "ready", rows, unreadCourses: 0, cancellations: cancellations.filter(c => c.courseKey !== A) } });
  assert.equal(withdrawn.week.events.find(e => e.courseId === A)!.state, "class");
});

test("U52.1: an inbox read that labels a cancellation the date read has not carried re-reads the dates once", async t => {
  const { createLiveSource } = await import("../apps/web/src/live/source.js");
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  // the first date read races the inbox's classification and misses the span; the next one carries it
  const reads: number[] = [];
  const readDates = async () => { reads.push(reads.length); return reads.length === 1
    ? { rows, unreadCourses: 0, cancellations: [] } : { rows, unreadCourses: 0, cancellations }; };
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view }), readDates,
    async () => ({ status: "unavailable" }) as never, undefined, async () => inbox);
  source.overview(OVERVIEW);
  await source.load();
  for (let i = 0; i < 20 && reads.length < 2; i++) await new Promise(r => setTimeout(r, 5));
  await new Promise(r => setTimeout(r, 5));
  const dates = source.snapshot().courseDates;
  assert.equal(reads.length, 2, "one re-read, not a loop");
  assert.equal(dates?.state, "ready");
  assert.deepEqual(dates?.state === "ready" ? dates.cancellations?.map(c => c.artifactId) : [], ["a-cancel", "b-two", "c-none"]);
  await source.load();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(reads.length, 2, "the cancellations the inbox labelled are now carried: no further re-read");
});
