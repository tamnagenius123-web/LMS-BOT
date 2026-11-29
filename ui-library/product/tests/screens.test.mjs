// Screen check + screenshots. Serves ui-library/product over a local HTTP server, opens every
// screen in every declared state (body[data-states]) with Chromium, and checks:
//   1. no page errors, no console errors (blocked external font requests excepted), no failed same-origin requests
//   2. each state shows at least one [data-when] block for that state, and every block of another state is hidden
//   3. every course-status element ([data-course-s]) names its state in text (visible or .sr), from one vocabulary;
//      on shell pages the wire ticker carries all six courses (except while loading / before first connect)
//   4. no credential-looking string in the served source, the live DOM (attributes included) or input values
//   5. at 390px width the page does not scroll sideways, in every state
//   6. every link has a destination: same-page #links resolve, a link without one is aria-disabled with no href
//   7. tabs and tabpanels point at each other; every feed item and notice carries its source line
//   8. the demo path (docs/design/ui/FLOW.md) advances by clicking the product buttons, without the review bar
//   v2 (docs/design/ui/ART_DIRECTION.md §9):
//   9. no Hangul text (text nodes and ::before/::after content) renders under 12px, at 1440px and at 390px
//  10. live red is a needs-you color only: CSS that references var(--live…) must sit under a needs-you selector
//      (allowlist below); the live hex never appears outside tokens.css; no inline style references it
//  11. hierarchy: when a 속보 band is visible, its headline is the largest headline on the page (nameplate excepted)
//  12. the wire ticker's awaiting-auth cell outweighs its failed cell (more contrast against the page)
// Usage: node ui-library/product/tests/screens.test.mjs [--shots] [--only=home]
// --shots writes PNGs to ui-library/product/screenshots/ (1440×900 desktop, 390×844 mobile).
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCREENS = ["home", "calendar", "course", "study", "settings", "index"];
const args = process.argv.slice(2);
const shots = args.includes("--shots");
const only = args.find((a) => a.startsWith("--only="))?.split("=")[1];
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml" };

let failures = 0;
const fail = (msg) => { failures++; console.log(`FAIL ${msg}`); };

// ── 10. Live red belongs to needs-you only (static check over every stylesheet the screens use) ──────────
// A rule that references var(--live…) passes only if each of its selectors names a needs-you component:
//   .breaking  속보 ticket band (and everything inside it)        .stall     elapsed-wait belt ("2:11 대기")
//   .live      the live badge / live dot                          .btn-live  the needs-you action button
//   [data-needs]  any page block that asks the user to act now (takeover, budget wait, draft confirmation)
//   [data-course-s="auth"|"budget"], [data-s="auth"|"budget"]  a course or press that awaits the user
// Markers inside :not(…) do not count. A @keyframes block may reference live only if its name says live/stall.
// The token file may define --live* but not alias it (an alias would launder live red into any component).
const NEEDS_YOU = [/\.breaking(?![\w-])/, /\.stall(?![\w-])/, /\.live(?![\w])/, /\.btn-live(?![\w-])/, /\[data-needs\]/,
  /\[data-(?:course-)?s="?(?:auth|budget)"?\]/];
