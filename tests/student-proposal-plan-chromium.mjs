// Offline browser regression for the four live plan renderers over the built student app.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://proposal-plan.invalid";
const browser = await chromium.launch({ executablePath: process.env.LMS_CHROMIUM_BIN, headless: true,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const ui of ["a","b","c","d"]) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      let count = 2, reads = 0;
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/") return route.fulfill({contentType: "text/html", body: html});
        if (url.pathname === "/api/student/connection") return route.fulfill({json: {state: "connected", loginId: "synthetic",
          credential: "sealed", verification: {status: "verified", reason: null}, collection: {status: "not_started", reason: null}, updatedAt: null}});
        if (url.pathname === "/api/student/overview") return route.fulfill({json: {status: "ready", updatedAt: null, courses: []}});
        if (url.pathname === "/api/student/tasks") {
          reads++;
          if (count < 0) return route.fulfill({status: 503, json: {}});
          return route.fulfill({json: {generationReady: false, tasks: Array.from({length: count}, (_, n) => ({
            taskId: String(n), completed: 1, total: 1,
          }))}});
        }
        return route.fulfill({status: 404, json: {}});
      });
      await page.goto(origin + "/?ui=" + ui + "#calendar/plan");
      const label = page.locator("[data-proposal-task-count]");
      await label.waitFor({state: "visible", timeout: 5000});
      assert.equal(await label.textContent(), "최근 제안 작업 2건");
      for (const next of [0, 2, -1]) {
        count = next;
        const read = page.waitForResponse(r => r.url().endsWith("/api/student/tasks"));
        await page.evaluate(() => document.dispatchEvent(new Event("student-proposal-finished")));
        await read;
        await label.waitFor({state: next > 0 ? "visible" : "detached", timeout: 5000});
      }
      const beforePreview = reads;
      await page.goto(origin + "/?mode=preview&ui=" + ui + "#calendar/plan");
      await page.locator("#app > *").first().waitFor({state: "attached"});
      assert.equal(await label.count(), 0); assert.equal(reads, beforePreview);
      console.log("PASS live/empty/unavailable/preview plan " + ui);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
