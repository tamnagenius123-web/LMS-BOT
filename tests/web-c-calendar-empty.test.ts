// Option C's live 캘린더 (the 1440 E2E's finding #9 on d961b52, and the live-vs-preview pass). While the calendar could
// not show (확인 중 · 비어 있음 · 볼 수 없음) the same reason was printed three times: the 과목 section (core's courses
// reason), the 날짜 후보 section (the state card's title) and the state card itself. A live week with nothing in its time
// grid was a blank 560px; and a long course name spilled out of its 28px filter chip over the chips below it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview, ViewModel } from "../apps/web/src/core/types.js";
import { calendarState, sideNotes, weekEmptyWords } from "../apps/web/src/options/c/calendar-month.js";

const NOW = new Date("2026-09-15T01:00:00Z");
const connection: StudentConnectionView = {
  state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null,
};
const vmOf = (overview: StudentOverview | null, patch: Partial<LiveModelInput> = {}): ViewModel =>
  buildLiveViewModel({ overview, connection, now: NOW, state: liveInitialState(), analyses: new Map(), ...patch });
/** One course; with a schedule it meets on Monday, periods 1-2, with no clock time (no published period table). */
const ready = (schedule: string | null): StudentOverview => ({ status: "ready", updatedAt: null, courses: [
  { id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule, room: null,
    meetings: schedule ? [{ dayOfWeek: "mon", periodText: "1-2교시", room: null, start: null, end: null }] : [] },
] });
const WEEKDAYS = [0, 1, 2, 3, 4], all = () => true;

test("a calendar that cannot show says its reason once: the side column only says what each section holds", () => {
  for (const [label, vm] of [["loading", vmOf(null)], ["empty", vmOf({ status: "ready", updatedAt: null, courses: [] })],
    ["unavailable", vmOf({ status: "awaiting_collection" })]] as const) {
    const st = calendarState(vm);
    assert.equal(st.kind, label);
    const side = sideNotes(vm, st, false), reason = vm.availability.courses.reason;
    for (const said of [st.title, st.body, reason].filter(Boolean)) {
      assert.ok(!side.courses.includes(said) && !side.candidates.includes(said), `${label}: '${said}' stays in the state card only`);
    }
    assert.ok(side.courses && side.candidates, `${label}: each section still says what it will hold`);
  }
});

test("in 플랜 (no state card) the 과목 note keeps core's reason; a calendar that shows has no side notes", () => {
  const empty = vmOf({ status: "ready", updatedAt: null, courses: [] });
  assert.equal(sideNotes(empty, calendarState(empty), true).courses, empty.availability.courses.reason);
  const ok = vmOf(ready("월 1-2"));
  assert.deepEqual(sideNotes(ok, calendarState(ok), false), { courses: "", candidates: "" });
});

test("a live week with an empty time grid says why and what fills it", () => {
  const none = vmOf(ready(null));
  assert.match(weekEmptyWords(none, WEEKDAYS, all) ?? "", /^시간 칸에 놓을 수업이 없어요 · 시간표에 요일·교시가 있는 수업이 여기 놓여요$/);
  const untimed = vmOf(ready("월 1-2"));
  assert.ok(untimed.week.allDay.some(a => a.kind === "class"), "a weekday-and-period class without clock times sits in the 종일 row");
  assert.equal(untimed.week.events.length, 0);
  assert.match(weekEmptyWords(untimed, WEEKDAYS, all) ?? "", /^수업 시각을 아직 몰라 시간 칸이 비어 있어요/);
  assert.match(weekEmptyWords(untimed, [3], all) ?? "", /^시간 칸에 놓을 수업이 없어요/, "a day without that class says so");
  assert.equal(weekEmptyWords({ ...none, source: "preview" }, WEEKDAYS, all), null, "the preview keeps its own week");
});

test("a week whose classes are filtered out points at the filter; a shown class needs no note", () => {
  const base = vmOf(ready(null));
  const ev = { id: "e1", day: 1, courseId: "test-2026-2:TST1001:01", title: "테스트 과목 A", start: 10.5, end: 12, kind: "class" as const } as ViewModel["week"]["events"][number];
  const timed = { ...base, week: { ...base.week, events: [ev] } } as ViewModel;
  assert.equal(weekEmptyWords(timed, WEEKDAYS, all), null);
  assert.match(weekEmptyWords(timed, WEEKDAYS, () => false) ?? "", /과목 필터/);
});

test("the calendar draws the notes and keeps a long course name on its chip's one line", () => {
  const source = readFileSync("apps/web/src/options/c/calendar.ts", "utf8");
  assert.match(source, /title="\$\{esc\(c\.name\)\}"[^`]*<span class="chip-t">\$\{esc\(c\.name\)\}<\/span>/, "the chip's name has its own span and a title");
  assert.doesNotMatch(source, /cand-none">\$\{esc\(st\.title\)\}/, "the 날짜 후보 section no longer repeats the state card's title");
  assert.doesNotMatch(source, /cand-none">\$\{esc\(av\.courses\.reason\)\}/, "the 과목 section goes through sideNotes");
  assert.match(source, /class="wk-empty t-cap"/);
  const css = readFileSync("apps/web/src/options/c/css/calendar.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: string) => { const at = css.indexOf(selector + " {"); assert.ok(at >= 0, selector); return css.slice(at, css.indexOf("}", at)); };
  assert.match(rule(".cal-side .chip-t"), /min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap/);
  assert.match(rule(".cal-side .chip"), /max-width: 100%/);
  const note = rule(".week > .wk-empty");
  assert.match(note, /position: absolute/);
  assert.match(note, /pointer-events: none/, "the grid under the note keeps its own clicks");
  assert.ok(parseFloat(/font-size: ([\d.]+)px/.exec(note)?.[1] ?? "0") >= 12, "readable (the calendar audit's 12px floor)");
});
