// DP04.2 (#859 on option C): the ⌘K palette and the ⌘J panel give keyboard focus back to their opener on every close,
// keep Tab inside while modal, and the live shell follows core's agent and usage reads. Build apps/web first; the
// student API is synthetic and same-origin (nothing reaches a gateway).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-shell-focus.invalid";
const course = { id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule: "화 3-4", room: null };

function routes(page, { generation }) {
  return page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
    if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: generation, tasks: [] } });
    if (url.pathname === "/api/student/usage") return route.fulfill({ json: { day: "2026-09-15", metered: true, spentUSD: 1.5, heldUSD: 0.2, capUSD: 3, capSource: "explicit", capReached: false,
      byRoute: { generation: 1, transcription: 0.5 } } });
    return route.fulfill({ status: 503, json: {} });
  });
}
const active = page => page.evaluate(() => {
  const a = document.activeElement;
  return a ? (a.id || a.getAttribute("data-close") !== null && "[data-close]" || a.tagName) : null;
});

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
let checks = 0;
try {
  for (const width of [1440, 390]) {
    for (const generation of [true, false]) {
      const ctx = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 }, serviceWorkers: "block" });
      try {
        const page = await ctx.newPage(); page.setDefaultTimeout(8000);
        const errors = []; page.on("pageerror", e => errors.push(String(e)));
        await routes(page, { generation });
        await page.goto(origin + "/?ui=c&onboarding=0#today");
        await page.locator("#c-top-search").waitFor();
        await page.waitForFunction(() => !/확인 중/.test(document.querySelector("#c-acct-sub")?.textContent ?? "확인 중"));
        const scrim = page.locator("#c-cmdk");

        // ⌘K from a focused button: input takes focus, Tab stays inside, Esc gives focus back to the button
        await page.locator("#c-top-search").focus();
        await page.keyboard.press("Enter");
        await page.locator("#c-cmdk-q").waitFor();
        assert.equal(await active(page), "c-cmdk-q");
        await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
        assert.equal(await active(page), "c-cmdk-q", "Tab must not leave the modal palette");
        assert.equal(await page.locator(".cmdk[role=dialog][aria-modal=true]").getAttribute("aria-label"), "찾기 · 실행 · 묻기");
        assert.ok(await page.locator("#c-cmdk-q").getAttribute("aria-activedescendant"), "the selected option is announced");
        // live asks: real paths when core says generation is ready, else listed but disabled with core's reason
        const quiz = page.locator(".cmdk-row", { hasText: "강의 노트로 보드 퀴즈 제안 받기" });
        assert.equal(await quiz.getAttribute("aria-disabled"), generation ? null : "true");
        if (!generation) assert.match(await quiz.innerText(), /준비 전|연결 전/); // core's reason, verbatim
        assert.equal(await page.locator(".cmdk-row", { hasText: "에이전트에게 묻기" }).count(), 0, "no toast-only ask row");
        await page.keyboard.press("Escape");
        await scrim.waitFor({ state: "hidden" });
        assert.equal(await active(page), "c-top-search", "Esc restores focus to the opener");

        // ⌘K by shortcut from the agent pill, closed by an outside click → focus back on the pill
        await page.locator("#c-think").focus();
        await page.keyboard.press("Control+k");
        await page.locator("#c-cmdk-q").waitFor();
        await page.mouse.click(4, width > 500 ? 880 : 830);
        await scrim.waitFor({ state: "hidden" });
        assert.equal(await active(page), "c-think", "an outside click restores focus to the opener");

        // a chosen row closes the palette and its action owns focus from there (here: 설정)
        await page.locator("#c-top-search").focus(); await page.keyboard.press("Enter");
        await page.locator("#c-cmdk-q").fill("설정");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => location.hash === "#settings");
        assert.notEqual(await active(page), "BODY", "focus never falls to <body> after an action row");
        await page.goto(origin + "/?ui=c&onboarding=0#today");
        await page.locator("#c-think").waitFor();

        // ⌘J from the pill: focus moves into the panel; on a phone it is a modal sheet that keeps Tab inside
        await page.locator("#c-think").focus();
        await page.keyboard.press("Enter");
        await page.locator("#c-app.panel-open").waitFor();
        assert.equal(await active(page), "[data-close]", "the panel takes focus on open");
        const panel = page.locator("#c-apanel");
        assert.equal(await panel.getAttribute("role"), width > 760 ? null : "dialog");
        if (width <= 760) {
          for (let i = 0; i < 40; i++) {
            await page.keyboard.press("Tab");
            assert.ok(await page.evaluate(() => !!document.activeElement?.closest("#c-apanel")), `Tab ${i} left the phone sheet`);
          }
        }
        // the pill and the panel follow core's agent read (never 연결 전 while generation is ready)
        const now = await panel.locator(".ap-sec").first().innerText();
        if (generation) assert.doesNotMatch(now, /연결 전|준비 전/); else assert.match(now, /에이전트 준비 전/); // tasks read, generation off
        // usage: spent against the daily cap on the meter, with core's figures only
        const meter = panel.locator("[role=meter]");
        assert.equal(await meter.getAttribute("aria-valuenow"), "50");
        assert.match(await meter.getAttribute("aria-valuetext"), /정산 US\$1\.50 · 예약 US\$0\.20 · 일일 한도 US\$3\.00/);
        await page.keyboard.press("Escape");
        await page.locator("#c-app:not(.panel-open)").waitFor();
        assert.equal(await panel.getAttribute("inert"), "");
        assert.equal(await active(page), "c-think", "Esc on the panel restores focus to the pill");
        assert.deepEqual(errors, []);
        checks++;
      } finally { await ctx.close(); }
    }
  }
  console.log(`PASS: option C ⌘K and ⌘J restore focus, trap Tab while modal and follow core's agent and usage reads (${checks}/4 width × agent cases).`);
} finally { await browser.close(); }
