// DP04.21: option C between phone and desktop. Every view at tablet widths in both orientations (768×1024, 1024×768,
// 820×1180, 1180×820), at 1280×800 zoomed to 200% and 400% (the CSS viewport the zoom leaves: 640×400 and 320×200;
// WCAG 2.1 1.4.10, reflow at 320 CSS px) and with the 1.4.12 text-spacing overrides (line height 1.5, paragraph spacing
// 2, letter spacing 0.12 and word spacing 0.16 times the font size) at 1440, 820 and 390. Each render is judged on:
//   hscroll   the page does not scroll horizontally
//   reach     every visible control stands inside the viewport across, and inside any ancestor that clips it, unless
//             it sits in a region that scrolls across on its own (the board canvas, a timeline) — 2-D scrolling the
//             layout genuinely needs
//   stack     no text is squeezed into a column a character or two wide (lost content)
//   covered   a control whose centre is on screen is hit there by itself (nothing of the page lies over it)
// and once per size: the six views and the agent panel are reachable (the nav shows each view, or a control reveals it;
// Ctrl+J opens the panel with its header on screen; Esc closes it), and the ⌘K palette opens on screen and Esc closes it.
// U114: a long course name (26 and 41 characters) keeps 설정's 강의 노트 and 과목's 저장된 강의 자료 course selects inside
// their panel at 360, 390 and 1440: the view does not scroll across, and the closed select names the chosen course in its
// title when its text is cut.
// Build apps/web first. Synthetic live fixtures from an .invalid origin; nothing leaves the page.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-reflow.invalid";
const course = { id: "test-2026-2:TST1001:01", name: "테스트 과목 A — 긴 과목 이름이 들어가는 자리", schedule: "화 3-4", room: null };
const VIEWS = ["today", "board", "notes", "calendar", "courses", "settings"];
const SPACING = `*:not(svg *) { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
p { margin-bottom: 2em !important; }`;
const SIZES = [
  { label: "768x1024", width: 768, height: 1024 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "820x1180", width: 820, height: 1180 },
  { label: "1180x820", width: 1180, height: 820 },
  { label: "1280x800@200%", width: 640, height: 400 },
  { label: "1280x800@400%", width: 320, height: 200 },
  { label: "1440x900 spacing", width: 1440, height: 900, spacing: true },
  { label: "820x1180 spacing", width: 820, height: 1180, spacing: true },
  { label: "390x844 spacing", width: 390, height: 844, spacing: true },
];
const only = process.env.SIZES?.split(",");

// 26 and 41 characters with spaces
const LONG_NAMES = ["인공지능 기반 소프트웨어 공학 프로젝트와 실습1", "인공지능 기반 소프트웨어 공학 프로젝트와 산학 연계 캡스톤디자인 종합설계1"];
const LONG_WIDTHS = [360, 390, 1440];

function routes(page, course) {
  return page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
    if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } });
    return route.fulfill({ status: 503, json: {} });
  });
}

