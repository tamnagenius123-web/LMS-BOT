// DP04.26 · option C with the browser's Back and Forward, in the built app at 1440 and 390.
// Run after `node apps/web/build.mjs` with: node tests/c-back-forward-chromium.mjs
// Views are hash entries (core go()); option C's overlays must take a history entry of their own, so that:
// - Back closes the topmost overlay first, keeps the view and returns focus to its opener;
// - Forward does not reopen a dismissed overlay;
// - an overlay closed from its own UI leaves no dead entry behind;
// - a palette row that navigates is one entry that Back undoes.
// Also covered: deep links into every view and sub-route, unknown or malformed hashes, and reload.
// Preview data only; nothing leaves the process.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const origin = "https://fixture.invalid", base = `${origin}/?mode=preview&ui=c&onboarding=0`;
const VIEWS = ["today", "board", "notes", "calendar", "courses", "settings"];

async function session(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  await ctx.route("**/*", r => new URL(r.request().url()).pathname === "/" ? r.fulfill({ contentType: "text/html;charset=utf-8", body: html }) : r.abort());
  const page = await ctx.newPage(); page.setDefaultTimeout(6000);
  const at = async hash => { await page.goto(base + hash); await page.waitForSelector("#c-app"); await page.waitForTimeout(200); };
  const view = () => page.evaluate(() => document.querySelector(".view.on")?.getAttribute("data-view") ?? null);
  const hash = () => page.evaluate(() => location.hash);
  const settle = () => page.waitForTimeout(350);
  const back = async () => { await page.goBack({ waitUntil: "commit" }).catch(() => {}); await settle(); };
  const forward = async () => { await page.goForward({ waitUntil: "commit" }).catch(() => {}); await settle(); };
  const palette = () => page.evaluate(() => !!document.querySelector("#c-cmdk:not([hidden]) #c-cmdk-q"));
  const panel = () => page.evaluate(() => document.querySelector("#c-app")?.classList.contains("panel-open") ?? false);
  const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName);
  return { ctx, page, at, view, hash, back, forward, palette, panel, focused, settle };
}

const checks = {
  async views(s) {
    await s.at("#today");
    for (const v of ["board", "notes", "calendar"]) { await s.page.locator(`.nav a[data-view="${v}"], .tabbar a[data-view="${v}"]`).locator("visible=true").first().click(); await s.settle(); }
    assert.equal(await s.view(), "calendar");
    for (const v of ["notes", "board", "today"]) { await s.back(); assert.equal(await s.view(), v, `Back returns to ${v}`); }
    await s.forward(); assert.equal(await s.view(), "board", "Forward redoes the view change");
  },
  async paletteBack(s) {
    await s.at("#today");
    await s.page.locator(".nav a[data-view='board'], .tabbar a[data-view='board']").locator("visible=true").first().click(); await s.settle();
    const opener = s.page.locator("#c-top-search, #c-side-search").locator("visible=true").first();
    const openerId = await opener.getAttribute("id");
    await opener.click(); await s.page.waitForSelector("#c-cmdk-q");
    await s.back();
    assert.equal(await s.palette(), false, "Back closes the palette");
    assert.equal(await s.view(), "board", "Back with the palette open keeps the view");
    assert.equal(await s.focused(), openerId, "focus returns to the palette's opener");
    await s.forward();
    assert.equal(await s.palette(), false, "Forward does not reopen a dismissed palette");
    assert.equal(await s.view(), "board");
    await s.back();
    assert.equal(await s.view(), "today", "the next Back leaves the view, no dead entry");
  },
  async paletteEscape(s) {
    await s.at("#today");
    await s.page.locator(".nav a[data-view='board'], .tabbar a[data-view='board']").locator("visible=true").first().click(); await s.settle();
    await s.page.keyboard.press("Control+k"); await s.page.waitForSelector("#c-cmdk-q");
    await s.page.keyboard.press("Escape"); await s.settle();
    assert.equal(await s.palette(), false);
    await s.back();
    assert.equal(await s.view(), "today", "after Esc closed the palette, one Back leaves the view (no dead entry)");
  },
  async paletteNavigates(s) {
    await s.at("#today");
    await s.page.keyboard.press("Control+k"); await s.page.waitForSelector("#c-cmdk-q");
    await s.page.keyboard.type("보드"); await s.page.keyboard.press("Enter"); await s.settle();
    assert.equal(await s.view(), "board", "the chosen row navigates");
    assert.equal(await s.palette(), false);
    await s.back();
    assert.equal(await s.view(), "today", "Back undoes the palette's navigation");
    assert.equal(await s.palette(), false, "and does not reopen the palette");
  },
  async panelBack(s, width) {
    await s.at("#today");
    await s.page.locator(".nav a[data-view='notes'], .tabbar a[data-view='notes']").locator("visible=true").first().click(); await s.settle();
    await s.page.locator("#c-think").click(); await s.settle();
    assert.equal(await s.panel(), true);
    if (width > 760) {
      // the desktop panel is docked beside the page, not over it: it takes no history entry, so Back is the view's
      await s.back();
      assert.equal(await s.view(), "today", "with the docked panel open, Back changes the view (no entry added)");
      assert.equal(await s.panel(), true, "the docked panel stays");
      return;
    }
    await s.back();
    assert.equal(await s.panel(), false, "Back closes the agent sheet");
    assert.equal(await s.view(), "notes", "Back with the agent sheet open keeps the view");
    assert.equal(await s.focused(), "c-think", "focus returns to the sheet's opener");
    await s.forward();
    assert.equal(await s.panel(), false, "Forward does not reopen the agent sheet");
    await s.back();
    assert.equal(await s.view(), "today", "the next Back leaves the view, no dead entry");
  },
  async deepLinks(s) {
    for (const h of [...VIEWS.map(v => "#" + v), "#notes/memo1", "#notes/study", "#settings/workspace"]) {
      await s.at(h);
      assert.equal(await s.view(), h.slice(1).split("/")[0], `${h} lands on its view`);
      assert.equal(await s.palette(), false); assert.equal(await s.panel(), false);
    }
    for (const h of ["#nope", "#%E0%A4%A", "#/", "#board%2F..%2F"]) {
      await s.at(h);
      assert.equal(await s.view(), "today", `${h} lands on the named default (오늘)`);
    }
  },
  async reload(s) {
    await s.at("#calendar");
    await s.page.keyboard.press("Control+k"); await s.page.waitForSelector("#c-cmdk-q");
    await s.page.reload(); await s.page.waitForSelector("#c-app"); await s.settle();
    assert.equal(await s.view(), "calendar", "reload keeps the view");
    assert.equal(await s.palette(), false, "reload does not bring back an overlay");
    await s.back();
    assert.notEqual(await s.view(), "calendar", "the overlay's entry does not survive a reload as a dead Back step");
  },
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const failures = [];
try {
  for (const width of [1440, 390]) for (const [name, run] of Object.entries(checks)) {
    const s = await session(browser, width);
    try { await run(s, width); console.log(`ok   ${name} @${width}`); }
    catch (error) { const m = error.message.split("\n")[0]; failures.push(`${name} @${width}: ${m}`); console.log(`FAIL ${name} @${width}: ${m}`); }
    finally { await s.ctx.close(); }
  }
} finally { await browser.close(); }
assert.deepEqual(failures, [], "Back and Forward behave in option C");
console.log("PASS DP04.26 option C Back/Forward at 1440 and 390: views, palette (Back, Esc, navigating row), agent panel, deep links, unknown hashes, reload");
