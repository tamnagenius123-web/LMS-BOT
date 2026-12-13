// DP04.17 (from DP04.15's contrast audit): a slow first connection read must not flash the wrong theme. bootLive waits
// up to FIRST_READ_WAIT_MS for /api/student/connection before boot() applies the theme, so the stored choice (and the
// ?theme= override) is applied before that wait. Run after `node apps/web/build.mjs` (local Chromium, not in CI):
//   node --import tsx tests/live-boot-theme-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://boot-theme.invalid";
const CASES = [
  // [label, query, stored theme, system scheme, expected data-theme before boot]
  ["?theme=dark override", "theme=dark", null, "light", "dark"],
  ["?theme=light override over a dark system", "theme=light", null, "dark", "light"],
  ["stored 다크", "", "dark", "light", "dark"],
  ["stored 라이트 over a dark system", "", "light", "dark", "light"],
  ["system dark with no choice", "", null, "dark", "dark"],
];
const browser = await chromium.launch({ headless: true });
let failed = 0;
try {
  for (const [label, query, stored, scheme, want] of CASES) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, serviceWorkers: "block" });
    const net = await mountLiveApp(context, { html, origin });
    net.fail(["/api/student/*"], "hang"); // the first read never answers: the page sits in its pre-boot wait
    if (stored) await context.addInitScript(t => { try { localStorage.setItem("lms-bot.v1.theme", t); } catch { /* blocked */ } }, stored);
    const page = await context.newPage();
    await page.goto(`${origin}/?onboarding=0${query ? "&" + query : ""}#today`);
    await page.waitForTimeout(300);
    const got = await page.evaluate(() => document.documentElement.dataset.theme ?? "unset");
    const ok = got === want;
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"} ${label}: data-theme before boot = ${got} (want ${want})`);
    await context.close();
  }
} finally { await browser.close(); }
assert.equal(failed, 0, `${failed} case(s) flashed the wrong theme`);
