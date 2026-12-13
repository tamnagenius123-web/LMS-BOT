// DP04.25: option C's first-load course date reads run concurrently and the student sees the same result whatever order
// the answers arrive in. Built live app over DP04.6's `full` scenario (tests/live-failure-injection.mjs, DP04.8's helper),
// with this test's own route in front of /api/student/course-notices to delay, reorder or fail each course's answer.
//   node apps/web/build.mjs && node --import tsx tests/live-course-dates-chromium.mjs
// Synthetic data only; nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { extractDateCandidates } from "../workers/digest/src/notice-digest.ts";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://course-dates.invalid";
const [A, B, C] = FULL_COURSES.map(c => c.id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Two pages per course, one dated source on each, so row order across courses and pages is observable.
const DAY = { [A]: [17, 18], [B]: [21, 22], [C]: [24, 25] };
const datePage = (course, cursor) => {
  const n = cursor ? 1 : 0, day = DAY[course][n], name = FULL_COURSES.find(c => c.id === course).name;
  const body = `합성 공지: 2026년 9월 ${day}일 실습`;
  return { cursor: n === 0 ? "p2" : null, sources: [{ artifactId: `dates-${course}-${n}`, revisionId: "1", kind: "notice",
    title: `${name} 합성 날짜 ${n + 1}`, dates: extractDateCandidates(body, null) }] };
};

/** One page load; `plan[courseKey]` = { delay, status } for that course's date reads. Returns what the student sees. */
async function run(browser, width, plan = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
  await mountLiveApp(context, { html, origin });
  const reads = [];
  let inFlight = 0, maxInFlight = 0;
  await context.route("**/api/student/course-notices", async route => {
    const body = route.request().postDataJSON();
    if (body?.action !== "dates") return route.fallback();
    const step = plan[body.courseKey] ?? {}, read = { course: body.courseKey };
    reads.push(read);
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await sleep(step.delay ?? 0);
      if (step.status) return await route.fulfill({ status: step.status, json: { status: "unavailable", detail: "LEAK-app:tenant-9f2" } });
      const json = datePage(body.courseKey, body.cursor);
      // U57: the gateway sends a source the school deleted with no dates and no LMS deadline.
      if (step.removed && !body.cursor) json.sources.push({ artifactId: `gone-${body.courseKey}`, revisionId: "1", kind: "assignment",
        title: "합성 날짜 삭제됨", dates: [], removed: true });
      return await route.fulfill({ json });
    } catch { /* the page already aborted this read */ } finally { inFlight--; }
  });
  const page = await context.newPage(), errors = [], aborted = [];
  page.on("pageerror", e => errors.push(e.message));
  // The page's own abort of an in-flight read (AbortController) shows as a failed request.
  page.on("requestfailed", r => { if (r.url().endsWith("/api/student/course-notices") && /ABORTED/i.test(r.failure()?.errorText ?? ""))
    aborted.push(r.postDataJSON()?.courseKey); });
  await page.goto(origin + "/?onboarding=0#calendar");
  await page.waitForFunction(() => document.body.innerText.includes("테스트 과목 A"));
  // Settled: no date read is still out, then one more frame for the render.
  const deadline = Date.now() + 10_000;
  while ((inFlight > 0 || reads.length === 0) && Date.now() < deadline) await sleep(50);
  await page.waitForTimeout(400);
  const text = await page.evaluate(() => document.querySelector("#app").innerText);
  await context.close();
  assert.deepEqual(errors, []);
  assert.ok(!leaked(text), "no raw error body reaches the page");
  return {
    rows: text.split("\n").filter(l => /합성 날짜 \d/.test(l)),
    removedShown: text.includes("합성 날짜 삭제됨"),
    partial: text.includes("일부 과목의 본문을 읽지 못해"),
    reads, maxInFlight, aborted,
  };
}

const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) {
    const base = await run(browser, width);
    assert.ok(base.rows.length > 0, "the scenario shows date candidates");
    assert.equal(base.partial, false);
    assert.ok(base.maxInFlight >= 2, `course reads overlap (max in flight ${base.maxInFlight})`);

    // Slow and reordered: the first course answers last. The student sees exactly the same rows in the same order.
    const reordered = await run(browser, width, { [A]: { delay: 600 }, [B]: { delay: 50 }, [C]: { delay: 250 } });
    assert.deepEqual(reordered.rows, base.rows, "row order does not depend on answer order");
    assert.ok(reordered.maxInFlight >= 2);

    // A refused course (404) is counted as unread and named as partial; the other courses' rows stay.
    const refused = await run(browser, width, { [B]: { status: 404, delay: 100 }, [A]: { delay: 300 } });
    assert.equal(refused.partial, true, "the calendar says some course bodies were not read");
    assert.deepEqual(refused.rows, base.rows.filter(r => !r.includes("테스트 과목 B")), "the other courses' rows are kept, in order");

    // A fatal answer (503) makes the dates unavailable and aborts the reads still out.
    const fatal = await run(browser, width, { [A]: { delay: 800 }, [B]: { status: 503 }, [C]: { delay: 800 } });
    assert.deepEqual(fatal.rows, [], "no partial list is presented as the dates");
    // A and C were still out when B failed: the page aborts them. (B's own unread 503 body is cancelled by the same abort.)
    assert.ok([A, C].every(k => fatal.aborted.includes(k)), "the other in-flight reads were aborted by the page");
    // U57: a deleted source in the answer proposes nothing and never costs the calendar its other dates.
    const removed = await run(browser, width, { [A]: { removed: true } });
    assert.deepEqual(removed.rows, base.rows, "a removed source leaves every other row in place");
    assert.equal(removed.partial, false); assert.equal(removed.removedShown, false, "the deleted source is not proposed");
    console.log(`ok ${width}: ${base.rows.length} rows; reordered identical; refused keeps ${refused.rows.length}; fatal aborts ${fatal.aborted.length}`);
  }
  console.log("PASS course dates: concurrent reads, same rows whatever answer order, refused named, fatal aborts others, at 1440 and 390.");
} finally { await browser.close(); }
