// DP04.17 (with DP04.26's core/back.ts): core's own dialogs under option C and the browser's Back/Forward, at 1440
// and 390, in the built app. Run after `node apps/web/build.mjs`:
//   node --import tsx tests/c-core-dialog-back-chromium.mjs
// The dialogs: 원문 보기 (#lms-source-dialog, preview), 연결 (#lms-connections-dialog, preview) and the connection
// gate sheet (ctx.ui.openConnect, live 'reauth'). For each:
//   back     Back closes it, keeps the view and returns focus to its opener
//   forward  Forward does not reopen it
//   ui       closed from its own UI (Esc), it leaves no dead entry: the next Back leaves the view
// Synthetic data only; nothing leaves the process.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://core-back.invalid";
const rows = [];
const record = (name, ok, detail = "") => { rows.push(ok); if (!ok) console.log(`FAIL ${name}${detail ? "  — " + detail : ""}`); };

/** Each dialog: how to reach it, how to open it, how to tell it is open. */
const DIALOGS = {
  source: { mode: "preview", from: "board", at: "today", open: p => p.locator("#v-today [data-src]").locator("visible=true").first(),
    isOpen: p => p.evaluate(() => !!document.querySelector("#lms-source-dialog")?.open) },
  connections: { mode: "preview", from: "board", at: "today", desktop: true, open: p => p.locator("#c-acct"),
    isOpen: p => p.evaluate(() => !!document.querySelector("#lms-connections-dialog")?.open) },
  gate: { mode: "live", from: "board", at: "today", open: p => p.locator("#c-n-go"),
    isOpen: p => p.evaluate(() => !!document.querySelector('[data-mode="sheet"]:not([hidden]), .lms-gate-sheet:not([hidden])')
      || [...document.querySelectorAll("[aria-modal=true]")].some(e => e.checkVisibility())) },
};

const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) for (const [key, d] of Object.entries(DIALOGS)) {
    if (d.desktop && width < 761) continue;
    for (const exit of ["back", "ui"]) {
      const name = `${key}-${exit}-${width}`;
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
      if (d.mode === "live") await mountLiveApp(context, { html, origin, scenario: "reauth" });
      else await context.route("**/*", r => new URL(r.request().url()).pathname === "/" ? r.fulfill({ contentType: "text/html;charset=utf-8", body: html }) : r.abort());
      const page = await context.newPage(); page.setDefaultTimeout(6000);
      const settle = () => page.waitForTimeout(400);
      const view = () => page.evaluate(() => document.querySelector(".view.on")?.getAttribute("data-view") ?? null);
      try {
        const q = d.mode === "preview" ? "mode=preview&ui=c&onboarding=0" : "onboarding=0";
        await page.goto(`${origin}/?${q}#${d.from}`); await page.waitForSelector("#c-app"); await settle();
        await page.evaluate(v => { location.hash = v; }, d.at); await page.waitForTimeout(1200);
        const opener = d.open(page);
        await opener.focus(); await page.keyboard.press("Enter"); await settle();
        record(`${name} opens`, await d.isOpen(page));
        if (exit === "back") {
          await page.goBack({ waitUntil: "commit" }).catch(() => {}); await settle();
          record(`${name} back: Back closes the dialog`, !(await d.isOpen(page)));
          record(`${name} back: Back keeps the view`, (await view()) === d.at, String(await view()));
          record(`${name} back: focus returns to the opener`, await opener.evaluate(e => e === document.activeElement).catch(() => false),
            await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
          await page.goForward({ waitUntil: "commit" }).catch(() => {}); await settle();
          record(`${name} forward: Forward does not reopen it`, !(await d.isOpen(page)));
        } else {
          await page.keyboard.press("Escape"); await settle();
          record(`${name} ui: Esc closes the dialog`, !(await d.isOpen(page)));
          await page.goBack({ waitUntil: "commit" }).catch(() => {}); await settle();
          record(`${name} ui: no dead entry, the next Back leaves the view`, (await view()) === d.from, String(await view()));
        }
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok · ${failed} failed`);
assert.equal(failed, 0);
