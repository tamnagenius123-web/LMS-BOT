#!/usr/bin/env node
// Local visual check for apps/web (not in CI: needs Playwright + Chromium).
//
//   node apps/web/scripts/check.mjs <screenshot-dir> [--options a,b,c,d] [--views today,board] [--port 8931] [--no-build]
//                                   [--modes preview,live] [--scenarios signed-out,unverified,ready]
//
// PREVIEW (?mode=preview, the synthetic story).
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
// Screenshots land in <screenshot-dir>/<option>-<view>-<width>[-dark|-auth|-reduced].png (+ -nocss.png).
//
// LIVE (the normal URL, DP03.2). The student API is mocked with page.route; nothing reaches a real gateway:
//   signed-out   GET /api/student/connection → 200 unconnected view, GET /api/student/overview → 401
//   unverified   connection connected with verification 'unavailable' (the gateway's verbatim blocked reason) → overview 403
//   ready        connection verified, collection committed → overview ready with three clearly-test courses (테스트 과목 A–C)
// Every other /api/* and /memory/* call answers what that gateway state would (401, 403, 503). The browser clock is fixed
// at Tue 2026-09-15 10:17 KST, a week and time the synthetic story never uses, so a date or time from the story is a leak.
// Per scenario × option: today, settings and courses at 1440 and 390; board, notes and calendar at 1440; and the empty hash
// at 1440 (default route). Each render is checked for:
//   console    no console or page errors, and no unmocked request answered ≥ 400 (the browser's own 'Failed to load
//              resource' lines for the mocked 401/403/503 are expected and only counted)
//   hangul · hscroll · mascot   as in preview (exactly one mascot on 오늘)
//   overview   exactly one GET /api/student/overview per page load (student-live's read, shared with v3)
//   account    on 오늘 and 설정 the one account panel (#lms-account) is visible and holds the real #live-connection;
//              never more than one #live-connection anywhere
//   leak       no preview fixture marker in the page's text or title/aria-label/placeholder/alt (scripts excluded): course
//              names and rooms, note ids and titles, source ids and titles, the run id, the board title, the story's
//              dates and times other than round hours (all read from core/fixtures.ts at start; a calendar's hour axis
//              prints 09:00 … as a scale), the persona 하린 and the preview label
//   origin     the page requests nothing outside its own origin (no third-party fonts or scripts on the student page)
//   route      empty hash: #settings for signed-out, otherwise no hash written (today)
// Screenshots: <screenshot-dir>/live-<scenario>-<option>-<view>-<width>.png (view 'default' for the empty hash).
// The summary goes to <screenshot-dir>/report.json. Exit code 1 when any check fails.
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
const VIEWS = flag("views", "today,board,notes,calendar,courses,settings").split(",");
const PORT = Number(flag("port", "8931"));
const MODES = flag("modes", "preview,live").split(",");
const SCENARIOS = flag("scenarios", "signed-out,unverified,ready").split(",");
const web = join(dirname(fileURLToPath(import.meta.url)), "..");

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(execSync("npm root -g").toString().trim(), "playwright")); }

