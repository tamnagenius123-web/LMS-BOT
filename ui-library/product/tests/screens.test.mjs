// Screen check + screenshots. Serves ui-library/product over a local HTTP server, opens every
// screen in every declared state (body[data-states]) with Chromium, and checks:
//   1. no page errors, no console errors (blocked external font requests excepted), no failed same-origin requests
//   2. each state shows at least one [data-when] block for that state, and every block of another state is hidden
//   3. every course status in the shell carries a text label, not color alone
//   4. no credential-looking string in the served source, the live DOM (attributes included) or input values
//   5. at 390px width the page does not scroll sideways, in every state
//   6. every link has a destination: same-page #links resolve, a link without one is aria-disabled with no href
//   7. tabs and tabpanels point at each other; every feed item and notice carries its source line
//   8. the demo path (docs/design/ui/FLOW.md) advances by clicking the product buttons, without the review bar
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

const FONT_HOSTS = ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"]; // may be blocked by network policy
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|JSESSIONID=|_normandy_session=|AKIA[0-9A-Z]{12,}|gh[pous]_[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY)/;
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
    const r = await page.evaluate(({ st, secret }) => {
      const when = [...document.querySelectorAll("[data-when]")];
      const mine = (el) => el.dataset.when.split(" ").includes(st);
      const shown = when.filter((el) => !el.hidden && mine(el));
      const leaked = when.filter((el) => !mine(el) && getComputedStyle(el).display !== "none").length;
      const courses = [...document.querySelectorAll(".side .crs")];
      const unlabeled = courses.filter((c) => c.dataset.s && !c.querySelector(".sr")?.textContent.trim()).length;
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
      return { shown: shown.length, leaked, courses: courses.length, unlabeled, pw, keyLike, dead, tabs, unsourced, needsWhen: when.length > 0 };
    }, { st: state, secret: SECRET.source });
    const tag = `${name}[${state}]`;
    if (r.needsWhen && r.shown === 0) fail(`${tag}: no [data-when] block visible for this state`);
    if (r.leaked) fail(`${tag}: ${r.leaked} block(s) of another state are visible`);
    if (r.unlabeled) fail(`${tag}: ${r.unlabeled} course status(es) without a text label`);
    if (r.pw || r.keyLike) fail(`${tag}: credential-like value in DOM`);
    if (r.dead.length) fail(`${tag}: link(s) without a destination: ${r.dead.join(", ")}`);
    if (r.tabs) fail(`${tag}: ${r.tabs} tab(s) without a matching tabpanel`);
    if (r.unsourced) fail(`${tag}: ${r.unsourced} feed item(s)/notice(s) without a source line`);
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
      if (shots && state === states[0]) await m.screenshot({ path: join(root, "screenshots", `${name}-mobile.png`), fullPage: true });
    }
    console.log(`ok   ${tag} visible-blocks=${r.shown} courses=${r.courses}${sw && ` mobile-width=${sw}`}`);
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
