// U29.2 · option C reads the overview's structured meetings: with the published period table (the u-Saint grid's own
// labels) today's classes sit on a timeline at their clock times, the week grid puts them in time slots, the course
// list names the next class with its time, and each says where the times came from. A meeting whose wording the table
// does not hold keeps its weekday and period wording. At 1440 and 390, on a synthetic overview served same-origin.
// Build apps/web first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { SOONGSIL_PERIOD_TABLE } from "../packages/contracts/src/timetable.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-period-times.invalid";
const CITE = "u-Saint 시간표 기준 · 2026-12-13";

const P = n => SOONGSIL_PERIOD_TABLE.entries[n - 1];
const at = (dayOfWeek, n, room = null) => ({ dayOfWeek, periodText: P(n).periodText, room, start: P(n).start, end: P(n).end });
const untimed = (dayOfWeek, periodText) => ({ dayOfWeek, periodText, room: null, start: null, end: null });
const course = (id, name, meetings, room = null) => ({ id, name, room, meetings, schedule: meetings.map(m => m.periodText).join(" · ") || null });
const OVERVIEW = { status: "ready", updatedAt: "2026-09-14T00:00:00Z",
  periodTable: { status: SOONGSIL_PERIOD_TABLE.status, version: SOONGSIL_PERIOD_TABLE.version, source: SOONGSIL_PERIOD_TABLE.source },
  courses: [
    course("fixture-a", "합성 과목 가", [at("tue", 3, "R-101"), at("tue", 4, "R-101"), at("thu", 3, "R-101")], "R-101"),
    course("fixture-b", "합성 과목 나", [untimed("mon", "3-4"), untimed("tue", "3-4")]),
    course("fixture-c", "합성 과목 다", [at("wed", 9)]),
    course("fixture-d", "합성 과목 라", [at("tue", 1), at("tue", 3)]),
  ] };

