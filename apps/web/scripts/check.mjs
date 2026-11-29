#!/usr/bin/env node
// Local visual check for apps/web (not in CI: needs Playwright + Chromium).
//
//   node apps/web/scripts/check.mjs <screenshot-dir> [--options a,b,c,d] [--views today,board] [--port 8931] [--no-build]
//
// Builds dist/index.html, serves it on 127.0.0.1, and for every option × view renders 1440 and 390 (light),
// 1440 dark (?theme=dark), today + calendar with ?state=auth at both widths, and today + board with
// prefers-reduced-motion. Each render is checked for:
//   console    no console errors or page errors
//   hscroll    no horizontal scroll (scrollWidth > innerWidth) at 1440 or 390px
//   hangul     no visible Hangul text rendered under 12px: computed font-size × the on-screen scale of its
//              ancestors (CSS transform / scale / zoom, or the SVG screen CTM), so a zoomed-out board counts
//   needs      on 오늘 (default and ?state=auth) the needs-you band [data-lms-region="needs"] exists and is ≤ 160px tall
//   css        the option stylesheet really applies: the same page re-rendered with the option CSS disabled
//              must differ by at least 2% of pixels (identical or near-identical renders FAIL)
//   motion     under reduced motion no infinite animation is still running
//   mascot     exactly one visible mascot [data-lms-mascot] on 오늘 (default and ?state=auth), at most one on every
//              other render (mascot README: one per screen; the status word beside it is the option's job)
// Once per option and width (1440, 390) on 오늘, in a fresh page:
//   connections  an option that docks main's floating 연결 button (html[data-connections="docked"]) must hide it and
//              offer its own entry [data-lms-connections]; where none is on screen (a phone panel), the control marked
//              [data-lms-connections-via] reveals it. A real mouse click on the entry (Playwright actionability: visible,
//              not covered) must open #lms-connections-dialog, whose text rows must not overlap and whose buttons must
//              hit-test to themselves; Escape closes it. Without docking the floating button must show and do the same.
// Screenshots land in <screenshot-dir>/<option>-<view>-<width>[-dark|-auth|-reduced].png (+ -nocss.png),
// the summary in <screenshot-dir>/report.json. Exit code 1 when any check fails.
import { execFileSync, execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : fallback; };
const outDir = args.find(a => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--"));
if (!outDir) { console.error("usage: node apps/web/scripts/check.mjs <screenshot-dir> [--options a,b] [--views today] [--port 8931] [--no-build]"); process.exit(2); }
const OPTIONS = flag("options", "a,b,c,d").split(",");
const VIEWS = flag("views", "today,board,notes,calendar,courses").split(",");
const PORT = Number(flag("port", "8931"));
const web = join(dirname(fileURLToPath(import.meta.url)), "..");

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(execSync("npm root -g").toString().trim(), "playwright")); }

if (!args.includes("--no-build")) execFileSync(process.execPath, [join(web, "build.mjs")], { stdio: "inherit" });
const html = await readFile(join(web, "dist/index.html"));
const server = createServer((req, res) => {
  if ((req.url ?? "/").split("?")[0].replace(/\/$/, "/index.html") === "/index.html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(html); }
  else { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(PORT, "127.0.0.1", r));
await mkdir(outDir, { recursive: true });

// ---------- minimal PNG decode (8-bit RGB/RGBA, non-interlaced: what Chromium writes) ----------
function decodePng(buf) {
  let pos = 8, width = 0, height = 0, channels = 4; const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); channels = data[9] === 6 ? 4 : 3; }
    else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = width * channels, out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= channels && y ? out[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      out[y * stride + x] = (line[x] + pred) & 255;
    }
  }
  return { width, height, channels, data: out };
}
function diffRatio(a, b) {
  const A = decodePng(a), B = decodePng(b);
  if (A.width !== B.width || A.height !== B.height) return 1;
  let diff = 0;
  for (let i = 0; i < A.width * A.height; i++) {
    const o = i * A.channels, p = i * B.channels;
    if (Math.abs(A.data[o] - B.data[p]) + Math.abs(A.data[o + 1] - B.data[p + 1]) + Math.abs(A.data[o + 2] - B.data[p + 2]) > 24) diff++;
  }
  return diff / (A.width * A.height);
}