/** In-page: the four render rules. */
function judge() {
  const iw = innerWidth, ih = innerHeight;
  const name = e => (e.getAttribute("aria-label") || e.textContent.trim().replace(/\s+/g, " ").slice(0, 18) || e.tagName.toLowerCase());
  const shown = e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getClientRects().length > 0 && !e.closest("[inert], [aria-hidden='true'], [hidden]");
  const scrollsAcross = e => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if ((o === "auto" || o === "scroll") && a.scrollWidth > a.clientWidth + 1) return true; } return false; };
  const clipper = e => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === "hidden" || o === "clip") return a; } return null; };
  const out = { hscroll: document.documentElement.scrollWidth > iw + 1 ? [`${document.documentElement.scrollWidth} > ${iw}`] : [], reach: [], stack: [], covered: [] };
  const controls = [...document.querySelectorAll("#app button, #app a[href], #app input:not([type=hidden]), #app select, #app textarea, #app [role=tab], #app [role=button]")]
    .filter(e => shown(e) && e.getBoundingClientRect().width > 2 && e.getBoundingClientRect().height > 2);
  for (const e of controls) {
    if (scrollsAcross(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right > iw + 1 || r.left < -1) { out.reach.push(`${name(e)} ${r.left | 0}–${r.right | 0}`); continue; }
    const c = clipper(e);
    if (c) { const q = c.getBoundingClientRect(); if (r.right > q.right + 2 || r.left < q.left - 2) out.reach.push(`${name(e)} clipped by .${String(c.className).split(" ")[0]} ${r.left | 0}–${r.right | 0} in ${q.left | 0}–${q.right | 0}`); }
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (y > 0 && y < ih && x > 0 && x < iw) {
      const at = document.elementFromPoint(x, y);
      // fixed or sticky chrome (the top bar, the tab bar) over scrolling content is not a cover: scrolling brings the
      // control out; chrome over chrome is
      const pinned = x => { for (let a = x; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === "fixed" || p === "sticky") return true; } return false; };
      const scrolls = x => { for (let a = x.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowY; if ((a === document.documentElement || o === "auto" || o === "scroll") && a.scrollHeight > a.clientHeight + 1) return true; } return false; };
      if (at && !e.contains(at) && !at.contains(e) && !at.closest("[aria-modal='true'], dialog[open]") && !(pinned(at) && !pinned(e) && scrolls(e)))
        out.covered.push(`${name(e)} under ${at.id ? "#" + at.id : at.tagName.toLowerCase() + "." + String(at.className).split(" ")[0]}`);
    }
  }
  const walker = document.createTreeWalker(document.querySelector("#app") ?? document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent.trim(); const el = n.parentElement;
    if (t.length < 4 || !el || seen.has(el) || !shown(el)) continue;
    seen.add(el);
    const range = document.createRange(); range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter(q => q.width > 0);
    if (!rects.length) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    const w = Math.max(...rects.map(q => q.right)) - Math.min(...rects.map(q => q.left));
    const lines = new Set(rects.map(q => Math.round(q.top))).size;
    if (w < fs * 2.6 && lines >= 3) out.stack.push(`"${t.slice(0, 16)}" ${w | 0}px wide over ${lines} lines`);
  }
  return out;
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const failures = []; let checks = 0;
const check = async (label, fn) => {
  try { await fn(); checks++; console.log(`ok   ${label}`); }
  catch (e) { failures.push(label); console.log(`FAIL ${label}: ${e.message.split("\n")[0]}`); }
};
async function open(size, view, shown = course) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, serviceWorkers: "block" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await routes(page, shown);
  await page.goto(`${origin}/?ui=c&onboarding=0&drop=0#${view}`);
  await page.locator("#c-app").waitFor();
  await page.waitForFunction(() => !/확인 중/.test(document.querySelector("#c-acct-sub")?.textContent ?? "확인 중"));
  if (size.spacing) await page.addStyleTag({ content: SPACING });
  await page.waitForTimeout(500);
  return { ctx, page, errors };
}
try {
  for (const size of SIZES.filter(s => !only || only.includes(s.label))) {
    for (const view of VIEWS) {
      await check(`${size.label} ${view}`, async () => {
        const { ctx, page, errors } = await open(size, view);
        try {
          const r = await page.evaluate(judge);
          const bad = Object.entries(r).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.slice(0, 4).join(" · ")}${v.length > 4 ? ` (+${v.length - 4})` : ""}`);
          assert.ok(!bad.length, bad.join(" | "));
          assert.deepEqual(errors, []);
        } finally { await ctx.close(); }
      });
    }
    await check(`${size.label} nav · panel · palette`, async () => {
      const { ctx, page, errors } = await open(size, "today");
      try {
        // every view is reachable: its nav entry is on screen and hit, or the control that reveals the nav does it
        for (const v of VIEWS) {
          const reach = await page.evaluate(v => {
            const hit = e => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; const at = document.elementFromPoint(x, y); return r.width > 0 && x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight && !!at && e.contains(at); };
            return [...document.querySelectorAll(`#app a[href="#${v}"], #app [data-go="${v}"], #app [data-view-link="${v}"]`)].some(e => e.checkVisibility({ visibilityProperty: true }) && hit(e));
          }, v);
          assert.ok(reach, `the nav entry for ${v} is on screen and hit`);
        }
        await page.keyboard.press("Control+j");
        const panel = page.locator("[aria-label='에이전트 패널']").first();
        await panel.waitFor({ state: "visible" });
        await page.waitForTimeout(450);
        const pr = await panel.boundingBox();
        assert.ok(pr && pr.x >= -1 && pr.x + Math.min(pr.width, 120) <= size.width + 1 && pr.y < size.height, `the agent panel is on screen (${JSON.stringify(pr)})`);
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector("#c-app")?.classList.contains("panel-open"));
        await page.keyboard.press("Control+k");
        const q = page.locator("#c-cmdk-q"); await q.waitFor();
        const qr = await q.boundingBox();
        assert.ok(qr && qr.x >= -1 && qr.x + qr.width <= size.width + 1 && qr.y >= -1 && qr.y + qr.height <= size.height + 1, `the palette input is on screen (${JSON.stringify(qr)})`);
        await page.keyboard.press("Escape");
        await page.locator("#c-cmdk").waitFor({ state: "hidden" });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "no horizontal scroll after the overlays");
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });
  }
  for (const width of LONG_WIDTHS.filter(w => !only || only.includes(`long ${w}`))) for (const name of LONG_NAMES) for (const view of ["settings", "courses"]) {
    await check(`long ${width} ${[...name].length} chars ${view}`, async () => {
      const { ctx, page, errors } = await open({ width, height: 800 }, view, { ...course, name });
      try {
        const select = page.locator(`#v-${view} select:visible`).filter({ has: page.locator("option", { hasText: name }) }).first();
        await select.waitFor();
        const fits = () => page.evaluate(view => {
          const scroller = document.querySelector(`#v-${view}`);
          const out = scroller.scrollWidth > scroller.clientWidth + 1 ? [`#v-${view} scrolls ${scroller.scrollWidth - scroller.clientWidth}px across`] : [];
          for (const s of scroller.querySelectorAll("select")) {
            if (!s.checkVisibility() || ![...s.options].some(o => o.value)) continue;
            const r = s.getBoundingClientRect(), p = s.closest("section").getBoundingClientRect();
            if (r.right > p.right + 1 || r.left < p.left - 1) out.push(`${s.closest("section").getAttribute("aria-label")} select ${r.left | 0}–${r.right | 0} in ${p.left | 0}–${p.right | 0}`);
          }
          return out;
        }, view);
        let bad = await fits(); assert.ok(!bad.length, bad.join(" · "));
        await select.selectOption({ label: name });
        await page.waitForFunction(name => [...document.querySelectorAll("select")].some(s => s.checkVisibility() && s.selectedOptions[0]?.text === name), name);
        bad = await fits(); assert.ok(!bad.length, `after choosing the course: ${bad.join(" · ")}`);
        assert.equal(await select.getAttribute("title"), name, "the closed select names the chosen course");
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });
  }
} finally { await browser.close(); }
console.log(`${checks} passed, ${failures.length} failed`);
if (failures.length) { console.log(failures.join("\n")); process.exit(1); }
