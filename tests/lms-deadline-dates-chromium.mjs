// U54.1: option C's course date list draws an assignment's 'LMS 마감' (its stored Canvas due_at) as its own row next to
// the body candidates, citing the assignment; when the body's day differs it shows both and says so, and it says the
// LMS deadline cannot be added to the calendar yet. Built live app over DP04.6's `full` scenario, at 1440 and 390.
//   node apps/web/build.mjs && node --import tsx tests/lms-deadline-dates-chromium.mjs
// Synthetic data only; nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { extractDateCandidates } from "../workers/digest/src/notice-digest.ts";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://lms-deadline.invalid", shots = process.env.LMS_SHOTS_DIR;
const [A] = FULL_COURSES.map(c => c.id);
const NOW = new Date("2026-12-13T03:00:00Z"); // 12/13(일) 12:00 KST
const lms = (dueAt, date, time) => ({ label: "LMS 마감", dueAt, date, time });
const differs = "보고서는 2026년 12월 20일 23:59까지 제출하세요.";
const sources = [
  { artifactId: "assign-differs", revisionId: "rev-1", kind: "assignment", title: "합성 보고서",
    dates: extractDateCandidates(differs, null), lmsDeadline: lms("2026-12-14T14:59:59Z", "2026-12-14", "23:59") },
  { artifactId: "assign-silent", revisionId: "rev-2", kind: "assignment", title: "합성 퀴즈",
    dates: [], lmsDeadline: lms("2026-12-14T15:00:00Z", "2026-12-15", "00:00") },
  // U125: its own body says it is cancelled; the row stays, marked with the quoted body span.
  { artifactId: "assign-cancelled", revisionId: "rev-3", kind: "assignment", title: "합성 취소 과제", dates: [], cancellation: null,
    lmsDeadline: { ...lms("2026-12-16T14:59:59Z", "2026-12-16", "23:59"), bodyCancellation: { start: 12, end: 25, text: "과제는 &quot;취소&quot;되었습니다" } } },
];

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
    await mountLiveApp(context, { html, origin });
    await context.route("**/api/student/course-notices", async route => {
      const body = route.request().postDataJSON();
      if (body?.action !== "dates") return route.fallback();
      return route.fulfill({ json: { cursor: null, sources: body.courseKey === A ? sources : [] } });
    });
    const page = await context.newPage(), errors = [];
    await page.clock.setFixedTime(NOW);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(origin + "/?onboarding=0#calendar");
    const list = page.locator("lms-course-dates[calendar]").first();
    const report = list.locator(".lms-cd-lms", { hasText: "합성 보고서" });
    const quiz = list.locator(".lms-cd-lms", { hasText: "합성 퀴즈" });
    await report.waitFor();
    const reportButton = (await report.locator(".lms-cd-open").textContent()).trim();
    assert.equal(reportButton, "◆ LMS 마감 · D-1 · 테스트 과목 A · 합성 보고서 · 12/14(월) 23:59 · 본문 날짜와 달라요");
    assert.equal(await report.getAttribute("data-artifact-id"), "assign-differs");
    assert.equal(await report.getAttribute("data-revision-id"), "rev-1");
    const detail = await report.locator(".lms-cd-excerpt").innerText();
    assert.match(detail, /과제 원문 「합성 보고서」 저장본 기준/);
    assert.match(detail, /두 날짜가 달라요 · 본문 날짜 12\/20\(일\) · LMS 마감 12\/14\(월\)/);
    assert.match(detail, /캘린더 추가는 아직 지원되지 않아요/);
    // The body's own candidate stays listed beside it: both dates are shown, neither is picked.
    await list.locator(".lms-cd-item:not(.lms-cd-lms)", { hasText: "합성 보고서" }).first().waitFor();
    const quizButton = (await quiz.locator(".lms-cd-open").textContent()).trim();
    assert.equal(quizButton, "◆ LMS 마감 · D-2 · 테스트 과목 A · 합성 퀴즈 · 12/15(화) 00:00");
    assert.doesNotMatch(await quiz.locator(".lms-cd-excerpt").innerText(), /달라요|취소/);
    const cancelled = list.locator(".lms-cd-lms", { hasText: "합성 취소 과제" });
    assert.equal((await cancelled.locator(".lms-cd-open").textContent()).trim(),
      "◆ LMS 마감 · D-3 · 테스트 과목 A · 합성 취소 과제 · 12/16(수) 23:59 · 본문에 취소라고 적혀 있어요");
    assert.match(await cancelled.locator(".lms-cd-excerpt").innerText(),
      /본문에 과제 취소라고 적혀 있어요 · “과제는 "취소"되었습니다” · LMS 마감은 지우지 않았어요\. LMS에서 확인해 주세요\./);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `no horizontal page scroll at ${width}px (overflow ${overflow})`);
    if (shots) { await report.scrollIntoViewIfNeeded(); await list.screenshot({ path: `${shots}/u541-dates-${width}.png` }); }
    assert.ok(!leaked(await page.evaluate(() => document.querySelector("#app").innerText)));
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`ok ${width}: LMS 마감 rows drawn with D-n and KST time; the differing body day is shown beside it; add is not offered; a body cancellation marks its row`);
  }
  console.log("PASS LMS deadline in the course date list at 1440 and 390.");
} finally { await browser.close(); }
