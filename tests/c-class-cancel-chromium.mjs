// U52 · option C marks a class 휴강 on its calendar occurrence only from a notice BODY: the stored classification's
// class-cancellation span plus exactly one date in the body that is a meeting day of the course. The class stays on the
// timetable, drawn as cancelled, and cites the span; a body with two dates is a 확인 전 candidate the student confirms;
// a notice whose title says 휴강 but whose body does not cancel marks nothing. U52.1: the notices come from the stored
// course-dates read (each with its cancellation span), and the inbox is a later round with no new items, so the mark
// does not depend on the round that stored the notice. Calendar and Today at 1440 and 390, over a synthetic live account
// served same-origin. Build apps/web first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { SOONGSIL_PERIOD_TABLE } from "../packages/contracts/src/timetable.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-class-cancel.invalid";

const P3 = SOONGSIL_PERIOD_TABLE.entries[2];
const A = "2099-1/FIX-A/01", B = "2099-1/FIX-B/01", C = "2099-1/FIX-C/01";
const timed = (dayOfWeek, room = null) => ({ dayOfWeek, periodText: P3.periodText, room, start: P3.start, end: P3.end });
const OVERVIEW = { status: "ready", updatedAt: "2026-09-14T00:00:00Z",
  periodTable: { status: SOONGSIL_PERIOD_TABLE.status, version: SOONGSIL_PERIOD_TABLE.version, source: SOONGSIL_PERIOD_TABLE.source },
  courses: [
    { id: A, name: "합성 과목 가", schedule: P3.periodText, room: "R-1", meetings: [timed("tue", "R-1")] },
    { id: B, name: "합성 과목 나", schedule: "3-4", room: null, meetings: [{ dayOfWeek: "wed", periodText: "3-4", room: null, start: null, end: null }] },
    { id: C, name: "합성 과목 다", schedule: P3.periodText, room: null, meetings: [timed("thu")] },
  ] };
const ev = (body, text) => { const start = body.indexOf(text); assert.ok(start >= 0, text); return { start, end: start + text.length, text }; };
const NOTICES = [
  { course: A, id: "raw/fix/a-cancel", title: "수업 안내", body: "9월 15일 수업은 휴강합니다. 보강은 추후 공지합니다.", kind: "class-cancellation", span: "수업은 휴강합니다", dates: ["9월 15일"] },
  { course: B, id: "raw/fix/b-two", title: "공지", body: "9월 16일 또는 9월 23일 중 하루 휴강합니다.", kind: "class-cancellation", span: "하루 휴강합니다", dates: ["9월 16일", "9월 23일"] },
  // the title says 휴강; the body says class runs as usual
  { course: C, id: "raw/fix/c-title", title: "휴강? 본문 확인", body: "9월 17일 수업은 정상 진행합니다.", kind: "general", span: "수업은 정상 진행합니다", dates: ["9월 17일"] },
];
const dateOf = text => { const [, m, d] = /(\d+)월 (\d+)일/.exec(text); return `2026-${m.padStart(2, "0")}-${d.padStart(2, "0")}`; };
const candidate = (body, text) => ({ text, span: { start: body.indexOf(text), end: body.indexOf(text) + text.length }, status: "resolved",
  basis: "inferred", date: dateOf(text), endDate: null, time: null, weekday: null, reason: null, flags: [], segmentIndex: null });
// Round 2: the notices were stored by round 1; this round brought nothing new.
const INBOX = { roundId: "round-2", sequence: 2, cursor: null, baseline: false, courses: [A, B, C].map(courseKey => ({ courseKey, state: "known", items: [] })) };

