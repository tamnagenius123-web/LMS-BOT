// DP04.31: option C's live calendar tells the truth about who confirmed a date (run after `node apps/web/build.mjs`).
//   node --import tsx tests/c-calendar-confirm-chromium.mjs
// No gateway route stores a student's own confirmation (POST /api/student/calendar accepts `list` only), and GW05 marks
// a candidate confirmed by itself when it resolves with no conflict. So in live mode, at 1440 and 390, in week, day and
// month:
// - there is no student 확정 or 되돌리기 control and no "내가 확정" / "학생 확정" wording (a tab-only confirmation would be lost
//   on reload and on another browser);
// - an applied confirmed event reads "자동 확정", and the legends credit automatic resolution, not the school or the student;
// - a note says direct confirmation is not stored yet; and the page never writes to the calendar route.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-calendar-confirm.invalid";
const NOW = new Date("2026-09-15T01:17:00Z"); // Tue 10:17 KST
const COURSES = [{ id: "test-2026-2:TST1002:01", name: "테스트 과목 B", schedule: "화 5-6", room: null }];
const event = (n, status, date) => {
  const text = `9월 ${Number(date.slice(8))}일`, body = `안내: ${text} 실습`;
  return { eventKey: "ev-" + n, courseKey: COURSES[0].id, status, date, time: null, periodStart: null, reason: null,
    source: { artifactId: "art-ev-" + n, revisionId: "rev-1" },
    candidate: { text, span: { start: body.indexOf(text), end: body.indexOf(text) + text.length }, status: "resolved", basis: "absolute",
      date, endDate: null, time: null, weekday: null, reason: null, flags: [], segmentIndex: null } };
};
const APPLIED = [event(1, "confirmed", "2026-09-16"), event(2, "proposed", "2026-09-17"), event(3, "confirmed", "2026-09-18")];

const browser = await chromium.launch({ headless: true, args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage(), writes = [], errors = [];
    await page.clock.setFixedTime(NOW);
    page.on("pageerror", e => errors.push(String(e)));
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "test-student", credential: "sealed",
        verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
      if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: COURSES, updatedAt: null } });
      if (url.pathname === "/api/student/course-notices") return route.fulfill({ json: { cursor: null, sources: [] } });
      if (url.pathname === "/api/student/calendar") {
        const action = JSON.parse(route.request().postData() ?? "{}").action;
        if (action !== "list") writes.push(action);
        return route.fulfill({ json: { events: APPLIED, pending: false, cursor: null } });
      }
      return route.fulfill({ status: 503, json: { status: "unavailable" } });
    });
    for (const mode of ["week", "day", "month"]) {
      const label = `live ${width} ${mode}`;
      await page.goto(origin + "/?ui=c&drop=0&onboarding=0#calendar" + (mode === "week" ? "" : "/" + mode));
      await page.waitForFunction(() => document.querySelectorAll('.cal-applied .lms-ac-event[data-status="confirmed"]').length === 2, null, { timeout: 8000 });
      const seen = await page.evaluate(() => {
        const cal = document.querySelector("#v-calendar");
        return { text: cal.innerText, controls: cal.querySelectorAll("[data-pick], [data-unconfirm], [data-cand]").length,
          confirmed: [...cal.querySelectorAll('.cal-applied .lms-ac-event[data-status="confirmed"] .lms-ac-open')].map(e => e.textContent),
          legend: [...cal.querySelectorAll(".legend")].map(e => e.textContent).join(" | "),
          note: cal.querySelector("[data-confirm-note]")?.textContent ?? "" };
      });
      assert.equal(seen.controls, 0, `${label}: no student confirm, undo or candidate-to-confirm control`);
      assert.doesNotMatch(seen.text, /내가 확정|확정 · 내가|학생 확정|로 확정/, `${label}: no student-confirmation wording`);
      for (const c of seen.confirmed) assert.match(c, /^자동 확정 · /, `${label}: an applied confirmation names automatic resolution: ${c}`);
      if (seen.legend) {
        assert.match(seen.legend, /자동 확정/, `${label}: the legend credits automatic resolution`);
        assert.doesNotMatch(seen.legend, /확정 · 학교 원문/, `${label}: the school did not confirm it`);
      }
      assert.match(seen.note, /직접 확정.*저장/, `${label}: the page says direct confirmation is not stored yet`);
    }
    assert.deepEqual(writes, [], `live ${width}: nothing but list requests reach the calendar route`);
    assert.deepEqual(errors, [], `live ${width}: no page errors`);
    await context.close();
    console.log(`PASS live ${width}: no tab-only confirmation; applied confirmations read 자동 확정; the missing student path is stated`);
  }
} finally { await browser.close(); }
