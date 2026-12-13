import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { calendarState, monthGrid, monthItems, nextTab, proposalWord, stepCell } from "../apps/web/src/options/c/calendar-month.js";
import { buildViewModel } from "../apps/web/src/core/model.js";
import { demoFixtures as DEMO } from "../apps/web/src/core/fixtures.js";
import { initialState } from "../apps/web/src/core/actions.js";
import type { Availability, CourseView, ViewModel } from "../apps/web/src/core/types.js";

const vmOf = (state = initialState(DEMO)): ViewModel => buildViewModel({ fixtures: DEMO, state, analyses: new Map(), readback: null });
const preview = (): ViewModel => vmOf();

test("month grid starts on Monday, pads both ends and marks today and its week", () => {
  const g = monthGrid("2026-09-15");
  assert.equal(g.title, "2026년 9월");
  assert.equal(g.cells.length % 7, 0);
  // 2026-09-01 is a Tuesday: one leading day from August (31).
  assert.deepEqual(g.cells.slice(0, 2).map(c => [c.iso, c.out]), [["2026-08-31", true], ["2026-09-01", false]]);
  const today = g.cells.filter(c => c.today);
  assert.deepEqual(today.map(c => c.iso), ["2026-09-15"]);
  assert.deepEqual(g.cells.filter(c => c.week).map(c => c.n), [14, 15, 16, 17, 18, 19, 20]);
  assert.equal(g.cells.at(-1)!.iso, "2026-10-04");
  assert.ok(g.cells.filter(c => !c.out).length === 30);
  // A month that starts on Monday has no leading padding.
  assert.equal(monthGrid("2027-02-10").cells[0]!.iso, "2027-02-01");
});

test("preview month items agree with the week: same pins on the same dates, candidates never as deadlines", () => {
  const vm = preview(), items = monthItems(vm, "2026-11-30");
  const on = (iso: string) => items.filter(i => i.iso === iso);
  // The week's 12/4 milestone (퀴즈 3) appears once, as a deadline, not twice from vm.deadlines.
  assert.equal(on("2026-12-04").filter(i => i.kind === "deadline").length, 1);
  // The 영상에서만 candidate options are candidates on both of their days, including 12/11 outside the shown week.
  const cands = items.filter(i => i.kind === "candidate");
  assert.deepEqual(cands.map(i => i.iso).sort(), ["2026-12-04", "2026-12-11"]);
  assert.ok(cands.every(i => i.word.includes("후보")));
  assert.ok(!cands.some(i => i.word.includes("마감")));
  // Deadlines outside the week come from vm.deadlines; the 영상에서만 pin keeps its own kind.
  assert.ok(on("2026-12-10").some(i => i.kind === "deadline"));
  assert.ok(on("2026-12-02").some(i => i.kind === "video"));
  assert.ok(on("2026-12-01").some(i => i.kind === "changed"));
  // Every item that came from a source keeps it.
  assert.ok(items.filter(i => i.kind !== "deadline").every(i => i.sourceId || i.kind === "material"));
});

test("a confirmed candidate becomes the student's date, not a school deadline", () => {
  const s = initialState(DEMO);
  const vm = vmOf({ ...s, candidates: { c1: { day: 4, label: "12/4(금)" } } });
  const items = monthItems(vm, "2026-11-30");
  const mine = items.filter(i => i.kind === "confirmed");
  assert.deepEqual(mine.map(i => i.iso), ["2026-12-04"]);
  assert.ok(mine[0]!.word.includes("내가 확정"));
  assert.equal(items.filter(i => i.kind === "candidate").length, 0);
});

const live = (over: Partial<Record<"courses" | "calendar" | "deadlines", Availability>>, courses: Partial<CourseView>[] = [], extra: Partial<ViewModel> = {}): ViewModel => {
  const vm = preview();
  return { ...vm, source: "live", courses: courses as CourseView[], ...extra,
    availability: { ...vm.availability, courses: { state: "ok", reason: "" }, calendar: { state: "ok", reason: "" },
      deadlines: { state: "ok", reason: "" }, ...over } };
};

test("calendar state tells loading, unavailable, empty, partial and ok apart and says what to do", () => {
  assert.equal(calendarState(preview()).kind, "ok");
  const loading = calendarState(live({ courses: { state: "loading", reason: "시간표를 확인하고 있어요" } }));
  assert.equal(loading.kind, "loading");
  assert.equal(loading.action, null);
  const signedOut = calendarState(live({ courses: { state: "unavailable", reason: "학생 계정을 연결하기 전이에요" } }));
  assert.equal(signedOut.kind, "unavailable");
  assert.ok(signedOut.action && signedOut.action.href === "#settings");
  assert.match(signedOut.title, /볼 수 없/);
  const empty = calendarState(live({ courses: { state: "empty", reason: "아직 수집된 시간표가 없어요" } }));
  assert.equal(empty.kind, "empty");
  const partial = calendarState(live({}, [
    { id: "a", name: "A", status: "collected" }, { id: "b", name: "B", status: "failed" }, { id: "c", name: "C", status: "awaiting-auth" }]));
  assert.equal(partial.kind, "partial");
  assert.match(partial.body, /B/);
  assert.match(partial.body, /C/);
  assert.match(partial.title, /일부/);
  assert.ok(partial.action, "a partial calendar names the next step");
  const unread = calendarState(live({}, [{ id: "a", name: "A", status: "collected" }],
    { courseDates: { state: "ready", rows: [], unreadCourses: 1 } }));
  assert.equal(unread.kind, "partial");
  const ok = calendarState(live({}, [{ id: "a", name: "A", status: "collected" }]));
  assert.equal(ok.kind, "ok");
  // Distinct words: no two states share a title.
  const titles = [loading, signedOut, empty, partial].map(s => s.title);
  assert.equal(new Set(titles).size, titles.length);
});

test("proposal count reads for zero, one, many and unknown", () => {
  assert.equal(proposalWord(0, true), "최근 제안 작업이 없어요");
  assert.equal(proposalWord(1, true), "최근 제안 작업 1건");
  assert.equal(proposalWord(4, true), "최근 제안 작업 4건");
  assert.equal(proposalWord(0, false), "제안 작업은 아직 모름");
});

test("tabs and month cells move with arrows, Home and End", () => {
  assert.equal(nextTab("ArrowRight", 0, 4), 1);
  assert.equal(nextTab("ArrowRight", 3, 4), 0);
  assert.equal(nextTab("ArrowLeft", 0, 4), 3);
  assert.equal(nextTab("Home", 2, 4), 0);
  assert.equal(nextTab("End", 1, 4), 3);
  assert.equal(nextTab("Enter", 1, 4), null);
  assert.equal(stepCell("ArrowDown", 3, 35), 10);
  assert.equal(stepCell("ArrowUp", 3, 35), 3);
  assert.equal(stepCell("ArrowRight", 34, 35), 34);
  assert.equal(stepCell("Home", 10, 35), 7);
  assert.equal(stepCell("End", 10, 35), 13);
  assert.equal(stepCell("x", 10, 35), null);
});

test("the calendar stylesheet styles the live elements through their hooks, without !important", () => {
  const css = readFileSync(new URL("../apps/web/src/options/c/css/calendar.css", import.meta.url), "utf8");
  assert.equal(css.match(/!important/g)?.length ?? 0, 0);
  for (const hook of ['.lms-ac-event[data-status="proposed"]', '.lms-ac-event[data-status="cancelled"]', ".lms-cd-open", ".lms-lecture-candidate__line"])
    assert.ok(css.includes(hook), hook);
});
