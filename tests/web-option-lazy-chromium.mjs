// DP04.18: the built document carries the options the student is not using as inert text and evaluates one only when it
// is chosen, without eval or new Function (an inline <script> element, so a future CSP can allow it by hash).
//   node apps/web/build.mjs && node --import tsx tests/web-option-lazy-chromium.mjs
// Opened from disk (file://, the preview story) so the single-document property is exercised too. Nothing leaves the machine.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LAZY_OPTIONS } from "../apps/web/src/options/lazy.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const file = new URL("../apps/web/dist/index.html", import.meta.url);
const html = await readFile(file, "utf8");

// The executable script is the core + option C; a, b and d ride along as data, never parsed as JavaScript on load.
const inert = [...html.matchAll(/<script type="text\/plain" data-lms-option="([a-z])">/g)].map(m => m[1]).sort();
assert.deepEqual(inert, ["a", "b", "d"], "options a, b and d are carried inert");
assert.doesNotMatch(html, /new Function\(|\beval\(/, "no eval or new Function in the document");

const browser = await chromium.launch({ headless: true, args: ["--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1 });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(file.href + "?onboarding=0");
    await page.locator("#app").filter({ hasText: /\S/ }).first().waitFor();
    assert.deepEqual(await page.evaluate(() => Object.keys(globalThis.__lmsOptionLoaded ?? {}).sort()), [], "nothing extra evaluated on load");
    for (const id of ["a", "b", "d", "c", "a"]) {
      const toggle = page.locator(".lms-switcher__toggle");
      if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
      await page.locator(`.lms-switcher__opt[data-option="${id}"]`).click();
      await page.waitForFunction(v => document.documentElement.dataset.option === v, id);
      await page.locator("#app").filter({ hasText: /\S/ }).first().waitFor();
      assert.equal(await page.locator("#lms-option-css").getAttribute("data-option"), id);
      assert.ok((await page.locator("#lms-option-css").textContent()).length > 1000, `option ${id} brought its stylesheet`);
      if (await toggle.getAttribute("aria-expanded") === "true") await page.keyboard.press("Escape");
    }
    assert.deepEqual(await page.evaluate(() => Object.keys(globalThis.__lmsOptionLoaded ?? {}).sort()), ["a", "b", "d"]);
    // The chooser label shown before loading is the option's own name.
    assert.deepEqual(await page.evaluate(() => Object.entries(globalThis.__lmsOptionLoaded).map(([k, o]) => [k, o.name]).sort()),
      [...LAZY_OPTIONS].map(([k, n]) => [k, n]).sort());
    assert.equal(await page.locator('script[data-lms-option-loaded]').count(), 3, "each option was evaluated once, by an inline script element");
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS lazy options: a, b and d inert on load, evaluated once each on switch at 390 and 1440, no page errors.");
} finally { await browser.close(); }