async function open(browser, width, height, hash, ticking = null) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  // Tue 2026-09-15 10:00 KST; timers keep running. U74: a ticking clock instead, moved by page.clock.runFor.
  if (ticking) await page.clock.install({ time: ticking });
  else await page.clock.setFixedTime(new Date("2026-09-15T10:00:00+09:00"));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: OVERVIEW });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`${origin}/?ui=c&onboarding=0${hash}`);
  return { ctx, page, errors };
}
const box = l => l.boundingBox();
/** No two blocks cover the same pixels: two classes at the same time sit side by side, never one over the other. */
async function apart(blocks, tag) {
  const bs = await Promise.all((await blocks.all()).map(box));
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const [p, q] = [bs[i], bs[j]];
    const cover = Math.min(p.x + p.width, q.x + q.width) > Math.max(p.x, q.x) + 1 && Math.min(p.y + p.height, q.y + q.height) > Math.max(p.y, q.y) + 1;
    assert.ok(!cover, `${tag}: blocks ${i} and ${j} overlap`);
  }
}
async function noHScroll(page, tag) {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(sw <= cw, `${tag}: no horizontal page scroll (${sw} > ${cw})`);
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const done = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const tag = `${width}`;
    // Today: the classes pane draws a timeline at the published times; the untimed meeting keeps its wording.
    {
      const { ctx, page, errors } = await open(browser, width, height, "#today");
      const pane = page.locator('#c-trail [data-lms-region="classes"]');
      const blocks = pane.locator(".tl .cls");
      await blocks.first().waitFor();
      assert.equal(await blocks.count(), 3, `${tag}: 08:00 and 10:30 for 라, one merged 3+4 block for 가`);
      const a = blocks.filter({ hasText: "합성 과목 가" });
      assert.match(await a.innerText(), /10:30–13:15 · R-101/);
      const d = blocks.filter({ hasText: "합성 과목 라" });
      assert.match((await d.nth(0).innerText()).replace(/\s+/g, " "), /08:00–08:50/);
      const [ba, bd0, tl] = [await box(a), await box(d.nth(0)), await box(pane.locator(".tl"))];
      assert.ok(Math.abs(ba.height - 2.75 * 31.5) < 2, `${tag}: the merged block spans 10:30–13:15 (${ba.height})`);
      assert.ok(bd0.y < ba.y, `${tag}: 08:00 sits above 10:30`);
      for (const b of [ba, bd0]) assert.ok(b.y >= tl.y - 1 && b.y + b.height <= tl.y + tl.height + 1, `${tag}: each block inside the timeline`);
      await apart(blocks, `${tag} today`);
      if (width > 760) assert.match((await page.locator("#c-next").innerText()).replace(/\s+/g, " "), /다음 수업 10:30–1\d:\d\d 합성 과목/, `${tag}: the chip names the next class by its time`);
      assert.match(await pane.locator(".meets").innerText(), /합성 과목 나[\s\S]*3-4/, `${tag}: the untimed meeting keeps its period wording`);
      assert.match(await pane.innerText(), new RegExp(CITE), `${tag}: the citation sits with the times`);
      await noHScroll(page, `${tag} today`);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    // U74: Today follows the clock. Opened at 09:00, the stamp, the chip and the now-line move minute by minute across
    // a class start and the last class end, without moving focus, closing the search dialog or wiping what is typed.
    {
      const { ctx, page, errors } = await open(browser, width, height, "#today", new Date("2026-09-15T09:00:00+09:00"));
      const pane = page.locator('#c-trail [data-lms-region="classes"]'), now = pane.locator(".tl .now");
      await pane.locator(".tl .cls").first().waitFor();
      const stamp = () => page.locator("#c-stamp").textContent(), chip = async () => (await page.locator("#c-next").textContent()).replace(/\s+/g, " ").trim();
      assert.equal(await stamp(), "9/15(화) 09:00 KST");
      assert.equal(await now.textContent(), "09:00");
      assert.match(await chip(), /^다음 수업 10:30/);
      const y0 = (await box(now)).y;
      await page.clock.runFor(61 * 60_000); // 10:01: the 10:30 class has not started
      assert.equal(await stamp(), "9/15(화) 10:01 KST", `${tag}: the stamp follows the clock`);
      assert.equal(await now.textContent(), "10:01", `${tag}: the now-line follows the clock`);
      assert.ok((await box(now)).y > y0 + 25, `${tag}: the now-line moved down an hour`);
      await page.clock.runFor(60 * 60_000); // 11:01: inside 10:30–13:15
      assert.match(await chip(), /^지금 수업 10:30/, `${tag}: the chip names the class going on now`);
      // the date pane is not redrawn by a tick: its rendered node is the same one
      await page.evaluate(() => { window.__dates = document.querySelector("#c-trail lms-course-dates")?.firstChild ?? null; });
      // the agent panel (⌘J) with its record section opened and focused, a focused chip, then the open search dialog
      // with typed text, survive minute ticks
      await page.keyboard.press("Control+j");
      const rec = page.locator("#c-apanel details.rb-wrap");
      await rec.locator("summary").click();
      await page.clock.runFor(2 * 60_000);
      assert.equal(await rec.evaluate(d => d.open && d.isConnected), true, `${tag}: the panel's opened record stays open`);
      assert.equal(await page.evaluate(() => document.activeElement?.closest("#c-apanel details.rb-wrap") !== null), true, `${tag}: focus stays in the panel`);
      await page.keyboard.press("Control+j");
      const strip = page.locator("#c-strip .cchip").first();
      await strip.focus();
      await page.clock.runFor(2 * 60_000);
      assert.equal(await page.evaluate(() => document.activeElement?.closest("#c-strip .cchip") !== null), true, `${tag}: focus stays on the course chip`);
      await page.keyboard.press("Control+k");
      const q = page.locator("#c-cmdk-q");
      await q.waitFor();
      await q.pressSequentially("퀴즈 범위");
      await page.clock.runFor(3 * 60_000);
      assert.equal(await page.locator("#c-cmdk").isHidden(), false, `${tag}: the search dialog stays open`);
      assert.equal(await q.inputValue(), "퀴즈 범위", `${tag}: the typed text stays`);
      assert.equal(await page.evaluate(() => document.activeElement?.id), "c-cmdk-q", `${tag}: focus stays in the search field`);
      assert.equal(await page.evaluate(() => window.__dates !== null && window.__dates === document.querySelector("#c-trail lms-course-dates")?.firstChild), true,
        `${tag}: the date pane was not redrawn`);
      await page.keyboard.press("Escape");
      await page.clock.runFor(128 * 60_000); // 13:16: the last class today ended at 13:15
      assert.equal(await chip(), "오늘 수업 끝", `${tag}: after the last class end the chip says today's classes are over`);
      assert.equal(await stamp(), "9/15(화) 13:16 KST");
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    // Calendar week: the timed meetings are events at their times; the untimed one is a weekday chip.
    {
      const { ctx, page, errors } = await open(browser, width, height, "#calendar");
      await page.locator("#c-cal-tab-week").click();
      const tue = page.locator('.week .col[data-day="1"]');
      await tue.locator(".event").first().waitFor();
      assert.equal(await tue.locator(".event").count(), 3, `${tag}: Tuesday has three timed blocks`);
      await apart(tue.locator(".event"), `${tag} week`);
      const ev = tue.locator(".event", { hasText: "합성 과목 가" });
      assert.match(await ev.getAttribute("aria-label"), /합성 과목 가 10:30–13:15/);
      const early = tue.locator(".event", { hasText: "합성 과목 라" }).first(), week = page.locator(".week");
      const [be, bw] = [await box(early), await box(week)];
      assert.ok(be.y >= bw.y - 1, `${tag}: 08:00 is inside the grid, not above it`);
      const wed = page.locator('.week .col[data-day="2"] .event', { hasText: "합성 과목 다" });
      const bwed = await box(wed);
      assert.ok(bwed.y + bwed.height <= bw.y + bw.height + 1, `${tag}: 19:30–20:45 is inside the grid, not below it`);
      assert.match(await page.locator('.wk-ad [data-ad="1"]').innerText(), /합성 과목 나 3-4/, `${tag}: the untimed meeting stays an all-day chip`);
      assert.match(await page.locator(".legend").innerText(), new RegExp(CITE));
      assert.match(await page.locator(".cal-why").innerText(), new RegExp(CITE));
      await noHScroll(page, `${tag} calendar`);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    // Courses: the next class with its clock time, and the citation on the courses that have times.
    {
      const { ctx, page, errors } = await open(browser, width, height, "#courses");
      const a = page.locator('.ccard[data-c="fixture-a"]'), b = page.locator('.ccard[data-c="fixture-b"]');
      await a.waitFor();
      assert.match(await a.innerText(), /다음 수업\s*오늘 10:30/);
      assert.match(await a.innerText(), new RegExp(`수업 시각 · ${CITE}`));
      assert.match(await page.locator('.ccard[data-c="fixture-c"]').innerText(), /다음 수업\s*수 19:30/);
      assert.match(await b.innerText(), /다음 수업\s*오늘 3-4/);
      assert.doesNotMatch(await b.innerText(), /수업 시각 ·/, `${tag}: no citation on a course without times`);
      await noHScroll(page, `${tag} courses`);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    done.push(tag);
  }
} finally { await browser.close(); }
console.log(`PASS U29.2 option C class times at ${done.join(" and ")}: today timeline, week slots, next class with time, citation, untimed wording kept; Today follows the clock across a class end without moving focus`);
