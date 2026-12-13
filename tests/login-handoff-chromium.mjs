// DP04.5 (#833): the school-login handoff in the built connection panel, keyboard only, at 1440 and 390, against stubbed
// gateway answers (synthetic only; nothing leaves the page's origin). Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/login-handoff-chromium.mjs
// needs_user_action → Tab to 학교 사이트에서 로그인 마치기 → Enter: the lease is read, then opened, its reason and KST deadline
// shown, focus on the emptied password field → type → Enter (로그인을 마쳤어요): one resume with the typed credentials and
// no connect → not_verified keeps the lease and says so → resumed reads the connection again and lands focus on it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://login-handoff.invalid", loginId = "synthetic-handoff-student";
const view = patch => ({ state: "needs_user_action", loginId, credential: "absent",
  verification: { status: "needs_user_action", reason: "합성 학교가 추가 인증을 요구했어요." },
  collection: { status: "not_started", reason: null }, updatedAt: null, ...patch });
const lease = state => ({ state, handoffId: "synthetic-lease", reason: "needs_user_action", detail: "합성 학교가 추가 인증을 요구했어요.",
  openedAt: "2099-01-05T01:00:00Z", deadline: "2099-01-05T01:30:00Z", browserAttached: false });

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    let connection = view(), resumeAnswer = "not_verified", opened = false;
    const posts = [], errors = [];
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: html });
      if (request.method() === "POST") posts.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: connection });
      if (url.pathname === "/api/student/login-handoff" && request.method() === "GET")
        return route.fulfill({ json: opened ? lease("open") : { ...lease("none"), state: "none", handoffId: null, reason: null, detail: null, openedAt: null, deadline: null } });
      if (url.pathname === "/api/student/login-handoff") { opened = true; return route.fulfill({ json: { status: "open", handoff: lease("open") } }); }
      if (url.pathname === "/api/student/login-handoff/resume") {
        if (resumeAnswer === "resumed") connection = view({ state: "connected", credential: "sealed", verification: { status: "verified", reason: null } });
        return route.fulfill({ status: resumeAnswer === "resumed" ? 200 : 409,
          json: { status: resumeAnswer, handoff: lease(resumeAnswer === "resumed" ? "resumed" : "open") } });
      }
      return route.fulfill({ status: 404, json: { status: "not_found" } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6_000);
    page.on("pageerror", e => errors.push(e.message));
    const panel = page.locator("#live-connection");
    const active = () => page.evaluate(() => ({ name: document.activeElement?.getAttribute("name"), text: document.activeElement?.textContent?.trim() }));
    await page.goto(origin + "/?onboarding=0#settings");
    await panel.getByText("학교 로그인을 직접 마쳐 주세요.", { exact: true }).waitFor();

    // Keyboard only: Tab until the handoff button has focus, then Enter.
    let reached = false;
    for (let i = 0; i < 120 && !reached; i++) { await page.keyboard.press("Tab"); reached = (await active()).text === "학교 사이트에서 로그인 마치기"; }
    assert.ok(reached, `${width}: Tab reaches 학교 사이트에서 로그인 마치기`);
    await page.keyboard.press("Enter");
    const box = panel.getByRole("group", { name: "학교 로그인 이어서 하기" });
    await box.getByText("1/5(월) 10:30까지 이어서 진행할 수 있어요.", { exact: true }).waitFor();
    await box.getByText("합성 학교가 추가 인증을 요구했어요.", { exact: true }).waitFor();
    assert.equal((await active()).name, "password", `${width}: focus lands on the password field`);
    assert.equal(await panel.getByLabel("LMS 아이디", { exact: true }).inputValue(), loginId);
    assert.equal(await panel.locator("input[type=password]").count(), 1, "still one password field");
    assert.equal(await panel.locator("input[type=password]").getAttribute("autocomplete"), "current-password");
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/handoff-${width}-open.png` });

    // Tab order inside the form after the password: 로그인을 마쳤어요 then 취소.
    await page.keyboard.press("Tab"); assert.equal((await active()).text, "로그인을 마쳤어요");
    await page.keyboard.press("Tab"); assert.equal((await active()).text, "취소");
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Shift+Tab");
    assert.equal((await active()).name, "password");

    // not_verified: the lease stays, the alert says so, focus back on the password field.
    await page.keyboard.type("synthetic-wrong");
    await page.keyboard.press("Enter");
    await panel.getByText(/학교 로그인이 아직 확인되지 않았어요/).waitFor();
    assert.equal((await active()).name, "password");
    assert.equal(await panel.locator("input[type=password]").inputValue(), "");

    // resumed: the connection is read again and focus lands on its headline.
    resumeAnswer = "resumed";
    await page.keyboard.type("synthetic-right");
    await page.keyboard.press("Enter");
    await panel.getByText(`${loginId} 계정이 연결되어 있어요.`, { exact: true }).waitFor();
    assert.equal((await active()).text, `${loginId} 계정이 연결되어 있어요.`);
    assert.equal(await box.isVisible(), false);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/handoff-${width}-resumed.png` });

    const handoffPosts = posts.filter(p => /^\/api\/student\/(login-handoff|connect$)/.test(p.path));
    assert.deepEqual(handoffPosts.map(p => p.path), ["/api/student/login-handoff", "/api/student/login-handoff/resume", "/api/student/login-handoff/resume"],
      "one open, two resumes, never a connect");
    assert.deepEqual(handoffPosts[1].body, { kind: "credentials", loginId, password: "synthetic-wrong" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `${width}: no horizontal overflow (${overflow})`);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`PASS ${width}: handoff open → not_verified → resumed, keyboard only, one password field, no connect`);
  }
} finally {
  await browser.close();
}
