// BA10 × DP04.5 agreement (#833): the option C settings browser-status card and the connection panel's handoff box read
// the same GET /api/student/login-handoff and must never show contradictory states for the same lease. Built app
// (node apps/web/build.mjs first), stubbed gateway answers, synthetic only, at 1440 and 390:
//   node tests/browser-status-agreement-chromium.mjs
// open lease → card says 로그인 필요 with the same KST deadline the handoff box shows; cancel in the box → the card's next
// scheduled read says the same 인계를 취소했어요 and never a completed state.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://browser-status.invalid", loginId = "synthetic-agreement-student";
const connection = { state: "needs_user_action", loginId, credential: "absent",
  verification: { status: "needs_user_action", reason: "합성 학교가 추가 인증을 요구했어요." },
  collection: { status: "not_started", reason: null }, updatedAt: null };
const lease = state => ({ state, handoffId: "synthetic-lease", reason: "needs_user_action", detail: "합성 학교가 추가 인증을 요구했어요.",
  openedAt: "2099-01-05T01:00:00Z", deadline: "2099-01-05T01:30:00Z", browserAttached: false });

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    let leaseState = "open";
    const errors = [];
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: html });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: connection });
      if (url.pathname === "/api/student/login-handoff" && request.method() === "GET") return route.fulfill({ json: lease(leaseState) });
      if (url.pathname === "/api/student/login-handoff/cancel") { leaseState = "cancelled"; return route.fulfill({ json: { status: "cancelled", handoff: lease("cancelled") } }); }
      return route.fulfill({ status: 404, json: { status: "not_found" } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    page.on("pageerror", e => errors.push(e.message));
    await page.clock.install({ time: new Date("2099-01-05T01:10:00Z") });
    await page.goto(origin + "/?onboarding=0#settings");

    const card = page.locator("#c-set-browser .bs-pane");
    await card.and(page.locator('[data-state="waiting_auth"]')).waitFor();
    assert.match(await card.textContent(), /1\/5\(월\) 10:30까지/, `${width}: card shows the KST deadline`);
    assert.equal(await card.locator(".tag.ok").count(), 0, `${width}: an open lease is never complete`);

    // The connection panel's handoff box, opened the way a student does.
    const panel = page.locator("#live-connection");
    await panel.getByRole("button", { name: "학교 사이트에서 로그인 마치기" }).click();
    const box = panel.getByRole("group", { name: "학교 로그인 이어서 하기" });
    await box.getByText("1/5(월) 10:30까지 이어서 진행할 수 있어요.", { exact: true }).waitFor();
    await box.getByText("학교 사이트에서 로그인을 마쳐 주세요", { exact: true }).waitFor();
    assert.match(await card.textContent(), /학교 사이트에서 로그인을 마쳐 주세요/, `${width}: both ask for the school login`);

    await box.getByRole("button", { name: "인계 취소" }).click();
    await box.getByText("인계를 취소했어요.", { exact: true }).waitFor();
    await page.clock.fastForward(31_000); // the card's scheduled re-read
    await page.locator('#c-set-browser .bs-pane[data-state="failed"]').waitFor();
    assert.match(await card.textContent(), /인계를 취소했어요/, `${width}: the card agrees the lease was cancelled`);
    assert.equal(await page.locator("#c-set-browser .tag.ok").count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS BA10 × DP04.5: settings card and connection handoff box agree on an open lease (same KST deadline, both ask for the school login) and on cancellation, at 1440 and 390");
} finally { await browser.close(); }
