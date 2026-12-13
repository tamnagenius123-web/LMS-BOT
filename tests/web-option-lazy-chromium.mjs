// DP04.18: the built document carries the options the student is not using as inert text and evaluates one only when it
// is chosen, without eval or new Function (an inline <script> element, so a future CSP can allow it by hash).
//   node apps/web/build.mjs && node --import tsx tests/web-option-lazy-chromium.mjs
// Opened from disk (file://, the preview story) so the single-document property is exercised too. Nothing leaves the machine.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LAZY_OPTIONS } from "../apps/web/src/options/lazy.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const file = new URL("../apps/web/dist/index.html", import.meta.url);
const html = await readFile(file, "utf8");

// The executable script is the core + option C; a, b and d ride along as data, never parsed as JavaScript on load.
const inert = [...html.matchAll(/<script type="text\/x-lms-option" data-lms-option="([a-z])">/g)].map(m => m[1]).sort();
assert.deepEqual(inert, ["a", "b", "d"], "options a, b and d are carried inert");
assert.doesNotMatch(html, /new Function\(|\beval\(/, "no eval or new Function in the document");
// DP04.24's CSP hashes scripts typed text/x-lms-option; no payload may hide in a generic text/plain block.
assert.doesNotMatch(html, /<script type="text\/plain"/, "no text/plain script blocks");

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
  // Under a hash-only CSP (DP04.24's rule: sha256 of every script typed empty or text/x-lms-option, nothing else — no
  // unsafe-inline, unsafe-eval, blob: or strict-dynamic), activation by a byte-identical inline script is allowed.
  const hashes = [...html.matchAll(/<script(?: type="(?:text\/x-lms-option)"[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map(m => `'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
  assert.equal(hashes.length, 4, "the main bundle and three option payloads");
  const csp = `default-src 'self'; script-src ${hashes.join(" ")}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route("**/*", route => new URL(route.request().url()).origin === "https://csp.invalid"
    ? route.fulfill({ contentType: "text/html;charset=utf-8", headers: { "content-security-policy": csp }, body: html }) : route.abort());
  const page = await context.newPage(), violations = [];
  // Script violations only: preview deliberately keeps remote web fonts (the live URL drops them), which font-src blocks here.
  page.on("console", m => { if (/Content Security Policy/i.test(m.text()) && /script/i.test(m.text())) violations.push(m.text().slice(0, 200)); });
  await page.goto("https://csp.invalid/?mode=preview&onboarding=0");
  await page.locator("#app").filter({ hasText: /\S/ }).first().waitFor();
  for (const id of ["a", "b", "d"]) {
    const toggle = page.locator(".lms-switcher__toggle");
    if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
    await page.locator(`.lms-switcher__opt[data-option="${id}"]`).click();
    await page.waitForFunction(v => document.documentElement.dataset.option === v, id);
  }
  assert.deepEqual(await page.evaluate(() => Object.keys(globalThis.__lmsOptionLoaded ?? {}).sort()), ["a", "b", "d"]);
  assert.deepEqual(violations, [], "no script-src violation under the hash-only policy");
  await context.close();
  console.log("PASS lazy options: a, b and d inert on load, evaluated once each on switch at 390 and 1440, no page errors; activation allowed under a hash-only CSP.");
} finally { await browser.close(); }
