// DP04.5 slice 5: the option chooser in live mode on a phone. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/switcher-phone-chromium.mjs
// At 390 the live chooser is a compact letter badge that keeps its full accessible name and stays keyboard reachable;
// at 1440, and in preview, it keeps the full chip. Option C stays the default. Stubbed gateway, synthetic only.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://switcher.invalid";
const connection = { state: "connected", loginId: "synthetic-switcher-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
const overview = { status: "ready", updatedAt: null, courses: [{ id: "2026-2:CSE2010:01", name: "자료구조", schedule: "월 3-4", room: null }] };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const open = async (width, query) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: "block", locale: "ko-KR" });
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: html });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: connection });
      if (url.pathname === "/api/student/overview") return route.fulfill({ json: overview });
      return route.fulfill({ status: 404, json: { status: "not_found" } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${origin}/${query}#today`);
    await page.locator(".lms-switcher__toggle").waitFor();
    return { context, page, errors };
  };
  const toggleBox = page => page.locator(".lms-switcher__toggle").boundingBox();

  // Live, phone: compact, named, reachable, default C.
  {
    const { context, page, errors } = await open(390, "?onboarding=0");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.option), "c", "option C is the default");
    const box = await toggleBox(page);
    assert.ok(box.width <= 44 && box.height <= 44, `compact on a phone: ${box.width}x${box.height}`);
    const toggle = page.getByRole("button", { name: "옵션 C · 크롬", exact: true });
    assert.equal(await toggle.count(), 1, "the badge keeps the full accessible name");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await page.evaluate(() => document.activeElement?.classList.contains("lms-switcher__toggle") ?? false);
    }
    assert.ok(reached, "the chooser is reachable with Tab");
    await page.keyboard.press("Enter");
    const panel = page.locator("#lms-switcher-panel");
    await panel.waitFor();
    const pbox = await panel.boundingBox();
    assert.ok(pbox.x >= 0 && pbox.x + pbox.width <= 390, "the open panel stays on screen");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "radio");
    await page.keyboard.press("Escape");
    assert.equal(await panel.isVisible(), false);
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("lms-switcher__toggle")), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Live, desktop and preview, phone: the full chip as before.
  for (const [width, query] of [[1440, "?onboarding=0"], [390, "?mode=preview&onboarding=0"]]) {
    const { context, page } = await open(width, query);
    const box = await toggleBox(page);
    assert.ok(box.width > 60, `full chip at ${width} ${query}: ${box.width}`);
    await context.close();
  }
  console.log("PASS switcher: compact named badge on live phones (Tab, Enter, Esc), full chip on desktop and preview, C default");
} finally {
  await browser.close();
}
