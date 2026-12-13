// U115: the 복습 노트 page names each draft's course and week the way the student reads them. Under each title: the
// course's own name from the student's overview (지금 시간표에 없는 과목 when the loaded overview no longer lists it, 과목 이름 모름 when it cannot be read), the week as its
// Monday–Sunday dates (or the LMS's own week number, else 주 모름), and 초안 · 확인 전 or 확정본. No timetable key,
// week key or revision id is visible text; the keys stay in data attributes for evidence. At 1440 and 390, synthetic
// data only. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/c-study-words-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://study-words.invalid";
const A = FULL_COURSES[0], UNKNOWN = "2026-2/2150123401/01";
const draft = (id, title, courseKey, weekKey, publication = null) => ({ draft: { artifactId: `study-page/${id}`, revisionId: "1" }, runId: "run-1",
  title, overview: "개요", courseKey, weekKey, state: "draft", observedAt: "2026-09-15T01:00:00Z", publication, violations: [], sourceMap: [],
  units: [] });
const DRAFTS = [
  draft("a-w38", "가 38주 복습", A.id, "2026-W38"),
  draft("a-w3", "가 3주차 복습", A.id, "week-3", { artifactId: "study/pub", revisionId: "1" }),
  draft("x-odd", "모르는 과목 복습", UNKNOWN, "spring"),
];
const answer = (_method, path) => path === "/api/student/study-drafts" ? [200, { drafts: DRAFTS, cursor: null }] : undefined;

const rows = [];
const record = (name, ok, detail = "") => { rows.push(ok); if (!ok) console.log(`FAIL ${name}${detail ? "  — " + String(detail).slice(0, 240) : ""}`); };
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    await mountLiveApp(context, { html, origin, answer });
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(4000);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${origin}/?onboarding=0#notes/study`);
    const study = page.locator(".lms-study-drafts");
    await page.waitForFunction(() => document.querySelector(".lms-study-drafts")?.textContent?.includes("모르는 과목 복습"), undefined, { timeout: 12000 }).catch(() => {});
    const card = title => study.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: title }) }).first();
    const line = async title => (await card(title).locator("[data-study-meta]").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    record(`${width}: the course's own name and the week's dates`, await line("가 38주 복습") === "테스트 과목 A · 9/14(월)–9/20(일) · 초안 · 확인 전", await line("가 38주 복습"));
    record(`${width}: the LMS's own week number, and a published draft is 확정본`, await line("가 3주차 복습") === "테스트 과목 A · 3주차 · 확정본", await line("가 3주차 복습"));
    record(`${width}: a course no longer on the timetable and an unreadable week say so`, await line("모르는 과목 복습") === "지금 시간표에 없는 과목 · 주 모름 · 초안 · 확인 전", await line("모르는 과목 복습"));
    const meta = await card("모르는 과목 복습").locator("[data-study-meta]").evaluate(e => [e.dataset.courseKey, e.dataset.weekKey, e.dataset.revisionId, e.querySelector("[title]")?.getAttribute("title")]).catch(() => []);
    record(`${width}: the keys stay as evidence in data attributes and the course key in a title`,
      JSON.stringify(meta) === JSON.stringify([UNKNOWN, "spring", "1", UNKNOWN]), JSON.stringify(meta));
    const text = await study.innerText().catch(() => "");
    record(`${width}: no timetable key, week key or bare revision id is visible`,
      !/\d{4}-\d\/|\d{4}-W\d\d|week-\d|초안 1\b|spring/.test(text), text.replace(/\s+/g, " ").slice(0, 400));
    record(`${width}: no horizontal page scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    record(`${width}: no page errors`, errors.length === 0, errors[0]);
    await context.close();
  }
} finally { await browser.close(); }
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok · ${failed} failed`);
assert.equal(failed, 0);
