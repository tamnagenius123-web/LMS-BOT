// BK04.1: option C's usage meter shows the daily cap the counter enforces, saying whether it is the default (기본 한도)
// or a configured one, and when a paid call stopped at that cap it says so with the Seoul day the cap refills. In 설정
// and ⌘J at 1440 and 390, light and dark. Build apps/web first; the student API is synthetic, same-origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://bk04-1-cap.invalid";
const day = "2026-09-15";
const usageOf = patch => ({ day, metered: true, spentUSD: 1.5, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false,
  byRoute: { generation: 1.5 }, ...patch });
const STOP = "일일 한도에 닿아 유료 호출이 멈췄어요 · 한도는 2026-09-16 0시(한국 시간)에 다시 채워져요";

async function open(browser, { width, dark, usage }) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", colorScheme: dark ? "dark" : "light" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
    if (url.pathname === "/api/student/usage") return route.fulfill({ json: usage });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`${origin}/?ui=c&onboarding=0${dark ? "&theme=dark" : ""}#settings`);
  return { ctx, page, errors };
}
const overflowsX = page => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
let n = 0;
try {
  for (const width of [1440, 390]) for (const dark of [false, true]) {
    // 1. the default cap, nothing stopped: the figure and its source, no stop line
    let { ctx, page, errors } = await open(browser, { width, dark, usage: usageOf({}) });
    try {
      const meter = page.locator("#v-settings [role=meter][aria-label='오늘 사용량']");
      await meter.waitFor();
      assert.match(await meter.getAttribute("aria-valuetext"), /일일 한도 US\$5\.00 \(기본 한도\)/);
      const cap = page.locator("#v-settings .use-cap");
      assert.match((await cap.innerText()).replace(/\s+/g, " "), /\/ US\$5\.00 기본 한도/);
      assert.equal(await page.locator("#v-settings .use-stop").count(), 0, "nothing stopped, no stop line");
      assert.doesNotMatch(await page.locator("#v-settings").innerText(), /한도 정보 없음/);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }

    // 2. a paid call refused at the cap: the stop line, as a status, readable, in 설정 and ⌘J, with no sideways scroll
    ({ ctx, page, errors } = await open(browser, { width, dark, usage: usageOf({ spentUSD: 4.6, byRoute: { generation: 4.6 }, capReached: true }) }));
    try {
      const stop = page.locator("#v-settings .use-stop[role=status]");
      await stop.waitFor();
      assert.equal((await stop.innerText()).trim(), STOP);
      const look = await stop.evaluate(el => {
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        return { color: s.color, bg: s.backgroundColor, right: r.right, vw: window.innerWidth, h: r.height };
      });
      assert.notEqual(look.color, look.bg, "the stop line is readable on its own surface");
      assert.ok(look.right <= look.vw && look.h > 0, `the stop line fits the viewport (${look.right}/${look.vw})`);
      assert.equal(await overflowsX(page), false, "no horizontal page scroll");
      assert.match(await page.locator("#v-settings .use-l").innerText(), /남음\s*US\$0\.40/);
      await page.keyboard.press("Control+j");
      const inPanel = page.locator("#c-apanel .use-stop[role=status]");
      await inPanel.waitFor();
      assert.equal((await inPanel.innerText()).trim(), STOP);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }

    // 3. the default cap on a day with no paid call yet: 유료 호출 없음 with the cap, never US$0 or 한도 정보 없음
    ({ ctx, page, errors } = await open(browser, { width, dark,
      usage: { day, metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} } }));
    try {
      const block = page.locator("#v-settings .use").first();
      await block.waitFor();
      assert.match((await block.innerText()).replace(/\s+/g, " "), /유료 호출 없음 일일 한도 US\$5\.00 기본 한도/);
      assert.doesNotMatch(await page.locator("#v-settings").innerText(), /US\$0\.00|한도 정보 없음/);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
    n++;
  }
  const explicit = await open(browser, { width: 1440, usage: usageOf({ capUSD: 3, capSource: "explicit" }) });
  try {
    await explicit.page.locator("#v-settings [role=meter]").waitFor();
    assert.match((await explicit.page.locator("#v-settings .use-cap").innerText()).replace(/\s+/g, " "), /\/ US\$3\.00 설정된 한도/);
  } finally { await explicit.ctx.close(); }
  console.log(`PASS: option C shows the enforced daily cap with its source and a paid call stopped at it (${n}/4 width × theme), and an explicit cap as 설정된 한도.`);
} finally { await browser.close(); }
