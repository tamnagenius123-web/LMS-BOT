// DP04.11 (#859): the v3 option shells' keyboard and narrow-width behaviour, options a–d.
//   1. closing the ⌘K palette (Esc) gives focus back to what had it (a focused control, or the button that opened it);
//      opened with focus on <body>, focus lands in the app, never on <body> (WCAG 2.4.3)
//   2. option b's agent panel closes on Esc like a, c and d; at 760px and below it is a sheet with a scrim that also
//      closes it, and focus returns to the control that opened it
//   3. option b: 설정 → 이름표 다시 보기 → 오늘 straight away raises no error (a skipped view transition) and lands on 오늘
//   4. at 360 the top bar's view name stays on one line and every top-bar control stands inside the viewport
// Build apps/web first. The page is served from an .invalid origin; every API call answers 503 (nothing leaves).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://option-shell-keyboard.invalid";
const OPTIONS = (process.env.OPTIONS ?? "a,b,c,d").split(",");

const shell = {
  a: { opener: "[data-cmdk]", palette: ".cmdk-wrap", bar: ".topbar" },
  b: { opener: "[data-act='cmdk']", palette: "#cmdk", bar: ".topbar" },
  c: { opener: "#c-top-search", palette: "#c-cmdk", bar: ".topbar" },
  d: { opener: "#d-open-cmd, #d-open-cmd-m", palette: "#d-cmd", bar: ".top" },
};

