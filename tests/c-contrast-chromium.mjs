// DP04.15: option C contrast audit over the built live app (not in CI: needs Playwright + Chromium; the CI guard for the
// same pairs is tests/c-contrast-tokens.test.ts). Every view in every live state the DP04.8 helper can produce, in the
// light and dark themes, at 1440 and 390. For every visible element that paints its own text, the text colour (with
// inherited opacity) is composited over the element's effective background (the stack of ancestor background colours)
// and the WCAG 2.1 ratio is checked: 4.5:1, or 3:1 for large text (≥ 24px, or ≥ 18.66px at weight ≥ 700) — 1.4.3.
// A background painted by an image or gradient is not guessed: the pair is reported as UNMEASURED, never as passing.
// Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/c-contrast-chromium.mjs [--themes light,dark] [--widths 1440,390] [--states a,b] [--views a,b] [--out file.json]
// Synthetic data only (DP04.6's full scenario); nothing leaves the page's origin.
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { mountLiveApp } from "./live-failure-injection.mjs";

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://contrast.invalid", NOW = new Date("2026-09-15T01:17:00Z");

const STUDENT = ["/api/student/*"];
/** Empty-but-valid answers for the read endpoints (the same shapes DP04.8's failure-mode run uses). */
const EMPTY = {
  "/api/student/inbox": () => ({ roundId: "test-round-3", sequence: 3, baseline: false, cursor: null,
    courses: FULL_COURSES.map(c => ({ courseKey: c.id, state: "known", items: [] })) }),
  "/api/student/calendar": () => ({ events: [], cursor: null, pending: false }),
  "/api/student/course-notices": () => ({ cursor: null, sources: [] }),
  "/api/student/tasks": () => ({ generationReady: true, tasks: [] }),
  "/api/student/study-drafts": () => ({ drafts: [], cursor: null }),
};
/** The live states: how the network answers while the views are read. `settle` is how long the page gets. */
export const STATES = {
  connected: { settle: 1500 },
  // live/boot.ts waits up to 800 ms for the first connection read before boot() mounts option C; the stored theme is
  // applied before that wait (DP04.17, #1239), so the pre-boot page is measured like any other.
  booting: { settle: 300, apply: net => net.fail(STUDENT, "hang") },
  loading: { settle: 1300, apply: net => net.fail(STUDENT, "hang") },
  empty: { settle: 1500, apply: net => net.fail(Object.keys(EMPTY), "empty", request => EMPTY[new URL(request.url()).pathname]?.() ?? {}) },
  refused: { settle: 1500, apply: net => net.fail(STUDENT, "403") },
  "server-error": { settle: 1500, apply: net => net.fail(STUDENT, "503") },
  offline: { settle: 1500, apply: net => net.fail(STUDENT, "offline") },
};
/** Views and the overlays reached from them. `open` runs after the view settled. */
export const VIEWS = {
  today: {}, courses: {}, calendar: {}, "calendar-month": { hash: "calendar", open: async page => { await page.getByRole("button", { name: /^월$/ }).first().click().catch(() => {}); } },
  board: {}, notes: {}, settings: {},
  palette: { hash: "today", open: async page => { await page.keyboard.press("Control+k"); await page.waitForTimeout(300); } },
};

/** In-page measurement: one row per visible element that paints its own text. */
function measureText() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const cx = cv.getContext("2d", { willReadFrequently: true }), memo = new Map();
  const rgba = c => { if (memo.has(c)) return memo.get(c); cx.clearRect(0, 0, 1, 1); cx.fillStyle = "rgba(0,0,0,0)"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data, v = d[3] ? [d[0], d[1], d[2], d[3] / 255] : [0, 0, 0, 0]; memo.set(c, v); return v; };
  const over = (top, bottom) => [0, 1, 2].map(i => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const hex = c => "#" + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
  const styles = new Map(), style = e => { let v = styles.get(e); if (!v) { v = getComputedStyle(e); styles.set(e, v); } return v; };
  const page = rgba(style(document.body).backgroundColor);
  const rows = [];
  for (const el of document.querySelectorAll("body *")) {
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(" ");
    if (!own || ["SCRIPT", "STYLE", "TITLE"].includes(el.tagName)) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1 || box.bottom < 0 || box.right < 0 || box.top > innerHeight * 4) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
    if (el.closest(".sr, [aria-hidden='true']")) continue;
    // WCAG 1.4.3 exempts inactive components: a disabled control is recorded, not held to the ratio.
    const inactive = !!el.closest(":disabled, [aria-disabled='true']");
    const cs = style(el);
    if (cs.clip === "rect(0px, 0px, 0px, 0px)" || cs.color === "transparent") continue;
    let opacity = 1, painted = null;
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const s = style(e);
      opacity *= +s.opacity;
      if (s.backgroundImage !== "none" && !painted && !layers.some(l => l[3] >= 1)) painted = `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(" ")[0]}`;
      const bg = rgba(s.backgroundColor);
      if (bg[3] > 0 && !layers.some(l => l[3] >= 1)) layers.push(bg);
    }
    let bg = page[3] ? page : [255, 255, 255, 1];
    for (const layer of layers.reverse()) bg = over(layer, bg);
    const fg0 = rgba(cs.color), fg = over([...fg0.slice(0, 3), fg0[3] * opacity], bg);
    const size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700);
    const where = el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${String(el.className?.baseVal ?? el.className).trim() ? "." + String(el.className?.baseVal ?? el.className).trim().split(/\s+/).join(".") : ""}`;
    rows.push({ where, text: own.slice(0, 40), fg: hex(fg), bg: hex(bg), ratio: Math.round(ratio(fg, bg) * 100) / 100, min: inactive ? 0 : large ? 3 : 4.5, painted });
  }
  return rows;
}

const themes = flag("themes", "light,dark").split(","), widths = flag("widths", "1440,390").split(",").map(Number);
const states = flag("states", Object.keys(STATES).join(",")).split(","), views = flag("views", Object.keys(VIEWS).join(",")).split(",");
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const report = [];
try {
  for (const theme of themes) for (const width of widths) for (const state of states) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    const net = await mountLiveApp(context, { html, origin });
    STATES[state].apply?.(net);
    for (const view of views) {
      const page = await context.newPage(), errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.clock.setFixedTime(NOW);
      await page.goto(`${origin}/?onboarding=0&theme=${theme}#${VIEWS[view].hash ?? view}`);
      await page.waitForTimeout(STATES[state].settle);
      await VIEWS[view].open?.(page);
      const rows = await page.evaluate(measureText);
      const theming = await page.evaluate(() => document.documentElement.dataset.theme);
      report.push({ theme, width, state, view, theming, errors, rows, pending: STATES[state].pending ?? null });
      await page.close();
    }
    await context.close();
  }
} finally { await browser.close(); }