// ---------- in-page probes ----------
const probe = () => {
  const hangul = /[가-힣]/, small = [];
  // On-screen scale of an element: SVG text uses its screen CTM (viewBox + every CSS transform above it);
  // HTML multiplies the transform, scale and zoom of each ancestor up to the root.
  const scaleOf = el => {
    if (el instanceof SVGGraphicsElement) { const m = el.getScreenCTM(); return m ? Math.hypot(m.a, m.b) : 1; }
    let s = 1;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.transform && cs.transform !== "none") { const m = new DOMMatrixReadOnly(cs.transform); s *= Math.hypot(m.a, m.b); }
      if (cs.scale && cs.scale !== "none") s *= parseFloat(cs.scale) || 1;
      if (cs.zoom && cs.zoom !== "1" && cs.zoom !== "normal") s *= parseFloat(cs.zoom) || 1;
    }
    return s;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!hangul.test(n.textContent ?? "")) continue;
    const el = n.parentElement; if (!el || el.closest(".lms-sr, .sr, script, style, noscript, template, [hidden], dialog:not([open])")) continue;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0 || !r.width || !r.height) continue;
    const fs = Math.round(parseFloat(cs.fontSize) * scaleOf(el) * 10) / 10;
    if (fs < 12) small.push(`${fs}px «${(n.textContent ?? "").trim().slice(0, 24)}» <${el.tagName.toLowerCase()} class="${el.className?.baseVal ?? el.className}">`);
  }
  const loops = document.getAnimations().filter(a => a.playState === "running" && a.effect && a.effect.getComputedTiming().iterations === Infinity)
    .map(a => (a.animationName ?? "waapi") + " on " + (a.effect.target?.className ?? a.effect.target?.tagName ?? "?"));
  const band = document.querySelector('[data-lms-region="needs"]'), br = band?.getBoundingClientRect();
  const mascots = [...document.querySelectorAll("[data-lms-mascot]")].filter(el => {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && Number(cs.opacity) > 0 && !el.closest("[hidden], dialog:not([open])");
  }).length;
  return { hscroll: document.documentElement.scrollWidth - window.innerWidth, small: [...new Set(small)].slice(0, 8), loops: [...new Set(loops)].slice(0, 8),
    needs: br && br.height ? Math.round(br.height) : null, mascots,
    option: document.documentElement.dataset.option, css: document.querySelector("#lms-option-css")?.textContent?.length ?? 0 };
};