async function open(browser, { option, width, height = width > 500 ? 900 : 780, mode = "live", view = "today", stage = false }) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`${origin}/?ui=${option}&mode=${mode}${stage ? "" : "&onboarding=0"}&drop=0#${view}`);
  if (stage) { await page.getByRole("button", { name: "안내 건너뛰기" }).click(); await page.waitForFunction(() => !document.querySelector("#lms-onboarding:not([hidden])")); }
  await page.locator(`${shell[option].bar}`).first().waitFor();
  await page.waitForTimeout(600);
  return { ctx, page, errors };
}
/** In-page: a short name for the focused element. */
const focused = page => page.evaluate(() => {
  const a = document.activeElement;
  if (!a || a === document.body) return "BODY";
  return a.id ? "#" + a.id : `${a.tagName.toLowerCase()}[${a.getAttribute("aria-label") ?? a.textContent.trim().slice(0, 12)}]`;
});
const paletteGone = (page, option) => page.waitForFunction(sel => {
  const p = document.querySelector(sel);
  return !p || p.hidden || !p.getClientRects().length;
}, shell[option].palette);
const visibleOpener = (page, option) => page.locator(`${shell[option].opener} >> visible=true`).first();

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
let checks = 0;
const failures = [];
const check = async (label, fn) => {
  try { await fn(); checks++; console.log(`ok   ${label}`); } catch (e) { failures.push(label); console.log(`FAIL ${label}: ${e.message.split("\n")[0]}`); }
};
try {
  // 1. the palette gives focus back, every option, 1440 · 390 · 360
  for (const option of OPTIONS) for (const width of [1440, 390, 360]) {
    await check(`palette focus ${option} ${width}`, async () => {
      const { ctx, page, errors } = await open(browser, { option, width });
      try {
        // opened by its button (Enter on it), closed by Esc → focus back on the button
        const opener = visibleOpener(page, option);
        await opener.focus(); const want = await focused(page);
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => document.activeElement?.tagName === "INPUT");
        await page.keyboard.press("Escape"); await paletteGone(page, option);
        assert.equal(await focused(page), want, "Esc gives focus back to the button that opened it");
        // Ctrl+K with focus on <body> → closed with Esc → focus inside the app, not <body>
        await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur());
        assert.equal(await focused(page), "BODY");
        await page.keyboard.press("Control+k");
        await page.waitForFunction(() => document.activeElement?.tagName === "INPUT");
        await page.keyboard.press("Escape"); await paletteGone(page, option);
        const after = await focused(page);
        assert.notEqual(after, "BODY", "focus does not fall to <body>");
        assert.ok(await page.evaluate(() => !!document.activeElement?.closest("#app")), `focus stays in the app (${after})`);
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });
  }

  // 2. option b's agent panel: Esc closes it; below 760px a scrim covers the rest and closes it too
  if (OPTIONS.includes("b")) for (const width of [1440, 390, 360]) {
    await check(`b panel Esc ${width}`, async () => {
      const { ctx, page, errors } = await open(browser, { option: "b", width });
      try {
        const pill = page.locator("#agentStatus");
        const panel = page.locator("#agentPanel");
        await pill.focus(); await page.keyboard.press("Enter");
        await panel.waitFor({ state: "visible" });
        const scrim = page.locator("#agentScrim");
        if (width <= 760) {
          await scrim.waitFor({ state: "visible" });
          const box = await scrim.boundingBox(), pb = await panel.boundingBox();
          assert.ok(box && pb && box.y <= 1 && box.y + box.height >= pb.y, "the scrim covers what is above the sheet");
        } else assert.equal(await scrim.isVisible(), false, "no scrim beside the docked column");
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "hidden" });
        assert.equal(await focused(page), "#agentStatus", "Esc gives focus back to the pill that opened the panel");
        if (width <= 760) {
          await pill.click(); await panel.waitFor({ state: "visible" });
          await page.mouse.click(width / 2, 40); // the scrim above the sheet
          await panel.waitFor({ state: "hidden" });
          assert.equal(await scrim.isVisible(), false);
        }
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });
  }

  // 3. option b: 설정 → 이름표 다시 보기 → 오늘 at once: no AbortError, 오늘 shown
  if (OPTIONS.includes("b")) for (const width of [1440, 390]) for (const mode of ["live", "preview"]) {
    await check(`b settings tour → today ${width} ${mode}`, async () => {
      // the tags are offered after a landing: skip the first-run guide, then 설정 from the nav
      const { ctx, page, errors } = await open(browser, { option: "b", width, mode, stage: true });
      try {
        await page.locator("[data-nav='settings'] >> visible=true").first().click();
        await page.getByRole("button", { name: "이름표 다시 보기" }).click();
        await page.locator("[data-nav='today'] >> visible=true").first().click();
        await page.waitForTimeout(900);
        assert.equal(await page.evaluate(() => location.hash), "#today");
        assert.equal(await page.locator("#b-app").evaluate(() => document.querySelector("[data-view='today'].view")?.hidden), false, "오늘 is shown");
        assert.deepEqual(errors, [], `no page error: ${errors.join(" / ")}`);
      } finally { await ctx.close(); }
    });
  }

  // 4. 360: the view name is one line, every top-bar control is inside the viewport
  for (const option of OPTIONS) for (const mode of ["live", "preview"]) for (const view of ["today", "settings"]) {
    await check(`top bar 360 ${option} ${mode} ${view}`, async () => {
      const { ctx, page } = await open(browser, { option, width: 360, mode, view });
      try {
        const r = await page.evaluate(sel => {
          const bar = document.querySelector(sel);
          const names = [...bar.querySelectorAll("*")].filter(e => !e.children.length && /^(오늘|보드|노트|캘린더|과목|설정)$/.test(e.textContent.trim()) && e.getClientRects().length)
            .map(e => { const lh = parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.6; return { t: e.textContent.trim(), h: e.getBoundingClientRect().height, lh }; });
          const out = [...bar.querySelectorAll("button, a[href]")].filter(e => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length)
            .map(e => ({ n: e.getAttribute("aria-label") ?? e.textContent.trim().slice(0, 12), r: e.getBoundingClientRect() }))
            .filter(x => x.r.width > 0 && (x.r.right > innerWidth + 0.5 || x.r.left < -0.5)).map(x => `${x.n} ${x.r.left.toFixed(0)}–${x.r.right.toFixed(0)}`);
          return { names, out, sw: bar.scrollWidth, w: bar.clientWidth };
        }, shell[option].bar);
        for (const n of r.names) assert.ok(n.h <= n.lh * 1.5, `'${n.t}' on one line (h ${n.h.toFixed(0)}, line ${n.lh.toFixed(0)})`);
        assert.deepEqual(r.out, [], "every top-bar control inside the viewport");
      } finally { await ctx.close(); }
    });
  }
} finally { await browser.close(); }
console.log(`${checks} passed, ${failures.length} failed`);
if (failures.length) { console.log(failures.join("\n")); process.exit(1); }