// A pair is one (theme, fg, bg, min) colour combination; it is kept with every place it was seen.
const pairs = new Map();
for (const r of report.filter(x => !x.pending)) for (const row of r.rows) {
  const key = `${r.theme} ${row.fg} on ${row.bg} @${row.min}`;
  const p = pairs.get(key) ?? { theme: r.theme, fg: row.fg, bg: row.bg, ratio: row.ratio, min: row.min, painted: row.painted, seen: [] };
  if (p.seen.length < 6) p.seen.push(`${r.view}/${r.state}/${r.width} ${row.where} «${row.text}»`);
  pairs.set(key, p);
}
const all = [...pairs.values()].sort((a, b) => a.ratio - b.ratio);
const failing = all.filter(p => !p.painted && p.ratio < p.min), unmeasured = all.filter(p => p.painted && p.ratio < p.min);
const wrongTheme = report.filter(r => !r.pending && r.theming !== r.theme), crashed = report.filter(r => r.errors.length);
// --fixture: the measured pairs, each named by the palette tokens it resolves to, for tests/c-contrast-tokens.test.ts.
if (flag("fixture", null)) {
  const css = await readFile(new URL("../apps/web/src/options/c/css/app.css", import.meta.url), "utf8");
  const tokens = sel => { const at = css.indexOf(`${sel} {`), body = css.slice(at, css.indexOf("\n}", at));
    return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map(m => [m[1], m[2].toLowerCase()])); };
  const light = tokens(":root"), palette = { light, dark: { ...light, ...tokens('[data-theme="dark"]') } };
  const names = (theme, hex) => Object.entries(palette[theme]).filter(([, v]) => v === hex).map(([k]) => k).sort();
  await writeFile(flag("fixture"), JSON.stringify(all.filter(p => !p.painted && p.min > 0).map(p => ({ theme: p.theme, fg: p.fg, bg: p.bg,
    fgTokens: names(p.theme, p.fg), bgTokens: names(p.theme, p.bg), ratio: p.ratio, min: p.min, seen: p.seen[0] })), null, 1) + "\n");
}
if (flag("out", null)) await writeFile(flag("out"), JSON.stringify({ pages: report.length, pairs: all }, null, 1) + "\n");
for (const p of failing) console.log(`FAIL ${p.theme} ${p.fg} on ${p.bg} = ${p.ratio}:1 < ${p.min}:1  ${p.seen.slice(0, 2).join(" | ")}`);
for (const p of unmeasured) console.log(`UNMEASURED ${p.theme} ${p.fg} over ${p.painted} (solid-colour estimate ${p.ratio}:1)  ${p.seen[0]}`);
for (const r of wrongTheme) console.log(`FAIL theme ${r.theme} was not applied on ${r.view}/${r.state}/${r.width} (data-theme=${r.theming})`);
// Pending rows belong to another lane's file: printed, never counted as a pass or as this lane's failure.
const pendingRows = report.filter(r => r.pending && (r.theming !== r.theme || r.rows.some(row => row.ratio < row.min)));
for (const r of pendingRows) console.log(`PENDING ${r.pending}: ${r.view}/${r.state}/${r.width}/${r.theme}: data-theme=${r.theming}; `
  + `${r.rows.filter(row => row.ratio < row.min).length} low pairs before option C mounts (live/boot.ts first-read wait)`);
for (const r of crashed) console.log(`FAIL page error on ${r.view}/${r.state}/${r.width}/${r.theme}: ${r.errors[0]}`);
const ok = !failing.length && !wrongTheme.length && !crashed.length;
console.log(`${ok ? "PASS" : "FAIL"} DP04.15 text contrast: ${report.length} pages, ${all.length} distinct pairs, ${failing.length} failing, ${unmeasured.length} unmeasured (image/gradient background)`);
process.exitCode = ok ? 0 : 1;
