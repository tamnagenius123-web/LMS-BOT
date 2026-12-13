// Offline browser check of option C's calendar views over the built student app (run after `node apps/web/build.mjs`):
// day, week and month at 1440, 390 and 360 in the preview story and over a mocked live account, keyboard-only.
//   node --import tsx tests/c-calendar-views-chromium.mjs [screenshot-dir]
// - the view tabs are a tablist: one tab stop, ←/→/Home/End move and select, aria-selected/tabindex follow, the panel
//   names its tab, and the chosen view comes back on a plain '#calendar' later in the session
// - the month is a grid with one tab stop: arrows move the selected day, the agenda below follows, Enter on a day of
//   the shown week opens it in the day view
// - week, day and month show the same live date candidate on the same day, always as '◇ 후보 · 확인 전'
// - no horizontal scroll and no visible Hangul under 12px at any width
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const shots = process.argv[2];
if (shots) await mkdir(shots, { recursive: true });
const origin = "https://c-calendar.invalid";
const NOW = new Date("2026-09-15T01:17:00Z"); // Tue 10:17 KST
const COURSES = [
  { id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule: "월 1-2 · 수 3-4", room: null },
  { id: "test-2026-2:TST1002:01", name: "테스트 과목 B", schedule: "화 5-6", room: null },
];
const BODY = "과제 안내: 9월 18일까지 보고서를 올려 주세요.";
const DATE = { text: "9월 18일", span: { start: BODY.indexOf("9월 18일"), end: BODY.indexOf("9월 18일") + 6 }, status: "resolved", basis: "absolute",
  date: "2026-09-18", endDate: null, time: null, weekday: null, reason: null, flags: [], segmentIndex: null };

/** Applied events in all three statuses (their own sources, so no course-date row is folded into them). */
const applied = (n, status, date) => {
  const text = `9월 ${Number(date.slice(8))}일`, body = `안내: ${text} 실습`;
  return { eventKey: "ev-" + n, courseKey: COURSES[1].id, status, date, time: null, periodStart: null, reason: null,
    source: { artifactId: "art-ev-" + n, revisionId: "rev-1" },
    candidate: { ...DATE, text, span: { start: body.indexOf(text), end: body.indexOf(text) + text.length }, date } };
};
const APPLIED = [applied(1, "confirmed", "2026-09-16"), applied(2, "proposed", "2026-09-17"), applied(3, "cancelled", "2026-09-21")];

async function live(page) {
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "test-student", credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: COURSES, updatedAt: null } });
    if (url.pathname === "/api/student/course-notices") {
      const cmd = JSON.parse(route.request().postData() ?? "{}");
      if (cmd.action === "dates") return route.fulfill({ json: { cursor: null, sources: cmd.courseKey === COURSES[0].id
        ? [{ artifactId: "art-1", revisionId: "rev-1", title: "보고서 과제", kind: "assignment", dates: [DATE] }] : [] } });
      if (cmd.action === "date-source") return route.fulfill({ json: { title: "보고서 과제", body: BODY } });
    }
    if (url.pathname === "/api/student/calendar") return route.fulfill({ json: { events: APPLIED, pending: false, cursor: null } });
    return route.fulfill({ status: 503, json: { status: "unavailable" } });
  });
}

/** Visible Hangul under 12px (computed size × ancestor scale) and horizontal overflow. */
const audit = page => page.evaluate(() => {
  const small = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!/[가-힣]/.test(n.textContent ?? "")) continue;
    const el = n.parentElement; if (!el || !el.closest("#v-calendar")) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === "hidden" || el.closest("[hidden]")) continue;
    if (parseFloat(cs.fontSize) < 12) small.push(`${cs.fontSize} ${n.textContent.trim().slice(0, 20)}`);
  }
  return { small, hscroll: document.documentElement.scrollWidth > innerWidth };
});
/** Screenshots after the view's entry fade (finite animations only). */
const settle = page => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))));
const tabs = page => page.$$eval("#c-cal-seg [role=tab]", els => els.map(e => [e.dataset.mode, e.getAttribute("aria-selected"), e.tabIndex]));

