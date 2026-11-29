// Screen check + screenshots. Serves ui-library/product over a local HTTP server, opens every
// screen in every declared state (body[data-states]) with Chromium, and checks:
//   1. no page errors or failed same-origin requests
//   2. each state shows at least one [data-when] block for that state (no missing variant)
//   3. every course status in the shell carries a text label, not color alone
//   4. no credential value reaches the DOM (password values, key-shaped strings, cookies)
//   5. at 390px width the page does not scroll sideways
// Usage: node ui-library/product/tests/screens.test.mjs [--shots] [--only=home]
// --shots writes PNGs to ui-library/product/screenshots/ (1440×900 desktop, 390×844 mobile).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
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
let failures = 0;
const fail = (msg) => { failures++; console.log(`FAIL ${msg}`); };

for (const name of SCREENS.filter((s) => !only || s === only)) {
  const file = name === "index" ? "index.html" : `screens/${name}.html`;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (r) => { if (r.url().startsWith(base)) errors.push(`request failed ${r.url()}`); });
  page.on("response", (r) => { if (r.url().startsWith(base) && r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(`${base}/${file}?review=off`, { waitUntil: "networkidle" });
  const states = await page.evaluate(() => (document.body.dataset.states || "ready:").split(" ").map((p) => p.split(":")[0]));
  for (const state of states) {
    await page.goto(`${base}/${file}?state=${state}&review=off`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate((st) => {
      const shown = [...document.querySelectorAll("[data-when]")].filter((el) => !el.hidden && el.dataset.when.split(" ").includes(st));
      const courses = [...document.querySelectorAll(".side .crs")];
      const unlabeled = courses.filter((c) => c.dataset.s && !c.querySelector(".sr")?.textContent.trim()).length;
      const pw = [...document.querySelectorAll("input[type=password]")].filter((i) => i.value || i.getAttribute("value")).length;
      const text = document.body.innerText + [...document.querySelectorAll("input")].map((i) => i.value).join(" ");
      const keyLike = /(sk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|JSESSIONID=|_normandy_session=)/.test(text);
      return { shown: shown.length, courses: courses.length, unlabeled, pw, keyLike, needsWhen: !!document.querySelector("[data-when]") };
    }, state);
    const tag = `${name}[${state}]`;
    if (r.needsWhen && r.shown === 0) fail(`${tag}: no [data-when] block visible for this state`);
    if (r.unlabeled) fail(`${tag}: ${r.unlabeled} course status(es) without a text label`);
    if (r.pw || r.keyLike) fail(`${tag}: credential-like value in DOM`);
    if (shots) {
      await page.screenshot({ path: join(root, "screenshots", `${name}-${state}.png`), fullPage: true });
    }
    console.log(`ok   ${tag} visible-blocks=${r.shown} courses=${r.courses}`);
  }
  if (errors.length) fail(`${name}: ${[...new Set(errors)].join(" | ")}`);
  if (name !== "index") {
    // 5. phone width: no horizontal page scroll (regression: .sr labels once widened the page to 776px)
    const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await m.goto(`${base}/${file}?state=${states[0]}&review=off`, { waitUntil: "networkidle" });
    await m.evaluate(() => document.fonts.ready);
    const sw = await m.evaluate(() => document.documentElement.scrollWidth);
    if (sw > 390) fail(`${name}[mobile]: page is ${sw}px wide at a 390px viewport`);
    else console.log(`ok   ${name}[mobile] scrollWidth=${sw}`);
    if (shots) await m.screenshot({ path: join(root, "screenshots", `${name}-mobile.png`), fullPage: true });
    await m.close();
  }
  if (shots && name !== "index") {
    if (name === "home" || name === "study") { // dark theme is token-complete; spot-check two screens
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
