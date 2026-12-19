// U139: a device clock that is not Seoul time. (a) A device 7 minutes fast re-reads usage at its own 00:00 KST, before
// the server's day rolls over; the card must still reach the new Seoul day (the 일일 한도 stop line from yesterday goes)
// without the tab being hidden and shown. (b) The morning drop plays once per Seoul day: a reload at 09:30 KST the same
// Seoul day does not play it again (it was keyed by the UTC day, which turns at 09:00 KST), and the next Seoul day does.
// 1440 and 390, synthetic routes, Playwright's clock. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/u139-kst-day-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u139-kst-day.invalid";
const KST = 9 * 3_600_000, SKEW = 7 * 60_000;
const seoulDay = t => new Date(t + KST).toISOString().slice(0, 10);
const STOP = "일일 한도에 닿아 유료 호출이 멈췄어요";

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const failures = []; let total = 0;
const is = (name, ok, detail = "") => { total++; if (!ok) { failures.push(name); console.log(`FAIL ${name}${detail ? "  — " + detail : ""}`); } };
try {
  for (const width of [1440, 390]) {
    const w = n => `${n}-${width}`;
    // (a) usage across the server's midnight with a fast device clock
    {
      let device = Date.parse("2026-09-15T14:56:00Z"); // the device's 23:56 KST; the server's is 23:49
      const usage = () => { const day = seoulDay(device - SKEW), capped = day === "2026-09-15";
        return { day, metered: true, spentUSD: capped ? 4.6 : 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: capped, byRoute: capped ? { generation: 4.6 } : {} }; };
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });
      await mountLiveApp(ctx, { html, origin, answer: (m, path) => path === "/api/student/usage" ? [200, usage()] : undefined });
      const p = await ctx.newPage(); p.setDefaultTimeout(8000);
      await p.clock.install({ time: device });
      await p.goto(`${origin}/?ui=c&onboarding=0#settings`); await p.waitForTimeout(800);
      const stopShown = async () => (await p.locator("#v-settings").innerText()).includes(STOP);
      is(w("a-capped-before-midnight"), await stopShown());
      const step = async ms => { await p.clock.runFor(ms); device += ms; await p.waitForTimeout(150); };
      await step(5 * 60_000); // the device's 00:01: its midnight re-read ran at the server's 23:53 and named yesterday
      is(w("a-early-reread-still-yesterday"), await stopShown());
      for (let i = 0; i < 10; i++) await step(60_000); // the device's 00:11, the server's 00:04
      is(w("a-new-day-without-hide-show"), !(await stopShown()), (await p.locator("#v-settings .use").first().innerText()).slice(0, 80));
      await ctx.close();
    }
    // (b) the morning drop is keyed by the Seoul day (preview, where the drop plays; it spends its once-per-day key in
    // sessionStorage when it plays, so a load that plays it changes the key and one that does not leaves it as it was)
    {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR", reducedMotion: "no-preference" });
      await mountLiveApp(ctx, { html, origin });
      // Each load is a page at its own clock carrying the tab's key from the load before (sessionStorage is per tab).
      let carried = null;
      const load = async iso => {
        const p = await ctx.newPage(); p.setDefaultTimeout(8000);
        await p.clock.install({ time: new Date(iso) });
        if (carried) await p.addInitScript(k => { if (!sessionStorage.getItem("lms-bot.v1.c.drop")) sessionStorage.setItem("lms-bot.v1.c.drop", k); }, carried);
        await p.goto(`${origin}/?mode=preview&ui=c&onboarding=0#today`); await p.waitForTimeout(1200);
        const after = await p.evaluate(() => sessionStorage.getItem("lms-bot.v1.c.drop"));
        const played = after !== carried; carried = after; await p.close();
        return { played, after };
      };
      let r = await load("2026-09-16T08:30:00+09:00"); // UTC 9/15 23:30
      is(w("b-first-load-drops"), r.played && r.after === "2026-09-16", JSON.stringify(r));
      r = await load("2026-09-16T09:30:00+09:00"); // UTC 9/16 00:30: the UTC day turned, the Seoul day did not
      is(w("b-same-seoul-day-no-drop"), !r.played, JSON.stringify(r));
      r = await load("2026-09-17T00:10:00+09:00"); // UTC still 9/16, but a new Seoul day
      is(w("b-next-seoul-day-drops"), r.played && r.after === "2026-09-17", JSON.stringify(r));
      await ctx.close();
    }
  }
} finally { await browser.close(); }
console.log(`${total - failures.length}/${total} KST day checks passed`);
assert.equal(failures.length, 0);
