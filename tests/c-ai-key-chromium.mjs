// DP04.2: option C 설정 · AI 모델 연결 over the student gateway-key routes (synthetic, same-origin). The key is typed
// once, sent as the only body field, emptied from the field, and never present in the page afterwards. Build first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-ai-key.invalid", KEY = "synthetic-test-key-0000";
const connected = { status: "connected", models: ["deepseek-v4.1-flash", "glm-5.3-flash"], credits: { remaining: 3840, quota: 5000, renews: "2026-10-01" } };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(8000);
      let state = { status: "none" }; const posts = [];
      await page.route("**/*", route => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
          verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
        if (url.pathname === "/api/student/ai-key" && req.method() === "GET") return route.fulfill({ json: state });
        if (url.pathname === "/api/student/ai-key") { posts.push(req.postDataJSON()); state = connected; return route.fulfill({ json: state }); }
        if (url.pathname === "/api/student/ai-key/disconnect") { state = { status: "none" }; return route.fulfill({ json: state }); }
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin + "/?ui=c&onboarding=0#settings");
      const pane = page.locator(".set-ai");
      const field = pane.getByLabel("게이트웨이 API 키");
      await field.waitFor();
      assert.equal(await field.getAttribute("type"), "password");
      await field.fill(KEY);
      await pane.getByRole("button", { name: "확인하고 연결" }).click();
      await pane.getByText("연결됨").waitFor();
      assert.deepEqual(posts, [{ key: KEY }]);
      assert.equal(await pane.locator("[role=meter]").getAttribute("aria-valuenow"), "77");
      const dom = await page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll("input")].map(i => i.value).join(""));
      assert.ok(!dom.includes(KEY), "the key never stays in the page");
      await pane.getByRole("button", { name: "연결 끊기" }).click();
      await pane.getByLabel("게이트웨이 API 키").waitFor();
      assert.match(await pane.innerText(), /키 없음/);
    } finally { await ctx.close(); }
  }
  console.log("PASS: option C settings registers the gateway key once, never keeps it in the page, and disconnects (1440, 390).");
} finally { await browser.close(); }