// ---------- live scenarios (the gateway's student API, mocked) ----------
/** Tue 2026-09-15 10:17 KST: no date or time of the synthetic story (11/30–12/11, 07:30 …) can come from this clock. */
const LIVE_NOW = new Date("2026-09-15T01:17:00Z");
const LIVE_CLOCK_TEXT = ["9/15", "9월 15일", "10:17", "9월 14일", "9월 20일"];
// workers/gateway/src/student-connection.ts LMS_VERIFICATION_BLOCKED_REASON, verbatim: what every real connect gets today.
const BLOCKED_REASON = "live LMS login verification is not bound yet: the session-fetch adapter (BA12.1) is blocked on source observation (BA11), so a sealed credential cannot be checked against the school from the server side";
const view = patch => ({ state: "connected", loginId: "test-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: "2026-09-15T00:40:00.000Z", ...patch });
const TEST_COURSES = [
  { id: "test-2026-2:TST1001:01", name: "테스트 과목 A", schedule: "월 1-2 · 수 3-4", room: "테스트관 101" },
  { id: "test-2026-2:TST1002:01", name: "테스트 과목 B", schedule: "화 5-6", room: null },
  { id: "test-2026-2:TST1003:01", name: "테스트 과목 C", schedule: null, room: null },
];
const LIVE = {
  "signed-out": { defaultHash: "#settings",
    connection: [200, { state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null }],
    overview: [401, { status: "sign_in_required" }], other: [401, { status: "sign_in_required" }] },
  unverified: { defaultHash: "",
    connection: [200, view({ verification: { status: "unavailable", reason: BLOCKED_REASON }, collection: { status: "not_started", reason: null } })],
    overview: [403, { status: "forbidden" }], other: [403, { status: "forbidden" }] },
  ready: { defaultHash: "",
    connection: [200, view({})],
    overview: [200, { status: "ready", courses: TEST_COURSES, updatedAt: null }], other: [503, { status: "unavailable" }] },
};
/** Strings that exist only in the synthetic story, read from core/fixtures.ts itself (bundled with esbuild), plus the
 *  preview persona (option markup) and the preview label (core/model.ts). */
async function fixtureMarkers() {
  const { build } = await import("esbuild");
  const out = await build({ entryPoints: [join(web, "src/core/fixtures.ts")], bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent" });
  const { demoFixtures: f } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
  const all = JSON.stringify(f), month = Number(f.today.iso.slice(5, 7)), months = new Set([month, month === 1 ? 12 : month - 1]);
  const dates = [...all.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g), ...all.matchAll(/(\d{1,2})월 (\d{1,2})일/g)]
    .filter(m => months.has(Number(m[1]))).map(m => m[0]);
  // Round hours (09:00, 18:00) are left out: a calendar's hour axis prints them as a scale, not as story data.
  const times = [...all.matchAll(/(?<![\d:])\d{2}:\d{2}(?!\d)/g)].map(m => m[0]).filter(t => !t.endsWith(":00"));
  const derived = [f.run.id, f.board.title, ...f.courses.flatMap(c => [c.name, c.room]), ...f.notes.flatMap(n => [n.id, n.title]),
    ...f.sources.flatMap(s => [s.id, s.title]), ...dates, ...times].filter(m => typeof m === "string" && m.length >= 3);
  // 하린 is the preview persona (option markup, two letters, so it is not length-filtered); the label is core/model.ts's.
  const markers = [...new Set(["하린", "데모 데이터 · 합성", ...derived])];
  const clash = markers.filter(m => [...LIVE_CLOCK_TEXT, ...TEST_COURSES.flatMap(c => [c.id, c.name, c.room ?? ""])].some(t => t.includes(m)));
  if (clash.length) throw new Error("live clock or test courses contain fixture markers: " + clash.join(", "));
  return markers;
}

if (!args.includes("--no-build")) execFileSync(process.execPath, [join(web, "build.mjs")], { stdio: "inherit" });
const html = await readFile(join(web, "dist/index.html"));
const server = createServer((req, res) => {
  if ((req.url ?? "/").split("?")[0].replace(/\/$/, "/index.html") === "/index.html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(html); }
  else { res.writeHead(404); res.end(); }
});
const MARKERS = MODES.includes("live") ? await fixtureMarkers() : [];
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

/** Live page text (scripts and styles excluded, hidden views included) plus title/aria-label/placeholder/alt, and where
 *  the one account panel is. */
const liveProbe = markers => {
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest("script, style, template, noscript")) texts.push(n.textContent ?? "");
  for (const el of document.body.querySelectorAll("[title], [aria-label], [placeholder], [alt]"))
    for (const a of ["title", "aria-label", "placeholder", "alt"]) { const v = el.getAttribute(a); if (v) texts.push(v); }
  const text = texts.join("\n"), acct = document.querySelector("#lms-account");
  const r = acct?.getBoundingClientRect(), cs = acct ? getComputedStyle(acct) : null, holder = acct?.parentElement;
  return {
    leaks: markers.filter(m => text.includes(m)), hash: location.hash, source: document.documentElement.dataset.source,
    account: { visible: !!(acct && r && r.width > 0 && r.height > 0 && !acct.closest("[hidden]") && cs.display !== "none" && cs.visibility !== "hidden"),
      real: !!acct?.querySelector("#live-connection"), count: document.querySelectorAll("#live-connection").length,
      holder: holder ? String(holder.id || holder.className || holder.tagName).slice(0, 40) : null },
  };
};

/** One normal-URL render over a mocked gateway state (see the header). `view` 'default' loads the empty hash. */
async function liveRun(scen, option, view, width) {
  const s = LIVE[scen], origin = `http://127.0.0.1:${PORT}`;
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 1, reducedMotion: "no-preference" });
  const page = await ctx.newPage(), errors = [], calls = [];
  let network = 0;
  page.on("console", m => { if (m.type() !== "error") return; if (/^Failed to load resource/.test(m.text())) network++; else errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", e => errors.push("pageerror: " + e.message.slice(0, 200)));
  page.on("response", r => {
    const u = new URL(r.url());
    if (u.origin === origin && r.status() >= 400 && !/^\/(api|memory)\//.test(u.pathname)) errors.push(`unmocked ${r.status()} ${u.pathname}`);
  });
  const foreign = new Set();
  page.on("request", r => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== origin) foreign.add(u.origin); });
  await page.clock.setFixedTime(LIVE_NOW);
  const answer = async route => {
    const req = route.request(), u = new URL(req.url());
    calls.push(req.method() + " " + u.pathname);
    const [status, body] = u.pathname === "/api/student/connection" && req.method() === "GET" ? s.connection
      : u.pathname === "/api/student/overview" && req.method() === "GET" ? s.overview : s.other;
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  };
  await page.route(`${origin}/api/**`, answer);
  await page.route(`${origin}/memory/**`, answer);
  await page.goto(`${origin}/?ui=${option}&drop=0${view === "default" ? "" : "#" + view}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1600);
  const name = `live-${scen}-${option}-${view}-${width}`;
  await page.screenshot({ path: join(outDir, name + ".png") });
  const p = await page.evaluate(probe), l = await page.evaluate(liveProbe, MARKERS);
  const shown = view === "default" ? (s.defaultHash ? "settings" : "today") : view;
  const overviews = calls.filter(c => c === "GET /api/student/overview").length;
  const checks = { console: errors.length || l.source !== "live" || p.option !== option ? "FAIL" : "ok", hangul: p.small.length ? "FAIL" : "ok" };
  checks.hscroll = p.hscroll > 0 ? "FAIL" : "ok";
  checks.mascot = (shown === "today" ? p.mascots === 1 : p.mascots <= 1) ? "ok" : "FAIL";
  checks.overview = overviews === 1 ? "ok" : "FAIL";
  checks.account = l.account.count <= 1 && (!["today", "settings"].includes(shown) || (l.account.visible && l.account.real)) ? "ok" : "FAIL";
  checks.leak = l.leaks.length ? "FAIL" : "ok";
  checks.origin = foreign.size ? "FAIL" : "ok";
  if (view === "default") checks.route = l.hash === s.defaultHash ? "ok" : "FAIL";
  const row = { name, mode: "live", checks, errors, network, overviews, calls: [...new Set(calls)], foreign: [...foreign], leaks: l.leaks, account: l.account, hash: l.hash,
    small: p.small, hscroll: p.hscroll, mascots: p.mascots };
  results.push(row);
  const bad = Object.entries(checks).filter(([, v]) => v === "FAIL").map(([k]) => k);
  console.log(`${bad.length ? "FAIL" : " ok "} ${name.padEnd(38)} ${Object.entries(checks).map(([k, v]) => k + ":" + v).join(" ")} net=${network}${bad.length ? "  " + JSON.stringify({ errors: errors.slice(0, 2), leaks: l.leaks.slice(0, 6), foreign: [...foreign], account: l.account, overviews, hash: l.hash, small: p.small.slice(0, 2), hscroll: p.hscroll, mascots: p.mascots }) : ""}`);
  await ctx.close();
}

try {
  if (MODES.includes("preview")) for (const o of OPTIONS) {
    for (const v of VIEWS) { await run(o, v, 1440, ""); await run(o, v, 390, ""); await run(o, v, 1440, "dark"); }
    for (const v of VIEWS.filter(x => x === "today" || x === "calendar")) { await run(o, v, 1440, "auth"); await run(o, v, 390, "auth"); }
    for (const v of VIEWS.filter(x => x === "today" || x === "board")) await run(o, v, 1440, "reduced");
    if (VIEWS.includes("today")) { await connections(o, 1440); await connections(o, 390); }
  }
  if (MODES.includes("live")) for (const scen of SCENARIOS) for (const o of OPTIONS) {
    await liveRun(scen, o, "default", 1440);
    for (const v of VIEWS) {
      await liveRun(scen, o, v, 1440);
      if (["today", "settings", "courses"].includes(v)) await liveRun(scen, o, v, 390);
    }
  }
} finally { await browser.close(); server.close(); }
const failed = results.filter(r => Object.values(r.checks).includes("FAIL"));
const live = results.filter(r => r.mode === "live"), liveFailed = failed.filter(r => r.mode === "live");
await writeFile(join(outDir, "report.json"), JSON.stringify({ when: new Date().toISOString(), total: results.length, failed: failed.length, markers: MARKERS, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} renders clean (${results.filter(r => r.connections).length} of them 연결 paths; live ${live.length - liveFailed.length}/${live.length}, ${MARKERS.length} fixture markers) · report ${join(outDir, "report.json")}`);
process.exit(failed.length ? 1 : 0);