const LIVE_REF = /var\(\s*--live[\w-]*/;
const LIVE_HEX = /#c31833|rgb\(\s*195[\s,]+24[\s,]+51/i;
function cssRules(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [], stack = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '"' || ch === "'") { const end = css.indexOf(ch, i + 1); i = end < 0 ? css.length : end; continue; }
    if (ch === "{") { stack.push({ prelude: css.slice(start, i).trim(), from: i + 1 }); start = i + 1; }
    else if (ch === "}") {
      const top = stack.pop();
      if (top && !top.prelude.startsWith("@")) {
        const kf = stack.find((s) => s.prelude.startsWith("@keyframes"));
        out.push({ sel: kf ? kf.prelude : top.prelude, body: css.slice(top.from, i) });
      }
      start = i + 1;
    } else if (ch === ";" && stack.length === 0) start = i + 1;
  }
  return out;
}
function splitSelectors(sel) {
  const parts = []; let depth = 0, cur = "";
  for (const ch of sel) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(cur.trim()); cur = ""; } else cur += ch;
  }
  return [...parts, cur.trim()].filter(Boolean);
}
const stripNot = (s) => { let prev; do { prev = s; s = s.replace(/:not\([^()]*(\([^()]*\)[^()]*)*\)/g, ""); } while (s !== prev); return s; };
const needsYou = (s) => s.startsWith("@keyframes") ? /live|stall/.test(s) : NEEDS_YOU.some((re) => re.test(stripNot(s)));
async function liveRedCheck() {
  const sources = [];
  for (const f of ["tokens.css", "ui.css"]) sources.push({ name: f, css: await readFile(join(root, f), "utf8") });
  try { for (const f of (await readdir(join(root, "css"))).filter((x) => x.endsWith(".css"))) sources.push({ name: `css/${f}`, css: await readFile(join(root, "css", f), "utf8") }); } catch {}
  const pages = ["index.html", ...SCREENS.filter((s) => s !== "index").map((s) => `screens/${s}.html`)];
  for (const p of pages) {
    const html = await readFile(join(root, p), "utf8");
    [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].forEach((m, i) => sources.push({ name: `${p} <style #${i + 1}>`, css: m[1] }));
    for (const m of html.matchAll(/style="([^"]*)"/g)) if (LIVE_REF.test(m[1]) || LIVE_HEX.test(m[1])) fail(`live red: ${p} inline style="${m[1].slice(0, 60)}" (use a needs-you component)`);
  }
  let refs = 0;
  for (const { name, css } of sources) {
    if (name !== "tokens.css" && LIVE_HEX.test(css.replace(/\/\*[\s\S]*?\*\//g, ""))) fail(`live red: ${name} writes the live hex directly; use var(--live…) under a needs-you selector`);
    for (const r of cssRules(css)) {
      if (!LIVE_REF.test(r.body)) continue;
      refs++;
      const bad = splitSelectors(r.sel).filter((s) => !needsYou(s));
      if (bad.length) fail(`live red: ${name} uses var(--live…) outside needs-you: ${bad.join(" | ")}`);
    }
  }
  console.log(`ok   live-red allowlist checked (${refs} rule(s) reference var(--live…))`);
}
await liveRedCheck();

const server = createServer(async (req, res) => {
  const path = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  let data;
  try { data = await readFile(path); } catch { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" });
  res.end(data);
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

const FONT_HOSTS = ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"]; // may be blocked by network policy
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|JSESSIONID=|_normandy_session=|AKIA[0-9A-Z]{12,}|gh[pous]_[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY)/;
// One vocabulary for course/run state (UI_DESIGN.md §4). An element with data-course-s must say this in text.
const COURSE_WORD = { collected: "수집됨", auth: "인증 대기", failed: "실패", running: "(수집|전사) 중", queued: "대기", budget: "한도 대기" };
function watch(page, errors) {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    let host = ""; try { host = new URL(m.location().url).hostname; } catch {}
    if (!FONT_HOSTS.includes(host)) errors.push(`console: ${m.text()}`);
  });
  page.on("requestfailed", (r) => { if (r.url().startsWith(base)) errors.push(`request failed ${r.url()}`); });
  page.on("response", (r) => { if (r.url().startsWith(base) && r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
}
const stateOf = (page) => page.evaluate(() => document.body.dataset.state);
// 9. Hangul under 12px: every rendered text node and pseudo-element with Hangul, outside visually-hidden .sr labels.
const smallHangul = () => {
  const H = /[가-힣]/, out = [];
  const shown = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest(".sr");
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const el = n.parentElement;
    if (!el || !H.test(n.data) || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !shown(el)) continue;
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (px < 12) out.push(`${px}px “${n.data.trim().slice(0, 14)}”`);
  }
  for (const el of document.body.querySelectorAll("*")) {
    if (!shown(el)) continue;
    for (const p of ["::before", "::after"]) {
      const cs = getComputedStyle(el, p);
      if (H.test(cs.content) && cs.display !== "none" && parseFloat(cs.fontSize) < 12) out.push(`${cs.fontSize} ${p} ${cs.content.slice(0, 12)}`);
    }
  }
  return out;
};

for (const src of ["states.js", "shell.js"]) {
  if (SECRET.test(await readFile(join(root, src), "utf8"))) fail(`${src}: credential-like string in source`);
}

for (const name of SCREENS.filter((s) => !only || s === only)) {
  const file = name === "index" ? "index.html" : `screens/${name}.html`;
  if (SECRET.test(await readFile(join(root, file), "utf8"))) fail(`${name}: credential-like string in page source`);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  watch(page, errors); watch(m, errors);
  await page.goto(`${base}/${file}?review=off`, { waitUntil: "networkidle" });
  const states = await page.evaluate(() => (document.body.dataset.states || "ready:").split(" ").map((p) => p.split(":")[0]));
  for (const state of states) {
    await page.goto(`${base}/${file}?state=${state}&review=off`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(({ st, secret, words }) => {
      const when = [...document.querySelectorAll("[data-when]")];
      const mine = (el) => el.dataset.when.split(" ").includes(st);
      const shown = when.filter((el) => !el.hidden && mine(el));
      const leaked = when.filter((el) => !mine(el) && getComputedStyle(el).display !== "none").length;
      // 3. course-status elements name their state, from the shared vocabulary
      const courses = [...document.querySelectorAll("[data-course-s]")];
      const unlabeled = courses.filter((c) => {
        const w = words[c.dataset.courseS];
        return !w || !new RegExp(w).test(c.textContent.replace(/\s+/g, " "));
      }).map((c) => `${c.dataset.courseS}:“${c.textContent.trim().slice(0, 16)}”`);
      const shell = !!document.body.dataset.page;
      const wireCells = document.querySelectorAll(".wire .wire-cell[data-course-s]").length;
      const pw = [...document.querySelectorAll("input[type=password]")].filter((i) => i.value || i.getAttribute("value")).length;
      const text = document.documentElement.outerHTML + document.body.innerText + [...document.querySelectorAll("input, textarea")].map((i) => i.value).join(" ");
      const keyLike = new RegExp(secret).test(text);
      const links = [...document.querySelectorAll("a")].filter((a) => !a.classList.contains("skip"));
      const dead = links.filter((a) => {
        const h = a.getAttribute("href");
        if (h === null) return a.getAttribute("aria-disabled") !== "true"; // inert must say so
        if (a.getAttribute("aria-disabled") === "true") return true;        // a disabled link must not navigate
        return h === "" || (h.startsWith("#") && (h === "#" || !document.getElementById(h.slice(1))));
      }).map((a) => `${a.getAttribute("href")} "${a.textContent.trim().slice(0, 20)}"`);
      const tabs = [...document.querySelectorAll("[role=tab]")].filter((t) => {
        const p = document.getElementById(t.getAttribute("aria-controls") || "");
        return !t.id || !p || p.getAttribute("role") !== "tabpanel" || p.getAttribute("aria-labelledby") !== t.id;
      }).length;
      const unsourced = [...document.querySelectorAll(".feed .item, .notice")].filter((el) => !el.querySelector(".clip .from")).length;
      // 11. 속보 headline outranks every other headline (the nameplate is furniture, not a headline)
      const vis = (el) => el.checkVisibility({ visibilityProperty: true });
      const brk = [...document.querySelectorAll(".breaking :is(h1,h2,h3)")].filter(vis);
      let outranked = [];
      if (brk.length) {
        const top = Math.max(...brk.map((h) => parseFloat(getComputedStyle(h).fontSize)));
        outranked = [...document.querySelectorAll("h1, h2, h3")].filter((h) => vis(h) && !h.closest(".breaking, .mast, .colophon"))
          .filter((h) => parseFloat(getComputedStyle(h).fontSize) > top)
          .map((h) => `${getComputedStyle(h).fontSize} “${h.textContent.trim().slice(0, 14)}” > 속보 ${top}px`);
      }
      // 12. in the wire ticker the awaiting-auth cell must outweigh the failed cell
      const lum = (c) => { const k = c.startsWith("color(") ? 1 : 255; const v = c.replace(/^color\(\s*srgb/, "").match(/[\d.]+/g).slice(0, 3).map((x) => +x / k).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const pageBg = lum(getComputedStyle(document.body).backgroundColor);
      const weight = (el) => { if (!el) return null; const bg = getComputedStyle(el).backgroundColor; if (/rgba\(.*,\s*0\)$/.test(bg) || bg === "transparent") return 1; const [a, b] = [lum(bg), pageBg].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); };
      const wAuth = weight(document.querySelector('.wire [data-course-s="auth"]'));
      const wFail = weight(document.querySelector('.wire [data-course-s="failed"]'));
      const inverted = wAuth !== null && wFail !== null && !(wAuth > wFail) ? `auth ${wAuth.toFixed(2)}:1 ≤ failed ${wFail.toFixed(2)}:1` : "";
      return { shown: shown.length, leaked, courses: courses.length, unlabeled, shell, wireCells, pw, keyLike, dead, tabs, unsourced, outranked, inverted, needsWhen: when.length > 0 };
    }, { st: state, secret: SECRET.source, words: COURSE_WORD });
    const tag = `${name}[${state}]`;
    if (r.needsWhen && r.shown === 0) fail(`${tag}: no [data-when] block visible for this state`);
    if (r.leaked) fail(`${tag}: ${r.leaked} block(s) of another state are visible`);
    if (r.unlabeled.length) fail(`${tag}: course status without its text label: ${r.unlabeled.slice(0, 4).join(", ")}`);
    if (r.shell && !["loading", "first"].includes(state) && r.wireCells !== 6) fail(`${tag}: wire ticker shows ${r.wireCells} course cells, expected 6`);
    if (r.pw || r.keyLike) fail(`${tag}: credential-like value in DOM`);
    if (r.dead.length) fail(`${tag}: link(s) without a destination: ${r.dead.join(", ")}`);
    if (r.tabs) fail(`${tag}: ${r.tabs} tab(s) without a matching tabpanel`);
    if (r.unsourced) fail(`${tag}: ${r.unsourced} feed item(s)/notice(s) without a source line`);
    if (r.outranked.length) fail(`${tag}: headline larger than the 속보 headline: ${r.outranked.slice(0, 3).join(", ")}`);
    if (r.inverted) fail(`${tag}: wire ticker inverts the hierarchy (${r.inverted})`);
    const small = await page.evaluate(smallHangul);
    if (small.length) fail(`${tag}: ${small.length} Hangul text node(s) under 12px: ${small.slice(0, 4).join(", ")}`);
    if (shots) {
      await page.screenshot({ path: join(root, "screenshots", `${name}-${state}.png`), fullPage: true });
    }
    let sw = "";
    if (name !== "index") {
      // 5. phone width: no horizontal page scroll (regression: .sr labels once widened the page to 776px)
      await m.goto(`${base}/${file}?state=${state}&review=off`, { waitUntil: "networkidle" });
      await m.evaluate(() => document.fonts.ready);
      sw = await m.evaluate(() => document.documentElement.scrollWidth);
      if (sw > 390) fail(`${tag}[mobile]: page is ${sw}px wide at a 390px viewport`);
      const smallM = await m.evaluate(smallHangul);
      if (smallM.length) fail(`${tag}[mobile]: ${smallM.length} Hangul text node(s) under 12px: ${smallM.slice(0, 4).join(", ")}`);
      if (shots && state === states[0]) await m.screenshot({ path: join(root, "screenshots", `${name}-mobile.png`), fullPage: true });
    }
    console.log(`ok   ${tag} visible-blocks=${r.shown} course-status=${r.courses}${sw && ` mobile-width=${sw}`}`);
  }
  await m.close();

  // 8. demo path: the product buttons themselves move the flow forward
  const open = (state) => page.goto(`${base}/${file}?state=${state}&review=off`, { waitUntil: "networkidle" });
  if (name === "settings") {
    await open("first");
    await page.fill("#sid", "20260000"); await page.fill("#pw", "not-a-real-value");
    await page.click("button:has-text(\"저장하고 연결\")");
    if ((await stateOf(page)) !== "takeover") fail("settings: ‘저장하고 연결’ does not lead to takeover");
    if (await page.inputValue("#pw")) fail("settings: password field keeps its value after submit");
    if ((await stateOf(page)) !== "takeover") await open("takeover");
    await page.click("button:has-text(\"로그인 끝났어요\")");
    if ((await stateOf(page)) !== "verifying") fail("settings: ‘로그인 끝났어요’ does not lead to verifying");
    await page.waitForFunction(() => document.body.dataset.state === "resumed", null, { timeout: 5000 })
      .catch(() => fail("settings: verifying does not reach resumed"));
    if ((await stateOf(page)) !== "resumed") await open("resumed");
    const hold = page.locator(".hold");
    await hold.dispatchEvent("pointerdown");
    await page.waitForTimeout(1100);
    const label = (await hold.innerText()).replace(/\s+/g, " ").trim();
    if (label !== (await hold.getAttribute("data-done"))) fail(`settings: hold button reads “${label}” after the hold`);
    console.log("ran  settings[demo] first → takeover → verifying → resumed, hold label");
  }
  if (name === "study") {
    await open("draft");
    await page.click("#open-approve"); await page.click("#confirm");
    if ((await stateOf(page)) !== "ready") fail("study: ‘게시 승인’ does not lead to ready");
    if (await page.evaluate(() => document.getElementById("approve").open)) fail("study: approval dialog stays open");
    console.log("ran  study[demo] draft → ready");
  }
  if (name === "calendar") {
    await open("ready");
    await page.click("button:has-text(\"이 날짜로 확정\")");
    const c = await page.evaluate(() => ({ st: document.getElementById("cand1-st")?.textContent || "",
      pin: document.getElementById("cand1-pin")?.hidden === false, acts: document.getElementById("cand1-acts")?.hidden === true }));
    if (!c.st.startsWith("확정") || !c.pin || !c.acts) fail(`calendar: ‘이 날짜로 확정’ does not confirm the candidate (${JSON.stringify(c)})`);
    console.log("ran  calendar[demo] candidate → confirmed, pinned on the week");
  }
  if (errors.length) fail(`${name}: ${[...new Set(errors)].join(" | ")}`);
  if (shots && name !== "index") {
    if (name === "home" || name === "study") { // 야간판 is token-complete; spot-check two screens
      await page.goto(`${base}/${file}?state=${states[0]}&theme=dark&review=off`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(root, "screenshots", `${name}-dark.png`), fullPage: true });
    }
  }
  await page.close();
}
await browser.close();
server.close();
console.log(failures ? `\n${failures} failure(s)` : "\nall screens and states pass");
process.exit(failures ? 1 : 0);