async function open(browser, width, height, hash) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.clock.setFixedTime(new Date("2026-09-15T09:00:00+09:00")); // Tue
  await page.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: OVERVIEW });
    if (url.pathname === "/api/student/inbox") return route.fulfill({ json: INBOX });
    if (url.pathname === "/api/student/course-notices") {
      const cmd = req.postDataJSON() ?? {};
      if (cmd.action === "dates") return route.fulfill({ json: { cursor: null, sources: NOTICES.filter(n => n.course === cmd.courseKey)
        .map(n => ({ artifactId: n.id, revisionId: "rev-1", title: n.title, kind: "notice", dates: n.dates.map(t => candidate(n.body, t)),
          cancellation: n.kind === "class-cancellation" ? ev(n.body, n.span) : null })) } });
    }
    return route.fulfill({ status: 503, json: { status: "unavailable" } });
  });
  await page.goto(`${origin}/?ui=c&onboarding=0${hash}`);
  return { ctx, page, errors };
}
async function noHScroll(page, tag) {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(sw <= cw, `${tag}: no horizontal page scroll (${sw} > ${cw})`);
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const done = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const tag = String(width);
    // Calendar week: the cancelled occurrence is still drawn, as 휴강, and opens the body span.
    {
      const { ctx, page, errors } = await open(browser, width, height, "#calendar");
      await page.locator("#c-cal-tab-week").click();
      const a = page.locator('.week .col[data-day="1"] .event', { hasText: "합성 과목 가" });
      await a.locator(".tag", { hasText: "휴강" }).waitFor();
      assert.match(await a.getAttribute("class"), /\bcancel\b/, `${tag}: the class stays on the grid, drawn as cancelled`);
      await a.click();
      const pop = page.locator(".ev-pop");
      assert.equal(await pop.locator("mark").innerText(), "수업은 휴강합니다", `${tag}: the mark cites the body span`);
      await pop.getByRole("button", { name: "본문 확인" }).waitFor();
      await page.keyboard.press("Escape");
      assert.match(await page.locator(".legend").innerText(), /휴강 · 공지 본문 기준/);
      assert.match(await page.locator(".cal-why").innerText(), /휴강 1건 · 공지 본문 기준/);
      if (width > 760) {
        // the title-only notice marks nothing: Thursday's class is a plain class
        const c = page.locator('.week .col[data-day="3"] .event', { hasText: "합성 과목 다" });
        assert.doesNotMatch(await c.getAttribute("class"), /\bcancel\b/, `${tag}: a 휴강 title with a normal body marks nothing`);
        // two dates in the body: a 확인 전 candidate; confirming it marks Wednesday's (untimed) meeting
        const cand = page.locator(".cand", { hasText: "합성 과목 나" });
        assert.match(await cand.innerText(), /휴강 확인 전[\s\S]*본문에 날짜가 하나로 정해져 있지 않아요 · “하루 휴강합니다”/);
        const wed = page.locator('.wk-ad [data-ad="2"]');
        assert.doesNotMatch(await wed.innerText(), /휴강/, `${tag}: nothing is marked before the student confirms`);
        await cand.getByRole("button", { name: "9/16(수)로 확정" }).click();
        await wed.locator(".pin", { hasText: "휴강 · 합성 과목 나 3-4" }).waitFor();
      }
      await noHScroll(page, `${tag} calendar`);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    // Today: the cancelled class on the timeline with its tag, and one line citing the span with 본문 확인.
    {
      const { ctx, page, errors } = await open(browser, width, height, "#today");
      const pane = page.locator('#c-trail [data-lms-region="classes"]');
      const a = pane.locator(".tl .cls", { hasText: "합성 과목 가" });
      await a.locator(".tag", { hasText: "휴강" }).waitFor();
      assert.match(await a.getAttribute("class"), /\bcancel\b/);
      const why = pane.locator("[data-cancel-why]");
      assert.equal(await why.count(), 1, `${tag}: one cancelled class today`);
      assert.match(await why.innerText(), /휴강 합성 과목 가 · 본문 “수업은 휴강합니다”/);
      await why.getByRole("button", { name: "본문 확인" }).waitFor();
      if (width > 760) assert.doesNotMatch(await page.locator("#c-next").innerText(), /합성 과목 가/, `${tag}: a cancelled class is never the next class`);
      await noHScroll(page, `${tag} today`);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
    done.push(tag);
  }
} finally { await browser.close(); }
console.log(`PASS U52/U52.1 option C 휴강 at ${done.join(" and ")}: body-only mark on its occurrence with the span from a stored notice in a later round, candidate confirmed by the student, title-only marks nothing`);