const browser = await playwright.chromium.launch();
const results = [];
async function run(option, view, width, variant) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1, reducedMotion: variant === "reduced" ? "reduce" : "no-preference" });
  const page = await ctx.newPage(), errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", e => errors.push("pageerror: " + e.message.slice(0, 200)));
  const q = new URLSearchParams({ ui: option, drop: "0" });
  if (variant === "dark") q.set("theme", "dark");
  if (variant === "auth") q.set("state", "auth");
  await page.goto(`http://127.0.0.1:${PORT}/index.html?mode=preview&${q}#${view}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(variant === "reduced" ? 900 : 1400);
  const name = `${option}-${view}-${width}${variant ? "-" + variant : ""}`;
  const shot = await page.screenshot({ path: join(outDir, name + ".png") });
  const p = await page.evaluate(probe);
  const checks = { console: errors.length ? "FAIL" : "ok", hangul: p.small.length ? "FAIL" : "ok" };
  checks.hscroll = p.hscroll > 0 ? "FAIL" : "ok";
  checks.mascot = (view === "today" && (!variant || variant === "auth") ? p.mascots === 1 : p.mascots <= 1) ? "ok" : "FAIL";
  if (view === "today" && (!variant || variant === "auth")) checks.needs = p.needs !== null && p.needs <= 160 ? "ok" : "FAIL";
  if (p.option !== option) checks.console = "FAIL";
  let cssDiff = null;
  if (!variant) {
    await page.evaluate(() => { const s = document.querySelector("#lms-option-css"); if (s?.sheet) s.sheet.disabled = true; });
    await page.waitForTimeout(150);
    const bare = await page.screenshot({ path: join(outDir, name + "-nocss.png") });
    cssDiff = diffRatio(shot, bare);
    checks.css = p.css > 0 && cssDiff >= 0.02 ? "ok" : "FAIL";
  }
  if (variant === "reduced") checks.motion = p.loops.length ? "FAIL" : "ok";
  const row = { name, checks, errors, small: p.small, loops: p.loops, hscroll: p.hscroll, needs: p.needs, mascots: p.mascots, cssDiff: cssDiff === null ? null : Math.round(cssDiff * 1000) / 10 };
  results.push(row);
  const bad = Object.entries(checks).filter(([, v]) => v === "FAIL").map(([k]) => k);
  console.log(`${bad.length ? "FAIL" : " ok "} ${name.padEnd(30)} ${Object.entries(checks).map(([k, v]) => k + ":" + v).join(" ")}${cssDiff !== null ? ` cssΔ=${row.cssDiff}%` : ""}${bad.length ? "  " + JSON.stringify({ errors: errors.slice(0, 2), small: p.small.slice(0, 2), loops: p.loops.slice(0, 2), hscroll: p.hscroll, needs: p.needs, mascots: p.mascots }) : ""}`);
  await ctx.close();
}

/** The 연결 entry path for one option at one width (see the header). */
async function connections(option, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(), errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", e => errors.push("pageerror: " + e.message.slice(0, 200)));
  await page.goto(`http://127.0.0.1:${PORT}/index.html?mode=preview&ui=${option}&drop=0#today`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
  // Tags the first on-screen match with data-check-hit (an off-canvas or hidden panel's copy does not count).
  const pick = sel => page.evaluate(s => {
    document.querySelectorAll("[data-check-hit]").forEach(e => e.removeAttribute("data-check-hit"));
    const hit = [...document.querySelectorAll(s)].find(el => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && cs.visibility !== "hidden" && Number(cs.opacity) > 0
        && !el.closest("[hidden], [inert], [aria-hidden='true']");
    });
    hit?.setAttribute("data-check-hit", "");
    return hit ? (hit.id ? "#" + hit.id : hit.tagName.toLowerCase() + "." + [...hit.classList].slice(0, 2).join(".")) : null;
  }, sel);
  const row = { name: `${option}-connections-${width}`, docked: false, floating: false, entry: null, via: null, opened: false, overlaps: null, unhit: null, closed: false, error: null };
  try {
    row.docked = await page.evaluate(() => document.documentElement.dataset.connections === "docked");
    row.floating = await page.isVisible("#lms-open-connections");
    if (row.docked) {
      row.entry = await pick("[data-lms-connections]");
      if (!row.entry) {
        row.via = await pick("[data-lms-connections-via]");
        if (row.via) { await page.click("[data-check-hit]", { timeout: 3000 }); await page.waitForTimeout(700); row.entry = await pick("[data-lms-connections]"); }
      }
      if (row.entry) await page.click("[data-check-hit]", { timeout: 3000 });
    } else if (row.floating) { row.entry = "#lms-open-connections"; await page.click("#lms-open-connections", { timeout: 3000 }); }
    await page.waitForTimeout(400);
    const d = await page.evaluate(() => {
      const dialog = document.querySelector("#lms-connections-dialog"), content = document.querySelector("#lms-connections-content");
      if (!dialog?.open || !content) return { opened: false };
      const leaves = [...content.querySelectorAll("*")].filter(e => !e.children.length && e.textContent.trim()).map(e => e.getBoundingClientRect());
      let overlaps = 0;
      for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
        const A = leaves[i], B = leaves[j];
        if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 2 && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 2) overlaps++;
      }
      let unhit = 0;
      for (const b of content.querySelectorAll("button")) {
        b.scrollIntoView({ block: "center" });
        const r = b.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (!h || !(h === b || b.contains(h))) unhit++;
      }
      return { opened: content.children.length > 0, overlaps, unhit };
    });
    Object.assign(row, d);
    if (row.opened) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); row.closed = await page.evaluate(() => !document.querySelector("#lms-connections-dialog").open); }
  } catch (e) { row.error = e.message.split("\n")[0].slice(0, 200); }
  const ok = !row.error && row.opened && row.closed && row.overlaps === 0 && row.unhit === 0 && (row.docked ? !row.floating : row.floating);
  const checks = { console: errors.length ? "FAIL" : "ok", connections: ok ? "ok" : "FAIL" };
  results.push({ name: row.name, checks, errors, connections: row });
  const bad = Object.values(checks).includes("FAIL");
  console.log(`${bad ? "FAIL" : " ok "} ${row.name.padEnd(30)} ${Object.entries(checks).map(([k, v]) => k + ":" + v).join(" ")} ${JSON.stringify({ docked: row.docked, floating: row.floating, via: row.via, entry: row.entry, overlaps: row.overlaps, unhit: row.unhit, ...(bad ? { error: row.error, errors: errors.slice(0, 2) } : {}) })}`);
  await ctx.close();
}

try {
  for (const o of OPTIONS) {
    for (const v of VIEWS) { await run(o, v, 1440, ""); await run(o, v, 390, ""); await run(o, v, 1440, "dark"); }
    for (const v of VIEWS.filter(x => x === "today" || x === "calendar")) { await run(o, v, 1440, "auth"); await run(o, v, 390, "auth"); }
    for (const v of VIEWS.filter(x => x === "today" || x === "board")) await run(o, v, 1440, "reduced");
    if (VIEWS.includes("today")) { await connections(o, 1440); await connections(o, 390); }
  }
} finally { await browser.close(); server.close(); }
const failed = results.filter(r => Object.values(r.checks).includes("FAIL"));
await writeFile(join(outDir, "report.json"), JSON.stringify({ when: new Date().toISOString(), total: results.length, failed: failed.length, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} renders clean (${results.filter(r => r.connections).length} of them 연결 paths) · report ${join(outDir, "report.json")}`);
process.exit(failed.length ? 1 : 0);
