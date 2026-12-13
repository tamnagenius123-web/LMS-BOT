// U29.2: the live view model reads the overview's structured meetings (dayOfWeek, periodText, room, start, end) and
// the period table it names. Clock times come only from a published table; a meeting without them keeps the weekday
// and period wording. Adjacent periods merge into one block only where the named table says they are consecutive.
// Synthetic courses only; the period labels are the school grid's own wording (SOONGSIL_PERIOD_TABLE).
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { loadStudentOverview } from "../apps/web/src/student-live.js";
import { SOONGSIL_PERIOD_TABLE } from "../packages/contracts/src/timetable.js";

if (SOONGSIL_PERIOD_TABLE.status !== "published") throw new Error("U29.2 needs the published Soongsil table");
const REF = { status: "published" as const, version: SOONGSIL_PERIOD_TABLE.version, source: SOONGSIL_PERIOD_TABLE.source };
const P = (n: number) => SOONGSIL_PERIOD_TABLE.entries[n - 1]!;
const at = (day: "mon" | "tue" | "wed" | "thu", n: number, room: string | null = null) =>
  ({ dayOfWeek: day, periodText: P(n).periodText, room, start: P(n).start, end: P(n).end });
const untimed = (day: "mon" | "tue" | "wed" | "thu", periodText: string) => ({ dayOfWeek: day, periodText, room: null, start: null, end: null });
const join = (ms: ReadonlyArray<{ dayOfWeek: string; periodText: string }>) => ms.map(m => m.periodText).join(" · ");

const A = [at("tue", 3, "R-101"), at("tue", 4, "R-101"), at("thu", 3, "R-101")];
const B = [untimed("mon", "3-4")];
const C = [at("wed", 9)];
const D = [at("tue", 1), at("tue", 3)];
const TIMED: Extract<StudentOverview, { status: "ready" }> = { status: "ready", updatedAt: null, periodTable: REF, courses: [
  { id: "fixture-a", name: "합성 과목 가", schedule: join(A), room: "R-101", meetings: A },
  { id: "fixture-b", name: "합성 과목 나", schedule: "월 3-4", room: null, meetings: B },
  { id: "fixture-c", name: "합성 과목 다", schedule: join(C), room: null, meetings: C },
  { id: "fixture-d", name: "합성 과목 라", schedule: join(D), room: null, meetings: D },
] };
const view: StudentConnectionView = { state: "connected", loginId: "synthetic-student-a", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null };
// Tue 2026-09-15 KST, at the given time.
const live = (overview: StudentOverview, hhmm = "10:00"): ViewModel => buildLiveViewModel({ overview, connection: view,
  now: new Date(`2026-09-15T${hhmm}:00+09:00`), state: liveInitialState(), analyses: new Map() });

test("today's timed classes sit at their clock times; consecutive periods of one course are one block", () => {
  const vm = live(TIMED);
  assert.deepEqual(vm.classes.map(c => [c.courseId, c.start, c.end]),
    [["fixture-d", 8, 8 + 50 / 60], ["fixture-a", 10.5, 13.25], ["fixture-d", 10.5, 11.75]]);
  const a = vm.classes.find(c => c.courseId === "fixture-a")!;
  assert.equal(a.title, "합성 과목 가");
  assert.match(a.note, /^10:30–13:15 · R-101/);
  assert.ok(vm.classes.every(c => c.state === "normal" && c.sourceId === null));
  assert.equal(vm.availability.classes.state, "ok");
  assert.match(vm.availability.classes.reason, /u-Saint 시간표 기준 · 2026-12-13/);
});

test("the week grid places every timed meeting in its slot; untimed meetings stay weekday chips", () => {
  const vm = live(TIMED);
  assert.deepEqual(vm.week.events.map(e => [e.day, e.courseId, e.start, e.end, e.kind, e.state]), [
    [1, "fixture-d", 8, 8 + 50 / 60, "class", "class"], [1, "fixture-a", 10.5, 13.25, "class", "class"],
    [1, "fixture-d", 10.5, 11.75, "class", "class"], [2, "fixture-c", 19.5, 20.75, "class", "class"],
    [3, "fixture-a", 10.5, 11.75, "class", "class"]]);
  assert.deepEqual(vm.week.allDay.filter(x => x.kind === "class").map(x => [x.day, x.courseId, x.text]), [[0, "fixture-b", "합성 과목 나 3-4"]]);
  assert.match(vm.availability.calendar.reason, /u-Saint 시간표 기준 · 2026-12-13/);
});

test("the course list names the next class with its clock time, past today's ended ones", () => {
  assert.deepEqual(live(TIMED).courses.map(c => c.next), ["오늘 10:30", "월 3-4", "수 19:30", "오늘 10:30"]);
  assert.deepEqual(live(TIMED, "14:00").courses.map(c => c.next), ["목 10:30", "월 3-4", "수 19:30", "화 08:00"]);
  assert.deepEqual(live(TIMED).courses[0]!.meetings[0], { day: 1, dow: "화", period: P(3).periodText, room: "R-101", start: "10:30", end: "11:45" });
});

test("without a published table, or with a table the web does not hold, nothing is invented or merged", () => {
  const unspecified = live({ ...TIMED, periodTable: { status: "unspecified", version: "ssu-periods/unspecified-1", source: null },
    courses: TIMED.courses.map(c => ({ ...c, meetings: c.meetings!.map(m => ({ ...m, start: null, end: null })) })) });
  assert.equal(unspecified.availability.classes.state, "unavailable");
  assert.match(unspecified.availability.classes.reason, /교시 시각이 아직 없어요/);
  assert.deepEqual([unspecified.classes, unspecified.week.events], [[], []]);
  assert.ok(unspecified.week.allDay.every(a => !/\d{1,2}:\d{2}–/.test(a.text)));
  assert.equal(unspecified.courses[0]!.next, `오늘 ${P(3).periodText}`);
  const other = live({ ...TIMED, periodTable: { ...REF, version: "fixture-periods/other" } });
  assert.deepEqual(other.classes.filter(c => c.courseId === "fixture-a").map(c => [c.start, c.end]), [[10.5, 11.75], [12, 13.25]],
    "an unknown table version cannot say two periods are consecutive");
});

test("the overview read keeps typed meetings and the period table, and refuses malformed ones", async () => {
  const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
  const read = await loadStudentOverview(reply(TIMED));
  assert.equal(read.status, "ready");
  assert.deepEqual(read, TIMED);
  for (const bad of [{ ...A[0], start: "10시" }, { ...A[0], dayOfWeek: "월" }, { ...A[0], periodText: 3 }, { ...A[0], end: null }])
    assert.equal((await loadStudentOverview(reply({ ...TIMED, courses: [{ ...TIMED.courses[0], meetings: [bad] }] }))).status, "unavailable", JSON.stringify(bad));
  assert.equal((await loadStudentOverview(reply({ ...TIMED, periodTable: { status: "published" } }))).status, "unavailable");
});