const browser = await chromium.launch({ headless: true, args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
let failures = 0;
try {
  for (const [kind, width] of [["preview", 1440], ["preview", 390], ["preview", 360], ["live", 1440], ["live", 390], ["live", 360]]) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    const label = `${kind} ${width}`;
    try {
      if (kind === "live") await live(page);
      else await page.route("**/*", r => new URL(r.request().url()).pathname === "/" ? r.fulfill({ contentType: "text/html", body: html }) : r.abort());
      await page.goto(origin + "/" + (kind === "preview" ? "?mode=preview&ui=c&drop=0&onboarding=0" : "?ui=c&drop=0&onboarding=0") + "#calendar");
      await page.locator("#c-cal-seg").waitFor();
      // tablist semantics: week selected, one tab stop, the panel names it
      assert.deepEqual(await tabs(page), [["day", "false", -1], ["week", "true", 0], ["month", "false", -1], ["plan", "false", -1]], label);
      assert.equal(await page.getAttribute("#c-cal-body", "aria-labelledby"), "c-cal-tab-week");
      assert.equal(await page.getAttribute("#c-cal-seg", "aria-label"), "캘린더 보기");
      // keyboard: focus the tab, → selects month, focus stays on the tab
      await page.focus("#c-cal-tab-week");
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => location.hash === "#calendar/month" && document.querySelector("#c-mo"));
      await page.waitForFunction(() => document.activeElement?.id === "c-cal-tab-month");
      assert.equal(await page.getAttribute("#c-cal-body", "aria-labelledby"), "c-cal-tab-month");
      assert.deepEqual((await tabs(page)).map(t => t[2]), [-1, -1, 0, -1], label + " roving");
      if (kind === "live") await page.waitForFunction(() => document.querySelector("#c-mo .mo-cnt"), null, { timeout: 5000 });
      if (shots) await settle(page), await page.screenshot({ path: `${shots}/c-calendar-${kind}-month-${width}.png`, fullPage: true });
      let a = await audit(page); assert.deepEqual(a, { small: [], hscroll: false }, label + " month audit");
      if (kind === "live" && width > 760) {
        // applied rows read by status: confirmed solid, proposed dashed, cancelled struck; candidates dashed
        const look = await page.evaluate(() => Object.fromEntries([["confirmed", "2026-09-16"], ["proposed", "2026-09-17"], ["cancelled", "2026-09-21"], ["candidate", "2026-09-18"]].map(([k, iso]) => {
          const el = document.querySelector(`#c-mo .mo-c[data-iso="${iso}"] ${k === "candidate" ? ".lms-cd-open" : `.lms-ac-event[data-status="${k}"] .lms-ac-open`}`);
          const cs = el && getComputedStyle(el);
          return [k, cs ? { outline: cs.outlineStyle, deco: cs.textDecorationLine, bg: cs.backgroundColor } : null];
        })));
        assert.ok(look.confirmed && look.proposed && look.cancelled && look.candidate, label + " month rows present " + JSON.stringify(look));
        assert.equal(look.confirmed.outline, "none", label + " confirmed is solid");
        assert.equal(look.proposed.outline, "dashed", label + " proposed is dashed");
        assert.equal(look.candidate.outline, "dashed", label + " candidate is dashed");
        assert.match(look.cancelled.deco, /line-through/, label + " cancelled is struck");
        assert.notEqual(look.confirmed.bg, look.proposed.bg, label + " confirmed and proposed differ");
      }
      // the grid: one tab stop on today; Tab from the tablist reaches it; arrows move, the agenda follows
      const todayIso = kind === "live" ? "2026-09-15" : "2026-12-03", step = kind === "live" ? "2026-09-18" : "2026-12-04";
      assert.equal(await page.$$eval("#c-mo .mo-c[tabindex='0']", e => e.map(x => x.dataset.iso).join()), todayIso);
      await page.focus(`#c-mo .mo-c[data-iso="${todayIso}"]`);
      for (let i = 0; i < (kind === "live" ? 3 : 1); i++) await page.keyboard.press("ArrowRight");
      await page.waitForFunction(iso => document.activeElement?.dataset?.iso === iso, step);
      assert.equal(await page.getAttribute(`#c-mo .mo-c[data-iso="${step}"]`, "aria-selected"), "true");
      const agenda = await page.textContent("#c-mo-agenda");
      assert.match(agenda, kind === "live" ? /9월 18일/ : /12월 4일/, label + " agenda heading");
      assert.match(agenda, /후보 · 확인 전/, label + " agenda keeps the candidate unconfirmed");
      if (kind === "live") {
        // the month cell carries the same candidate as the week's day pin, never as a confirmed date
        const cell = await page.textContent(`#c-mo .mo-c[data-iso="${step}"]`);
        assert.match(cell, /◇ 후보 · 확인 전/);
        await page.click("#c-mo-agenda lms-course-dates button");
        await page.waitForFunction(() => document.querySelector("#c-mo-agenda mark")?.textContent === "9월 18일");
        // Shift+Tab from the agenda's evidence button returns to the grid's one tab stop
        await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Shift+Tab");
        await page.waitForFunction(() => document.activeElement?.matches?.("#c-mo .mo-c"));
      }
      // ↓ then ↑ comes back; Enter on a selected day of the shown week opens the day view
      await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowUp");
      await page.waitForFunction(iso => document.activeElement?.dataset?.iso === iso, step);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => location.hash === "#calendar/day" && document.querySelector(".wk.one"));
      assert.match(await page.textContent("#c-cal-title"), kind === "live" ? /9월 18일 \(금\)/ : /12월 4일 \(금\)/);
      assert.equal(await page.getAttribute("#c-cal-tab-day", "aria-selected"), "true");
      if (kind === "live") assert.match(await page.textContent(".wk.one [data-ad]"), /◇ 후보 · 확인 전/, label + " day pin agrees");
      if (shots) await settle(page), await page.screenshot({ path: `${shots}/c-calendar-${kind}-day-${width}.png`, fullPage: true });
      a = await audit(page); assert.deepEqual(a, { small: [], hscroll: false }, label + " day audit");
      // the previous/next day buttons move within the week
      await page.click("[data-day-step='-1']");
      assert.match(await page.textContent("#c-cal-title"), kind === "live" ? /9월 17일 \(목\)/ : /12월 3일 \(목\)/);
      // End selects 플랜, Home selects 일; then the week, then a plain '#calendar' later in the session reopens the last view
      await page.focus("#c-cal-tab-day");
      await page.keyboard.press("End");
      await page.waitForFunction(() => location.hash === "#calendar/plan" && document.activeElement?.id === "c-cal-tab-plan");
      await page.keyboard.press("Home");
      await page.waitForFunction(() => location.hash === "#calendar/day" && document.activeElement?.id === "c-cal-tab-day");
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => location.hash === "#calendar/week" && !document.querySelector(".wk.one"));
      if (kind === "live") {
        const days = await page.$$eval(".wk [data-ad]", els => els.filter(e => /◇ 후보 · 확인 전/.test(e.textContent ?? "")).map(e => e.dataset.ad));
        // Friday is index 4: on a phone the 2-day week shows Tue–Wed, so the candidate is off-screen there
        assert.deepEqual(days, width > 760 ? ["4"] : [], label + " week pin agrees");
      }
      assert.equal(await page.$$eval(".wk .wk-h > div", e => e.length - 1 - (e.at(-1)?.classList.contains("we-h") ? 1 : 0)), width > 760 ? 5 : 2, label + " phone shows two days");
      if (shots) await settle(page), await page.screenshot({ path: `${shots}/c-calendar-${kind}-week-${width}.png`, fullPage: true });
      a = await audit(page); assert.deepEqual(a, { small: [], hscroll: false }, label + " week audit");
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => location.hash === "#calendar/month");
      await page.evaluate(() => { location.hash = "#today"; });
      await page.waitForFunction(() => location.hash === "#today");
      await page.evaluate(() => { location.hash = "#calendar"; });
      await page.waitForFunction(() => document.querySelector("#c-cal-tab-month")?.getAttribute("aria-selected") === "true" && document.querySelector("#c-mo"));
      assert.deepEqual(errors, [], label + " page errors");
      console.log("PASS " + label);
    } catch (e) {
      failures++;
      const state = await page.evaluate(() => [location.hash, document.activeElement?.id || document.activeElement?.tagName, document.querySelector("#c-cal-body")?.dataset.mode]).catch(() => null);
      console.log("  state " + JSON.stringify(state));
      console.log("FAIL " + label + ": " + (e instanceof Error ? e.message.split("\n")[0] + " @" + (e.stack?.match(/chromium.mjs:(\d+)/)?.[1] ?? "?") : e));
      if (shots) await settle(page), await page.screenshot({ path: `${shots}/c-calendar-${kind}-FAIL-${width}.png`, fullPage: true }).catch(() => {});
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
if (failures) { console.log(failures + " failed"); process.exit(1); }
