// SK06.1: option C's "다음에 공부할 것" in the notes view, over the built live app (DP04.8's mountLiveApp, DP04.6's `full`
// scenario) with this test's own overview, study-draft and calendar answers. At 1440 and 390:
// no courses, courses without study pages, past and upcoming deadlines, a candidate deadline, a stale calendar read, and a
// choice that writes nothing.
//   node apps/web/build.mjs && node --import tsx tests/next-study-chromium.mjs
// Synthetic data only; nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { extractDateCandidates } from "../workers/digest/src/notice-digest.ts";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://next-study.invalid";
const [A, B] = FULL_COURSES.map(c => c.id);
const NOW = new Date("2026-09-15T00:40:00Z"); // 2026-09-15 (화) KST, the scenario's fixed day

const draft = (id, courseKey, weekKey) => ({ draft: { artifactId: `test-study/${id}`, revisionId: "1" }, title: `${id} 복습`, overview: "합성 개요",
  courseKey, weekKey, state: "draft", observedAt: "2026-09-14T00:00:00.000Z", publication: null, units: [], violations: [] });
const event = (eventKey, courseKey, date, status) => ({ eventKey, courseKey, status, date, time: null, periodStart: null,
  reason: status === "confirmed" ? null : "확인 필요", source: { artifactId: "test-notice-a1", revisionId: "1" },
  candidate: extractDateCandidates(`2026년 ${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`, null)[0] });
const DRAFTS = { drafts: [draft("A-W38", A, "2026-W38"), draft("A-W37", A, "2026-W37"), draft("B-W37", B, "2026-W37")], cursor: null };
const EVENTS = [event("a-past", A, "2026-09-10", "confirmed"), event("a-final", A, "2026-09-30", "confirmed"), event("b-cand", B, "2026-09-20", "proposed")];

async function open(browser, width, { courses = true, drafts = DRAFTS, calendar = { events: EVENTS, pending: false, cursor: null } } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
  const net = await mountLiveApp(context, { html, origin });
  const posts = [];
  await context.route("**/api/student/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") posts.push(path);
    if (path === "/api/student/overview" && !courses) return route.fulfill({ json: { status: "ready", courses: [], updatedAt: "2026-09-15T00:40:00.000Z" } });
    if (path === "/api/student/study-drafts") return route.fulfill({ json: drafts });
    if (path === "/api/student/calendar") return route.fulfill({ json: calendar });
    return route.fallback();
  });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto(origin + "/?onboarding=0#notes");
  const section = page.getByRole("region", { name: "다음에 공부할 것" });
  await section.waitFor();
  return { context, page, section, posts, net, errors };
}
const settled = section => section.locator("p", { hasText: /없어|정렬:/ }).first().waitFor();

const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) {
    // No courses: nothing is invented.
    let s = await open(browser, width, { courses: false });
    await s.section.getByText("시간표에 과목이 없어 다음 공부를 고를 수 없어요.").waitFor();
    assert.equal(await s.section.getByRole("button", { name: "이걸로 할래요" }).count(), 0);
    await s.context.close();

    // Courses but no study pages.
    s = await open(browser, width, { drafts: { drafts: [], cursor: null } });
    await s.section.getByText("아직 복습 노트가 없어 다음 공부 후보가 없어요.", { exact: false }).waitFor();
    await s.context.close();

    // Past and upcoming deadlines, a candidate deadline; cold-start notices; then a choice that writes nothing.
    s = await open(browser, width);
    await settled(s.section);
    const text = await s.section.innerText();
    assert.match(text, /개인 진단은 할 수 없어요/);
    assert.match(text, /추천기는 연결되어 있지 않아요/);
    assert.match(text, /정렬: 확정 마감이 가까운 순, 같으면 이른 주 순 · 고정된 순서이고 개인 진단이 아니에요/);
    const rows = await s.section.locator("li[data-entry]").allInnerTexts();
    assert.equal(rows.length, 3);
    assert.match(rows[0], /A-W37 복습[\s\S]*마감 9\/30\(수\) · 확정/, "A's confirmed deadline, earlier week first");
    assert.match(rows[1], /A-W38 복습[\s\S]*마감 9\/30\(수\) · 확정/);
    assert.match(rows[2], /B-W37 복습[\s\S]*마감 후보 9\/20\(일\) · 확인 전/, "a proposed event is a labelled candidate");
    // U124: the week is the ISO week's dates, never the ISO week number as N주차
    assert.match(rows[0], /A-W37 복습 · 테스트 과목 A · 9\/7\(월\)–9\/13\(일\)/, `${width}: the week by its dates`);
    assert.match(rows[1], /A-W38 복습 · 테스트 과목 A · 9\/14\(월\)–9\/20\(일\)/);
    assert.doesNotMatch(text, /\b3[78]주차|2026-W3\d/, `${width}: no ISO week number or week key is visible`);
    assert.deepEqual(await s.section.locator("li[data-entry]").evaluateAll(ls => ls.map(l => l.dataset.weekKey)), ["2026-W37", "2026-W38", "2026-W37"]);
    assert.doesNotMatch(text, /9\/10/, "the past deadline is never attached");
    assert.ok(rows.every(r => /근거: 복습 노트 「/.test(r)), "every action cites its study page");
    const before = [...s.posts];
    await s.section.getByRole("button", { name: "이걸로 할래요" }).first().click();
    const box = s.section.getByRole("group", { name: "공부 시간" }).getByRole("button", { name: "50분" });
    assert.equal(await s.page.evaluate(() => document.activeElement?.textContent), "25분", "focus moves to the time box");
    await box.click();
    await s.section.getByText("A-W37 복습 · 50분. 시작은 직접 해 주세요. 아무것도 저장하지 않았어요.", { exact: false }).waitFor();
    await s.page.waitForTimeout(300);
    assert.deepEqual(s.posts.slice(before.length), [], "choosing sends nothing (no memory write, nothing paid)");
    assert.deepEqual(s.errors, []);
    assert.ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal scroll at ${width}`);
    if (process.env.NEXT_STUDY_SHOTS) await s.section.screenshot({ path: `${process.env.NEXT_STUDY_SHOTS}/next-study-${width}.png` });
    await s.context.close();

    // A stale calendar read (still applying): deadlines are unknown, not absent.
    s = await open(browser, width, { calendar: { events: EVENTS, pending: true, cursor: null } });
    await settled(s.section);
    assert.match(await s.section.innerText(), /캘린더를 다 읽지 못해 마감은 모름으로 표시해요/);
    assert.ok((await s.section.locator("li[data-entry]").allInnerTexts()).every(r => /마감 모름/.test(r)));
    await s.context.close();
    console.log(`ok ${width}`);
  }
  console.log("PASS next study: no courses, no pages, past/upcoming/candidate deadlines, stale calendar, choice writes nothing, week named by its dates, at 1440 and 390.");
} finally { await browser.close(); }
