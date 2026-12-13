// Probe (not for merge): a phone whose clock is 7 minutes fast, with 오늘 open 5 minutes before a reminder opens (real
// time). The route answers like the real one: the reminder has not opened yet, so nextOpensAt stays the same instant.
//   node apps/web/build.mjs && node --import tsx tests/probe-tz-reminder-skew-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://tz-skew.invalid";
const OPENS = "2026-09-15T10:10:00+09:00";                       // the real opening
const DEVICE = new Date(Date.parse(OPENS) + 2 * 60_000);          // real 10:05, device 7 min fast → 10:12
const browser = await chromium.launch({ headless: true });
try {
  for (const [width, timezoneId] of [[1440, "America/Los_Angeles"], [390, "UTC"]]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", timezoneId });
    await mountLiveApp(context, { html, origin });
    let lists = 0;
    await context.route("**/api/student/attendance-reminders", async route => {
      const command = JSON.parse(route.request().postData() ?? "{}");
      if (command.action !== "list") return route.fulfill({ status: 404, json: null });
      lists++;
      return route.fulfill({ json: { setting: { windows: [{ kind: "deadline", leadMinutes: 1440 }], updatedAt: "v1" }, receipts: [], nextOpensAt: OPENS } });
    });
    const page = await context.newPage();
    await page.clock.install({ time: DEVICE });
    await page.goto(origin + "/?onboarding=0#today");
    await page.getByRole("region", { name: "출석·마감 알림" }).getByText("지금 알릴 것이 없어요").waitFor();
    const before = lists;
    for (let i = 0; i < 10; i++) { await page.clock.runFor(1_000); await page.waitForTimeout(50); }
    const extra = lists - before;
    console.log(`${width} ${timezoneId}: ${extra} list reads in 10 s of a clock 7 min fast`);
    assert.ok(extra <= 1, `${width} ${timezoneId}: the pane re-lists every second while the device clock is ahead (${extra} reads in 10 s)`);
    await context.close();
  }
} finally { await browser.close(); }
