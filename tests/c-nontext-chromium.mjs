// DP04.15 unit 2: option C non-text contrast, focus and colour-only state, over the built live app (not in CI: needs
// Playwright + Chromium; the CI guard for the CSS it relies on is tests/c-nontext-css.test.ts). In the light and dark
// themes, at 1440 and 390, with forced colours off and on:
//   focus     every Tab stop (until focus wraps, palette included) shows an indicator, and in normal colours the ring
//             reaches 3:1 against the surface just outside or inside the control (WCAG 2.4.7, 1.4.11). Under forced
//             colours box-shadow is dropped, so only an outline counts there.
//   boundary  every text field, select and textarea is identifiable at 3:1: its border or its fill against the surface
//             it sits on (1.4.11).
//   state     every element whose state is drawn in a state colour (ok, fail, need, run, warn, …) also carries the state
//             in text or an accessible name (1.4.1).
//   toggle    a pressed toggle and an unpressed one differ by more than colour and opacity under forced colours (1.4.1).
// Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/c-nontext-chromium.mjs [--themes light,dark] [--widths 1440,390] [--forced none,active] [--views a,b] [--html file]
// Synthetic data only (DP04.6's full scenario); nothing leaves the page's origin.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const { chromium } = createRequire(import.meta.url)("playwright");
// --html <file>: read another build (for a before/after comparison); default is the current build.
const html = await readFile(flag("html", null) ?? new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://nontext.invalid", NOW = new Date("2026-09-15T01:17:00Z");
const VIEWS = {
  today: {}, courses: {}, calendar: {}, board: {}, notes: {}, settings: {},
  palette: { hash: "today", open: async page => { await page.keyboard.press("Control+k"); await page.waitForTimeout(300); } },
  // The calendar filter with one course switched off: the pressed and unpressed toggles side by side.
  "calendar-filter": { hash: "calendar", open: async page => { await page.locator(".chip[aria-pressed]").first().click().catch(() => {}); await page.waitForTimeout(200); } },
};
const STATE = /(?:^|\s)(ok|fail|need|run|warn|refused|offline|pending|need-line)(?:\s|$)/;

/** Shared in-page colour helpers, installed once per page. */
function install() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "rgba(0,0,0,0)"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return d[3] ? [d[0], d[1], d[2], d[3] / 255] : [0, 0, 0, 0]; };
  const over = (t, b) => [0, 1, 2].map(i => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const bgOf = e0 => { const layers = []; for (let e = e0; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } }
    let bg = rgba(getComputedStyle(document.body).backgroundColor); if (!bg[3]) bg = [255, 255, 255, 1]; for (const l of layers.reverse()) bg = over(l, bg); return bg; };
  const where = el => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${String(el.className?.baseVal ?? el.className).trim() ? "." + String(el.className?.baseVal ?? el.className).trim().split(/\s+/).slice(0, 3).join(".") : ""}`;
  window.__c = { rgba, over, ratio, bgOf, where };
}

/** The focused element's indicator: its best ring ratio (0 = no indicator). */
function focusRing(forced) {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const { rgba, over, ratio, bgOf, where } = window.__c, cs = getComputedStyle(el);
  const outside = bgOf(el.parentElement ?? el), inside = bgOf(el), rings = [];
  if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) rings.push(rgba(cs.outlineColor));
  if (!forced && cs.boxShadow !== "none") for (const c of cs.boxShadow.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/gi) ?? []) rings.push(rgba(c));
  // A wrapper that draws the ring for its field (:focus-within) counts as the field's indicator.
  const host = el.parentElement, hs = host && getComputedStyle(host);
  if (hs && host.matches(":focus-within") && hs.outlineStyle !== "none" && parseFloat(hs.outlineWidth) > 0) rings.push(rgba(hs.outlineColor));
  if (!forced && hs && host.matches(":focus-within") && hs.boxShadow !== "none") for (const c of hs.boxShadow.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/gi) ?? []) rings.push(rgba(c));
  const best = Math.max(0, ...rings.filter(c => c[3] > 0).map(c => Math.max(ratio(over(c, outside), outside), ratio(over(c, inside), inside))));
  return { where: where(el), best: forced ? (rings.some(c => c[3] > 0) ? 21 : 0) : Math.round(best * 100) / 100 };
}

/** Fields, state colours and toggles on the current page. */
function survey(forced) {
  const { rgba, over, ratio, bgOf, where } = window.__c, out = { boundary: [], state: [], toggle: [] };
  const shown = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 0 && !el.closest("[aria-hidden='true']");
  for (const el of document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea")) {
    if (!shown(el) || el.disabled) continue;
    const cs = getComputedStyle(el), outside = bgOf(el.parentElement), fill = bgOf(el);
    // The strongest drawn edge on any side (a search field is often a bottom rule only).
    const edge = (st, bg) => Math.max(0, ...["Top", "Right", "Bottom", "Left"].filter(d => parseFloat(st[`border${d}Width`]) > 0 && st[`border${d}Style`] !== "none")
      .map(d => ratio(over(rgba(st[`border${d}Color`]), bg), bg)));
    const border = edge(cs, outside);
    const inset = (cs.boxShadow.match(/rgba?\([^)]+\)[^,]*inset|inset[^,]*rgba?\([^)]+\)/gi) ?? []).map(s => ratio(over(rgba(s.match(/rgba?\([^)]+\)/i)[0]), outside), outside));
    // A field drawn inside a wrapper (.cmdk-in, .composer) is identified by the wrapper's edge.
    const wrap = el.parentElement, ws = getComputedStyle(wrap), wout = bgOf(wrap.parentElement ?? wrap);
    const wrapEdge = edge(ws, wout);
    const best = Math.max(border, ratio(fill, outside), wrapEdge, ...(forced ? [] : inset));
    out.boundary.push({ where: where(el), best: Math.round(best * 100) / 100 });
  }
  for (const el of document.querySelectorAll("[class]")) {
    if (!STATE_RE.test(String(el.className?.baseVal ?? el.className)) || !shown(el)) continue;
    const named = (el.innerText ?? "").trim() || el.getAttribute("aria-label") || el.getAttribute("title")
      || el.closest("[aria-label]")?.getAttribute("aria-label") || (el.parentElement?.innerText ?? "").replace(el.innerText ?? "", "").trim();
    out.state.push({ where: where(el), named: !!named });
  }
  const toggles = [...document.querySelectorAll("[aria-pressed]")].filter(shown);
  const look = el => { const cs = getComputedStyle(el), b = getComputedStyle(el, "::before"), a = getComputedStyle(el, "::after");
    return JSON.stringify([cs.borderTopStyle, cs.borderTopWidth, cs.outlineStyle, cs.outlineWidth, cs.fontWeight, cs.textDecorationLine,
      b.content, a.content, ...[...el.querySelectorAll("svg, [data-mark]")].map(m => getComputedStyle(m).display)]); };
  const groups = new Map();
  for (const t of toggles) { const key = t.parentElement; groups.set(key, [...groups.get(key) ?? [], t]); }
  for (const [, ts] of groups) {
    const on = ts.find(t => t.getAttribute("aria-pressed") === "true"), off = ts.find(t => t.getAttribute("aria-pressed") === "false");
    if (on && off) out.toggle.push({ where: where(on), distinct: look(on) !== look(off) });
  }
  return out;
}

const themes = flag("themes", "light,dark").split(","), widths = flag("widths", "1440,390").split(",").map(Number);
const forcedModes = flag("forced", "none,active").split(","), views = flag("views", Object.keys(VIEWS).join(",")).split(",");
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const failures = [];
let pages = 0, stops = 0, fields = 0, states = 0, toggles = 0;
try {
  for (const forced of forcedModes) for (const theme of themes) for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR", forcedColors: forced });
    await mountLiveApp(context, { html, origin });
    for (const view of views) {
      const page = await context.newPage(), tag = `${view}/${theme}/${width}/forced-${forced}`;
      await page.clock.setFixedTime(NOW);
      await page.goto(`${origin}/?onboarding=0&theme=${theme}#${VIEWS[view].hash ?? view}`);
      await page.waitForTimeout(1500);
      await VIEWS[view].open?.(page);
      await page.evaluate(`(${install})(); window.STATE_RE = ${STATE};`);
      pages++;
      const s = await page.evaluate(`(${survey})(${forced === "active"})`);
      fields += s.boundary.length; states += s.state.length; toggles += s.toggle.length;
      for (const b of s.boundary) if (b.best < 3) failures.push(`boundary ${tag} ${b.where} = ${b.best}:1 < 3:1`);
      for (const x of s.state) if (!x.named) failures.push(`state ${tag} ${x.where}: state shown by colour only`);
      for (const t of s.toggle) if (forced === "active" && !t.distinct) failures.push(`toggle ${tag} ${t.where}: pressed and unpressed look the same under forced colours`);
      const seen = new Set(), bad = new Map();
      for (let i = 0; i < 160; i++) {
        await page.keyboard.press("Tab");
        const r = await page.evaluate(`(${focusRing})(${forced === "active"})`);
        if (!r) continue;
        if (seen.has(r.where) && i > 5 && r.where === [...seen][0]) break;
        seen.add(r.where); stops++;
        if (r.best < 3) bad.set(r.where, r.best);
      }
      for (const [w, best] of bad) failures.push(`focus ${tag} ${w} ${best ? `ring ${best}:1 < 3:1` : "has no indicator"}`);
      await page.close();
    }
    await context.close();
  }
} finally { await browser.close(); }
const unique = [...new Set(failures)];
for (const f of unique) console.log("FAIL " + f);
console.log(`${unique.length ? "FAIL" : "PASS"} DP04.15 non-text: ${pages} pages, ${stops} focus stops, ${fields} fields, ${states} state marks, ${toggles} toggle groups, ${unique.length} failing`);
process.exitCode = unique.length ? 1 : 0;
