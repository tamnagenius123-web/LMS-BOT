// U75: option C's 오늘 사용량 card stays current. After a paid action finishes (the draft and ask clients' paid event, and
// the summary and quiz paths' 'student-proposal-finished') usage is read again in place, and again just after 00:00 KST.
// A re-read that fails keeps the last figures and says they may be out of date; 남음 is labelled so. 설정 at 1440 and
// 390. Build apps/web first; the student API is synthetic and same-origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u75-usage-reread.invalid";
// an unmetered day carries the default cap (the contract's rule)
const day = (d, spent, held = 0) => spent > 0 ? { day: d, metered: true, spentUSD: spent, heldUSD: held, capUSD: 3, capSource: "explicit",
  capReached: false, byRoute: { generation: spent } } : { day: d, metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default",
  capReached: false, byRoute: {} };

async function open(browser, width, clock) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", reducedMotion: "reduce" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  if (clock) await page.clock.install({ time: clock });
  const state = { usage: day("2026-09-15", 1.5, 0.3), reads: 0 };
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
    if (url.pathname === "/api/student/usage") { state.reads++; return state.usage ? route.fulfill({ json: state.usage }) : route.fulfill({ status: 503, json: {} }); }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`${origin}/?ui=c&onboarding=0#settings`);
  const card = page.locator("#v-settings .use-l");
  await card.waitFor();
  return { ctx, page, state, errors, card };
}
const left = async card => (await card.innerText()).replace(/\s+/g, " ");

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const { ctx, page, state, errors, card } = await open(browser, width);
    try {
      assert.match(await left(card), /남음 US\$1\.20/);
      // a draft or ask finished: spend went up, the card follows without a reload and without blanking to 확인 중
      state.usage = day("2026-09-15", 2.2, 0.3);
      await page.evaluate(() => document.dispatchEvent(new Event("student-paid-action-finished")));
      await page.waitForFunction(() => /남음\s*US\$0\.50/.test(document.querySelector("#v-settings .use-l")?.textContent ?? ""));
      // a summary or quiz finished
      state.usage = day("2026-09-15", 2.5, 0.2);
      await page.evaluate(() => document.dispatchEvent(new Event("student-proposal-finished")));
      await page.waitForFunction(() => /남음\s*US\$0\.30/.test(document.querySelector("#v-settings .use-l")?.textContent ?? ""));
      assert.equal(await page.locator("#v-settings .use-stale").count(), 0);
      // the re-read fails: the last figures stay, the card says they may be old, and 남음 is labelled so
      state.usage = null;
      await page.evaluate(() => document.dispatchEvent(new Event("student-paid-action-finished")));
      const stale = page.locator("#v-settings .use-stale[role=status]");
      await stale.waitFor();
      assert.match(await stale.innerText(), /최신 사용량을 다시 읽지 못했어요 · 아래 값은 마지막으로 읽은 2026-09-15 기준이라 최신이 아닐 수 있어요/);
      assert.match(await left(card), /남음\(최신 아님\) US\$0\.30/);
      assert.match(await page.locator("#v-settings .use-spent").innerText(), /US\$2\.50/, "never a zero or 모름 after a failed re-read");
      const box = await stale.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, `the note fits at ${width}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no horizontal scroll");
      if (process.env.U75_SHOTS) await stale.locator("xpath=..").screenshot({ path: `${process.env.U75_SHOTS}/u75-stale-${width}.png` });
      // the next good read clears the note
      state.usage = day("2026-09-15", 2.5, 0);
      await page.evaluate(() => document.dispatchEvent(new Event("student-paid-action-finished")));
      await page.waitForFunction(() => !document.querySelector("#v-settings .use-stale"));
      assert.match(await left(card), /남음 US\$0\.50/);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
  // the KST day change: at 23:58 KST the card shows today's spend; just after midnight it reads the new day
  for (const width of [1440, 390]) {
    const { ctx, page, state, errors, card } = await open(browser, width, new Date("2026-09-15T14:58:00Z"));
    try {
      assert.match(await left(card), /남음 US\$1\.20/);
      const before = state.reads;
      state.usage = day("2026-09-16", 0);
      await page.clock.fastForward("01:00");
      assert.equal(state.reads, before, "nothing is read before 00:00 KST");
      await page.clock.fastForward("01:30");
      await page.locator("#v-settings .use-none").filter({ hasText: "유료 호출 없음" }).waitFor();
      assert.match(await page.locator("#v-settings .use-why").innerText(), /2026-09-16/);
      assert.equal(state.reads, before + 1);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
  console.log("PASS: option C re-reads usage after paid actions and at 00:00 KST, keeps the last figures on a failed re-read and says so (1440, 390).");
} finally { await browser.close(); }
