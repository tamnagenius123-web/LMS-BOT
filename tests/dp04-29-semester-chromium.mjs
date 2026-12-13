// DP04.29: option C across the semester's edges, in Chromium at 1440 and 390 on the synthetic full live scenario.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/dp04-29-semester-chromium.mjs
//
// Each width checks:
//   named     with a ready timetable, 과목 · 캘린더 · 오늘 name the term the server reported (2026학년도 2학기)
//   empty     collected, but the school listed no course: says so for the term, true for a vacation and for the days
//             before the LMS lists courses; never "아직 수집" (it was collected) and no deadline counted
//   awaiting  nothing stored yet: says it is not collected, and names no semester it does not know
//   add/drop  after the next collection (다시 수집), a course added at add/drop appears and a dropped course leaves
//             today, 과목, 캘린더 and ⌘K, its deadline no longer counted; no page reload; nothing deleted
// Synthetic data only (test-* ids, 2026-2 keys); no paid call; nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES, LONG_TITLE, SCENARIOS } from "../apps/web/scripts/check-scenarios.mjs";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://semester.invalid", NOW = new Date("2026-09-15T01:17:00Z");
const TERM = { id: "2026-2", label: "2026학년도 2학기" };
const [A, B, C] = FULL_COURSES, D = { id: "2026-2/TST1004/01", name: "테스트 과목 D", schedule: "금 1-2", room: null };
const ready = courses => [200, { status: "ready", courses, updatedAt: "2026-09-15T00:40:00.000Z", term: TERM }];
let overview = ready(FULL_COURSES);
// The real inbox is scoped server-side to the current timetable (gateway student-inbox readScope), so the fixture's
// inbox answers only for the courses the overview lists.
const fixtureApi = SCENARIOS.full.make().api;
const answer = (method, path, body, query) => {
  if (path === "/api/student/overview") return overview;
  if (path === "/api/student/inbox") {
    const [status, value] = fixtureApi(method, path, body, query), ids = new Set(overview[1].courses?.map(c => c.id) ?? []);
    return [status, { ...value, courses: value.courses.filter(c => ids.has(c.courseKey)),
      ...(value.lectureComparisons ? { lectureComparisons: { ...value.lectureComparisons, items: value.lectureComparisons.items.filter(r => ids.has(r.courseKey)) } } : {}) }];
  }
  if (path === "/api/student/collect" && method === "POST") return SCENARIOS.full.connection;
  return undefined;
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const rows = [];
const around = (t, needle) => { const i = t.indexOf(needle); return i < 0 ? t.slice(0, 300) : t.slice(Math.max(0, i - 150), i + 150); };
const check = (name, ok, detail = "") => { rows.push({ name, ok }); if (!ok) console.log(`FAIL ${name}${detail ? "  — " + String(detail).replace(/\n/g, " ⏎ ").slice(0, 320) : ""}`); };
const text = (p, sel = "body") => p.evaluate(s => document.querySelector(s)?.innerText ?? "", sel);
const go = async (p, hash) => { await p.evaluate(h => { location.hash = h; }, hash); await p.waitForTimeout(700); };

async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const net = await mountLiveApp(context, { html, origin, answer });
  const p = await context.newPage();
  await p.clock.setFixedTime(NOW);
  await p.goto(`${origin}/?onboarding=0#today`);
  await p.waitForTimeout(1500);
  // a full reload would drop this marker; hash navigation keeps it
  await p.evaluate(() => { window.__dp0429 = "same-page"; });
  return { context, net, p, same: () => p.evaluate(() => window.__dp0429 === "same-page") };
}

