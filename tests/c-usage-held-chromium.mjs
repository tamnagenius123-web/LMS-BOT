// DP04.2: option C's usage meter draws the reserved (not yet settled) amount as its own segment and label, beside the
// settled spend and the daily cap, in ⌘J and 설정 at 1440 and 390, light and dark, with and without reduced motion.
// Without a reserved figure nothing is drawn for it. Build apps/web first; the student API is synthetic, same-origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-usage-held.invalid";

async function open(browser, { width, dark, reduced, usage }) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", colorScheme: dark ? "dark" : "light", reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
    if (url.pathname === "/api/student/usage") return route.fulfill({ json: usage });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`${origin}/?ui=c&onboarding=0${dark ? "&theme=dark" : ""}#settings`);
  return { ctx, page, errors };
}
const READING = { day: "2026-09-15", metered: true, spentUSD: 1.5, heldUSD: 0.3, capUSD: 3, capSource: "explicit", capReached: false, byRoute: { generation: 1.5 } };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
let n = 0;
try {
  for (const width of [1440, 390]) for (const dark of [false, true]) for (const reduced of [false, true]) {
    const { ctx, page, errors } = await open(browser, { width, dark, reduced, usage: READING });
    try {
      const meter = page.locator("#v-settings [role=meter][aria-label='오늘 사용량']");
      await meter.waitFor();
      assert.match(await meter.getAttribute("aria-valuetext"), /정산 US\$1\.50 · 예약 US\$0\.30 · 일일 한도 US\$3\.00/);
      const seg = meter.locator("span.held");
      const box = await seg.boundingBox(), whole = await meter.boundingBox();
      assert.ok(box && whole && Math.abs(box.width / whole.width - 0.1) < 0.02, `reserved segment ≈ 10% (${box?.width}/${whole?.width})`);
      assert.ok(box.x > whole.x + whole.width * 0.45, "after the settled segment");
      const look = await seg.evaluate(el => getComputedStyle(el).backgroundImage);
      assert.match(look, /repeating-linear-gradient/, "hatched, so it reads apart from the settled fill without colour alone");
      const legend = page.locator("#v-settings .use-held");
      assert.match(await legend.innerText(), /예약\s*US\$0\.30/);
      const { color, bg } = await legend.locator(".num").evaluate(el => ({ color: getComputedStyle(el).color, bg: getComputedStyle(document.body).backgroundColor }));
      assert.notEqual(color, bg, "the reserved figure is visible on the page surface");
      assert.match(await page.locator("#v-settings .use-l").innerText(), /남음\s*US\$1\.20/);
      // the same meter in ⌘J
      await page.keyboard.press("Control+j");
      await page.locator("#c-apanel span.held").waitFor();
      assert.deepEqual(errors, []);
      n++;
    } finally { await ctx.close(); }
  }
  // no reserved figure from the server (unmetered day): nothing is drawn for it, no zero
  const { ctx, page } = await open(browser, { width: 1440, usage: { day: "2026-09-15", metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} } });
  try {
    await page.locator("#v-settings .use").first().waitFor();
    assert.equal(await page.locator("#v-settings span.held, #v-settings .use-held").count(), 0);
  } finally { await ctx.close(); }
  console.log(`PASS: option C draws the reserved amount as its own segment and label (${n}/8 width × theme × motion), and nothing without one.`);
} finally { await browser.close(); }
