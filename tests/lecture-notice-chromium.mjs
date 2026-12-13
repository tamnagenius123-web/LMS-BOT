// Built student app -> actual gateway/digest -> persisted synthetic collection and transcript.
// Run after the web build with --import tsx and Playwright; no school or provider is contacted.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentLectureNoticesFixture, DATE } from "./student-lecture-notices-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html), origin = "https://fixture.invalid";
const originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const option of ["a", "b", "c", "d"]) {
    const options = { saved: false, incomplete: false }, f = await studentLectureNoticesFixture(options);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
      isMobile: true, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addCookies([{ name: "__Host-lms-session", value: "q".repeat(43), url: origin,
      secure: true, httpOnly: true, sameSite: "Strict" }]);
    const errors = [], comparisons = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { outbound++; return route.abort(); }
      if (url.pathname === "/api/student/lecture-notice-comparison") comparisons.push(request.postDataJSON());
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
        body: request.postData() }), f.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    page.on("pageerror", error => errors.push(error.name));
    await page.goto(origin + `/?ui=${option}&onboarding=0&motion=reduced#courses`);
    const go = async route => { await page.locator(`nav a[href="#${route}"]:visible`).first().tap(); };
    const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
    const compare = async () => {
      await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption(f.courseId);
      await panel.getByRole("button", { name: "강의 조회", exact: true }).tap();
      await panel.getByRole("button", { name: "서면 공지와 날짜 비교", exact: true }).waitFor();
      const [response] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === "/api/student/lecture-notice-comparison"),
        panel.getByRole("button", { name: "서면 공지와 날짜 비교", exact: true }).tap(),
      ]);
      assert.equal(response.status(), 200);
    };
    await compare();
    await panel.getByText("영상에서만 언급된 날짜", { exact: false }).waitFor();
    const first = (await (await f.request("inbox")).json()).lectureComparisons.items[0];
    assert.equal(first.status, "video_only_as_of"); assert.equal(first.quote, DATE);
    await go("today");
    const inbox = page.locator(".lms-inbox-read:visible").first();
    await inbox.getByRole("tab", { name: "영상", exact: true }).tap();
    await inbox.getByText(DATE, { exact: true }).waitFor();
    assert.match(await inbox.textContent(), /00:00–00:30/); assert.match(await inbox.textContent(), /기준 수집/);
    await go("calendar");
    const calendar = page.locator("lms-applied-calendar:not([day]):not([month-day]):visible").first();
    await calendar.getByText(DATE, { exact: true }).waitFor();
    assert.equal(await calendar.locator(".lms-lecture-candidate").evaluateAll(nodes =>
      nodes.every(node => getComputedStyle(node).borderTopStyle === "dashed")), true);
    // DP04.5: the element writes no inline style, so an option's own rule restyles it (class hooks, not overrides).
    assert.equal(await page.locator("lms-applied-calendar [style], lms-course-dates [style]").count(), 0);
    assert.equal(await calendar.getAttribute("data-state"), "ready");
    await page.addStyleTag({ content: ".lms-lecture-candidate { border-style: solid; } .lms-lecture-candidate__line { white-space: normal; }" });
    assert.deepEqual(await calendar.locator(".lms-lecture-candidate").first().evaluate(node => [getComputedStyle(node).borderTopStyle,
      getComputedStyle(node.querySelector(".lms-lecture-candidate__line")).whiteSpace]), ["solid", "normal"]);
    await page.evaluate(() => document.querySelectorAll("style:not([id])").forEach(style => {
      if (style.textContent.includes(".lms-lecture-candidate { border-style: solid")) style.remove(); }));
    await f.collect(true);
    await go("courses"); await compare();
    await panel.getByText("서면 공지에 같은 날짜 있음", { exact: true }).waitFor();
    const matched = (await (await f.request("inbox")).json()).lectureComparisons.items[0];
    assert.equal(matched.id, first.id); assert.equal(matched.status, "matched");
    await go("today"); await inbox.getByRole("tab", { name: "전체", exact: true }).tap();
    await inbox.getByText("서면 공지에 같은 날짜 있음", { exact: false }).waitFor();
    await inbox.getByRole("tab", { name: "영상", exact: true }).tap();
    assert.equal(await inbox.getByText(DATE, { exact: true }).count(), 0);
    await go("calendar"); await calendar.getByText("영상 날짜 후보", { exact: false }).waitFor();
    assert.equal(await calendar.locator(".lms-lecture-candidate").count(), 0);
    options.incomplete = true; await f.collect(false);
    await go("courses"); await compare();
    await go("today"); await inbox.getByRole("tab", { name: "영상", exact: true }).tap();
    await inbox.getByText(DATE, { exact: true }).waitFor(); assert.match(await inbox.textContent(), /비교 대기/);
    assert.doesNotMatch(await inbox.textContent(), /영상에서만 언급/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    f.state.valid = false;
    await page.reload();
    await page.getByRole("heading", { name: /로그인|계정|연결/ }).first().waitFor();
    assert.equal(await page.locator(".lms-inbox-read").getByText(DATE, { exact: true }).count(), 0);
    assert.equal(comparisons.length, 3); assert.deepEqual(errors, []);
    console.log(`PASS ${option}: mobile normal compare -> stored video-only -> inbox/calendar -> matched same ID -> incomplete pending -> revoked clear`);
    await context.close();
  }
  assert.equal(outbound, 0);
} finally { await browser.close(); globalThis.fetch = originalFetch; }
