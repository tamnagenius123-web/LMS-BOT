// U82 · Option C 설정 · Google Workspace: the export picker offers a date the student confirmed (내가 확정) at their date,
// labelled as theirs, and never one they dismissed; exporting a date nobody confirmed is not a failure to retry.
// The gateway answers action "proposal" (no write) for a date the school left open and the student has not confirmed;
// the pane says so and points to confirming it in the calendar — 실행 가능, never 실패 with 다시 시도 — and once the
// student confirms it (내가 확정) the same press writes it: 넣었어요 · 완료.
// Workspace routes answer from a small synthetic gateway; no Google call, nothing leaves the page.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-calendar-restore-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-calendar-decided.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const REMOTE = "lmsbotexam";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** A synthetic gateway whose Calendar export answers the next queued outcome. A receipt, once recorded, stays. */
function gateway(outcomes) {
  const s = { receipt: null, posts: 0 };
  const answer = (method, path, body) => {
    if (path === "/api/student/workspace-proof") return [200, { status: "ok", operations: OPS.map(operation =>
      operation === "calendarCreate" && s.receipt ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: s.receipt }
        : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) }];
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: [] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [] }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-"))
      // the calendar read the picker uses: a proposal the student confirmed (내가 확정, at their date) and one they dismissed
      return [200, { events: [
        { eventKey: "course-a#exam", status: "proposed", date: "2026-12-17", time: null, courseKey: "course-a", candidate: { text: "12월 17일 2시 기말고사" },
          decision: { decision: "confirmed", date: "2026-12-17", time: null }, decisionStale: false },
        { eventKey: "course-a#quiz", status: "proposed", date: "2026-12-18", time: null, courseKey: "course-a", candidate: { text: "12월 18일 퀴즈" },
          decision: { decision: "dismissed", date: null, time: null }, decisionStale: false }], cursor: null }];
    if (path === "/api/student/workspace/proof/calendar-event") {
      s.posts++;
      const { action, present } = outcomes.shift();
      if (present) s.receipt = REMOTE;
      return [200, { status: "ok", eventKey: body.eventKey, remoteEventId: REMOTE, present, action }];
    }
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  return { s, answer };
}

const results = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    // pressed while the date is still a proposal, then again after the student confirmed it in the calendar
    const g = gateway([{ action: "proposal", present: false }, { action: "create", present: true }]);
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    await mountLiveApp(context, { html, origin, answer: g.answer });
    const page = await context.newPage(); page.setDefaultTimeout(8_000);
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.goto(origin + "/?ui=c&onboarding=0#settings");
    const pane = page.getByRole("region", { name: "Google Workspace" });
    await pane.getByText("연결됨").waitFor();
    const cal = pane.getByRole("group", { name: "Calendar 일정" });
    const press = async n => {
      await cal.getByLabel(/이 일정을 내 Google 캘린더에 넣는 것을 확인했어요/).check();
      await cal.getByRole("button", { name: "확인하고 캘린더에 넣기" }).click();
      await page.waitForFunction(n => document.querySelector('[data-op="calendarCreate"] .tag')?.textContent !== "실행 중", n);
      assert.equal(g.s.posts, n, `${width}: press ${n} sent once`);
    };
    const status = () => cal.locator(".ws-why").innerText();
    const tagText = () => cal.locator(".sess-row .tag").innerText();

    // the picker offers the student's own date, labelled as theirs, and never the dismissed one
    const options = await cal.getByLabel("수집된 일정").locator("option").allTextContents();
    assert.deepEqual(options, ["내가 확정 · 2026-12-17 · course-a · 12월 17일 2시 기말고사"], `${width}: picker offers only the 내가 확정 date`);
    await cal.getByText("넣을 일정 · 내가 확정 · 2026-12-17 · course-a · 12월 17일 2시 기말고사").waitFor();

    await press(1);
    await cal.getByText("아직 확정하지 않은 일정이라 넣지 않았어요. 캘린더에서 확정하면 넣을 수 있어요.").waitFor();
    assert.equal(await tagText(), "실행 가능", `${width}: an unconfirmed date is not a failure`);
    assert.doesNotMatch(await cal.innerText(), /다시 시도/, `${width}: nothing tells the student to retry`);
    assert.equal(await cal.getByText(REMOTE).count(), 0, `${width}: no Google id for a date that was not written`);
    await cal.getByRole("button", { name: "확인하고 캘린더에 넣기" }).waitFor();

    await press(2);
    await cal.getByText("Google 캘린더에 넣었어요.").waitFor();
    assert.equal(await tagText(), "완료", `${width}: the confirmed date is written`);
    await cal.getByText(REMOTE).waitFor();

    assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, `${width}: nothing leaked`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: no horizontal scroll`);
    assert.deepEqual(errors, [], `${width}: no page error`);
    await cal.screenshot({ path: `/tmp/c-calendar-decided-${width}.png` }).catch(() => {});
    results.push(`${width}: 확정 전 (실행 가능) → 확정 후 넣었어요 (완료) · ${g.s.posts} posts`);
    await context.close();
  }
} finally { await browser.close(); }
for (const r of results) console.log("ok", r);
console.log("c-calendar-decided-export chromium: passed");