for (const width of [1440, 390]) {
  // ---- named ----
  overview = ready(FULL_COURSES);
  let s = await open(width);
  try {
    const { p } = s;
    check(`named-today-${width}`, (await text(p, "#v-today")).includes(TERM.label), around(await text(p, "#v-today"), "시간표"));
    await go(p, "#courses");
    check(`named-courses-${width}`, (await text(p, "#v-courses")).includes(TERM.label), await text(p, "#v-courses"));
    await go(p, "#calendar");
    // the applied calendar is read when 캘린더 opens: wait for its answer, not a fixed time
    for (let i = 0; i < 25 && !/D-\d+ · 2026-/.test(await text(p, "#v-calendar")); i++) await p.waitForTimeout(200);
    const cal = await text(p, "#v-calendar");
    check(`named-calendar-${width}`, cal.includes(TERM.label), cal);
    // the filter keeps a current course's applied event: the calendar's course keys and the overview's ids match
    check(`current-event-kept-${width}`, /D-2 · 테스트 과목 A · 2026-09-17/.test(cal), cal.slice(cal.indexOf("적용된 일정"), cal.indexOf("적용된 일정") + 300));
  } finally { await s.context.close(); }

  // ---- empty: collected, no course listed for the term ----
  overview = ready([]);
  s = await open(width);
  try {
    const { p } = s;
    for (const view of ["today", "courses", "calendar"]) {
      await go(p, "#" + view);
      const t = await text(p, "#v-" + view);
      check(`empty-${view}-${width}`, t.includes(`${TERM.label} 시간표에 과목이 없어요`) && /방학이거나/.test(t) && !/아직 수집된 시간표/.test(t), around(t, "시간표"));
    }
    check(`empty-no-deadline-${width}`, !/D-\d/.test(await text(p)) && !(await text(p)).includes(LONG_TITLE));
  } finally { await s.context.close(); }

  // ---- awaiting collection: no semester is claimed ----
  overview = [200, { status: "awaiting_collection", courses: [], updatedAt: null }];
  s = await open(width);
  try {
    const { p } = s;
    await go(p, "#courses");
    const t = await text(p, "#v-courses");
    check(`awaiting-${width}`, /아직 저장된 시간표가 없어요/.test(t) && !/\d{4}학년도/.test(t), t);
  } finally { await s.context.close(); }

  // ---- add/drop: A (with the dated assignment) is dropped, D is added, after the next collection ----
  overview = ready([A, B, C]);
  s = await open(width);
  try {
    const { p, net } = s;
    check(`before-drop-${width}`, (await text(p, "#v-today")).includes(A.name));
    overview = ready([B, C, D]);
    await go(p, "#settings");
    const again = p.locator("#live-connection").getByRole("button", { name: "다시 수집", exact: true });
    check(`collect-button-${width}`, await again.count() === 1);
    if (await again.count() === 1) { await again.click(); await p.waitForTimeout(1500); }
    for (const view of ["today", "courses", "calendar"]) {
      await go(p, "#" + view);
      const t = await text(p, "#v-" + view);
      check(`dropped-gone-${view}-${width}`, !t.includes(A.name), around(t, A.name));
      if (view !== "calendar") check(`added-shown-${view}-${width}`, t.includes(D.name), t);
    }
    const all = await text(p);
    check(`dropped-deadline-${width}`, !all.includes(LONG_TITLE) && !/9월 22일/.test(all), around(all, all.includes(LONG_TITLE) ? LONG_TITLE : "9월 22일"));
    await p.keyboard.press("Control+k");
    await p.locator("#c-cmdk-q").fill("테스트 과목");
    await p.waitForTimeout(300);
    const pal = await text(p, "#c-cmdk-list");
    check(`dropped-gone-palette-${width}`, !pal.includes(A.name), around(pal, A.name));
    await p.keyboard.press("Escape");
    check(`no-reload-${width}`, await s.same());
    check(`nothing-deleted-${width}`, !net.calls.some(c => /^DELETE |delete|remove|purge/i.test(c)), net.calls.filter(c => /DELETE|delete/i.test(c)).join(", "));
  } finally { await s.context.close(); }
}
await browser.close();
const failed = rows.filter(r => !r.ok);
console.log(`${rows.length - failed.length}/${rows.length} semester checks passed`);
assert.equal(failed.length, 0);
