// DP04.1: option C's live 오늘 and 과목 word every count and date from the view model. A date candidate read from a
// notice body is never called a deadline; a confirmed (applied) date is shown with its own date; unknown stays unknown.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import type { CourseDate } from "../apps/web/src/live/course-dates.js";
import type { AppliedEvent } from "../apps/web/src/live/applied-calendar.js";
import { courseStateWords, dateWords, inboxCell, studyWords } from "../apps/web/src/options/c/today-words.js";
import { minuteModel } from "../apps/web/src/core/clock-tick.js";

// Tue 2026-09-15 10:00 KST
const NOW = new Date("2026-09-15T01:00:00Z");
const A = "test-2026-2:TST1001:01", B = "test-2026-2:TST1002:01", C = "test-2026-2:TST1003:01";
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: A, name: "테스트 과목 A", schedule: "월 1-2 · 수 3-4", room: "테스트관 101" },
  { id: B, name: "테스트 과목 B", schedule: "화 5-6", room: null },
  { id: C, name: "테스트 과목 C", schedule: null, room: null },
] };
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null, ...patch,
});
const vmOf = (patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview: READY, connection: view(), now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });

const candidate = (date: string | null, status: "resolved" | "unresolved" = "resolved") => ({
  text: date ?? "다음 주", span: { start: 0, end: 4 }, status, basis: "absolute" as const, date, endDate: null, time: null,
  weekday: null, reason: null, flags: [], segmentIndex: null,
});
const row = (courseKey: string, date: string | null): CourseDate => ({ artifactId: "a-" + courseKey + date, revisionId: "1",
  title: "과제 안내", kind: "assignment", courseKey, candidate: candidate(date) });
const event = (courseKey: string, status: AppliedEvent["status"], date: string | null, time: string | null = null): AppliedEvent => ({
  eventKey: `${courseKey}-${date}-${status}`, courseKey, status, date, time, periodStart: null, reason: null,
  source: { artifactId: "src", revisionId: "1" }, candidate: candidate(date) });
const calendar = (events: AppliedEvent[]) => ({ state: "ready" as const, events, cursor: null, pending: false });

test("the date cell says unknown while no date source answered, and never names a deadline", () => {
  const w = dateWords(vmOf());
  assert.equal(w.kind, "unknown");
  assert.equal(w.num, "??");
  assert.doesNotMatch(w.cap + w.line, /마감|연결 전/);
});

test("the date cell looks like loading while candidates are read", () => {
  const w = dateWords(vmOf({ courseDates: { state: "loading" } }));
  assert.equal(w.kind, "loading");
  assert.equal(w.num, "--");
  assert.match(w.cap, /읽는 중/);
});

test("unconfirmed candidates are counted as candidates, never as deadlines", () => {
  const vm = vmOf({ courseDates: { state: "ready", unreadCourses: 0, rows: [row(A, "2026-09-18"), row(A, null), row(B, "2026-10-01")] } });
  const all = dateWords(vm);
  assert.equal(all.kind, "candidates");
  assert.equal(all.num, "03");
  assert.equal(all.cap, "날짜 후보 · 확인 전");
  assert.doesNotMatch(all.cap + all.line, /마감/);
  assert.equal(dateWords(vm, A).line, "후보 2 · 확인 전");
  assert.equal(dateWords(vm, B).line, "후보 1 · 확인 전");
  assert.equal(dateWords(vm, C).kind, "none");
});

test("a confirmed applied date is shown as the next date with its own day; past and proposed events are not", () => {
  const vm = vmOf({
    courseDates: { state: "ready", unreadCourses: 0, rows: [row(A, "2026-09-18")] },
    appliedCalendar: calendar([event(A, "confirmed", "2026-09-10"), event(A, "proposed", "2026-09-16"),
      event(A, "confirmed", "2026-09-18", "23:59"), event(B, "confirmed", "2026-09-30")]),
  });
  const all = dateWords(vm);
  assert.equal(all.kind, "confirmed");
  assert.equal(all.num, "D-3");
  assert.equal(all.cap, "9/18(금) · 확정 날짜");
  assert.equal(dateWords(vm, A).line, "9/18(금) 23:59 · 확정");
  assert.equal(dateWords(vm, B).line, "9/30(수) · 확정");
  assert.equal(dateWords(vm, B).num, "D-15");
  // a cancelled event is not a date
  const cancelled = vmOf({ appliedCalendar: calendar([event(C, "cancelled", "2026-09-20")]) });
  assert.notEqual(dateWords(cancelled, C).kind, "confirmed");
});

