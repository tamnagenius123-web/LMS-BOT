// U100: option C's 저장된 강의 자료 says when the school took a lecture down, and keeps showing what was stored (its
// transcript), at 1440 and 390. Built live app over DP04.6's `full` scenario with this test's /api/student/lectures answer.
//   node apps/web/build.mjs && node --import tsx tests/lecture-removed-chromium.mjs
// Synthetic data only; nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://lecture-removed.invalid", shots = process.env.LMS_SHOTS_DIR;
const [A] = FULL_COURSES;
const tenant = "app:" + "a".repeat(32), ref = id => ({ tenantId: tenant, artifactId: id, revisionId: "r-" + id });
const transcript = ref("transcript/a/video-1");
const lecture = (title, extra = {}) => ({ title, sourceRef: ref("raw/" + title), bundleRef: ref("media-bundle/" + title), transcriptRef: transcript,
  status: "complete", segments: [{ index: 0, startSeconds: 0, endSeconds: 30, text: "합성 강의에서 한 말", transcriptRef: transcript }],
  gaps: [], highlights: [], highlightStatus: "unavailable", ...extra });
const page = { status: "ready", cursor: null, lectures: [lecture("합성 내려간 강의", { removed: true }), lecture("합성 지금 강의")] };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
    await mountLiveApp(context, { html, origin });
    await context.route("**/api/student/lectures?*", route => route.fulfill({ json: page, headers: { "cache-control": "private, no-store" } }));
    const browserPage = await context.newPage(), errors = [];
    browserPage.on("pageerror", e => errors.push(e.message));
    await browserPage.goto(origin + "/?onboarding=0#courses");
    const panel = browserPage.getByRole("region", { name: "저장된 강의 자료", exact: true });
    await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ label: A.name });
    await panel.getByRole("button", { name: "강의 조회", exact: true }).click();
    const gone = panel.locator("article").filter({ has: browserPage.getByRole("heading", { name: "합성 내려간 강의" }) });
    const listed = panel.locator("article").filter({ has: browserPage.getByRole("heading", { name: "합성 지금 강의" }) });
    await gone.getByText("학교에서 내려간 강의예요 · 저장된 원문과 전사는 그대로 볼 수 있어요.", { exact: true }).waitFor();
    await gone.getByText("합성 강의에서 한 말").waitFor();
    assert.equal(await listed.getByText(/내려간 강의/).count(), 0, "a listed lecture says nothing of the kind");
    const overflow = await browserPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `no horizontal page scroll at ${width}px (overflow ${overflow})`);
    if (shots) { await gone.scrollIntoViewIfNeeded(); await gone.screenshot({ path: `${shots}/u100-lecture-${width}.png` }); }
    assert.ok(!leaked(await browserPage.evaluate(() => document.body.innerText)));
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`ok ${width}: the taken-down lecture says so and keeps its stored transcript; the listed one says nothing of it`);
  }
  console.log("PASS removed lecture label at 1440 and 390.");
} finally { await browser.close(); }