test("today's confirmed date reads D-0", () => {
  assert.equal(dateWords(vmOf({ appliedCalendar: calendar([event(A, "confirmed", "2026-09-15")]) })).num, "D-0");
});

test("no candidate in any body is an honest empty, but unread courses keep the answer unknown", () => {
  const none = dateWords(vmOf({ courseDates: { state: "ready", unreadCourses: 0, rows: [] } }));
  assert.equal(none.kind, "none");
  assert.equal(none.num, "00");
  assert.equal(none.cap, "날짜 후보 없음");
  const partial = vmOf({ courseDates: { state: "ready", unreadCourses: 1, rows: [] } });
  assert.equal(dateWords(partial).kind, "unknown");
  assert.equal(dateWords(partial, A).kind, "unknown");
  assert.doesNotMatch(dateWords(partial, A).line, /없음/);
});

test("the inbox cell shows loading as loading and an unread inbox as unknown, never 0", () => {
  assert.equal(inboxCell(vmOf({ connection: null, overview: null })).num, "--");
  assert.equal(inboxCell(vmOf()).num, "??");
});

test("the study pane offers the study page only when a study source answered", () => {
  const off = studyWords(vmOf());
  assert.equal(off.href, null);
  const empty = studyWords(vmOf({ studyDrafts: { drafts: [], cursor: null } }));
  assert.equal(empty.href, "#notes/study");
  assert.match(empty.text, /아직 복습 노트 초안이 없어요/);
});

test("per-course state follows the stored round: collected, source unavailable, school login needed", () => {
  const vm = vmOf({ connection: view({ collection: { status: "blocked", reason: null, result: {
    roundId: "r1", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "round", revisionId: "1" }, status: "partial",
    courses: [{ courseKey: A, status: "collected" }, { courseKey: B, status: "failed", fault: "source_unavailable" },
      { courseKey: C, status: "awaiting-auth", fault: "reauth_required" }] } } }) });
  const [a, b, c] = vm.courses.map(x => courseStateWords(vm, x));
  assert.equal(a!.tone, "ok");
  assert.equal(a!.action, null);
  assert.equal(b!.tone, "fail");
  assert.equal(b!.action?.view, "settings");
  assert.equal(c!.tone, "need");
  assert.match(c!.title, /로그인/);
  assert.equal(c!.action?.view, "settings");
});

// U74: Today follows the clock. A timed confirmed event whose KST time has passed is no longer the next date (no D-0
// for a 10:00 quiz at 15:00); an untimed one stays today's date all day. A minute's rebuild changes the clock parts only.
test("a timed confirmed event that already ended today is not the next date; a later or untimed one today still is", () => {
  const at15 = (events: AppliedEvent[]) => vmOf({ now: new Date("2026-09-15T06:00:00Z"), appliedCalendar: calendar(events) });
  const past = dateWords(at15([event(A, "confirmed", "2026-09-15", "10:00"), event(B, "confirmed", "2026-09-18", "09:00")]));
  assert.equal(past.num, "D-3");
  assert.equal(past.cap, "9/18(금) · 확정 날짜");
  assert.equal(dateWords(at15([event(A, "confirmed", "2026-09-15", "10:00")]), A).kind, "unknown");
  assert.equal(dateWords(at15([event(A, "confirmed", "2026-09-15", "16:30")])).num, "D-0");
  assert.equal(dateWords(at15([event(A, "confirmed", "2026-09-15", "15:00")])).num, "D-0", "15:00 at 15:00 has not passed yet");
  assert.equal(dateWords(at15([event(A, "confirmed", "2026-09-15")])).num, "D-0", "an untimed date is today's all day");
});

test("a minute's rebuild gives the new clock and keeps every unchanged part as the same object", () => {
  const base = { appliedCalendar: calendar([event(A, "confirmed", "2026-09-18")]) };
  const before = vmOf(base);
  assert.equal(minuteModel(before, vmOf(base)), before, "the same minute changes nothing");
  const later = minuteModel(before, vmOf({ ...base, now: new Date("2026-09-15T03:00:00Z") }));
  assert.notEqual(later, before);
  assert.equal(later.clock.stamp, "9/15(화) 12:00 KST");
  assert.equal(later.appliedCalendar, before.appliedCalendar, "the date page is the same object, so its elements do not redraw");
  assert.equal(later.availability, before.availability);
});
