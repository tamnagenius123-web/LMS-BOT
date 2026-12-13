// DP04.23 · Option C outside Korea and across midnight. The same instant must read the same in every browser zone:
// deadlines, lectures and attendance windows are KST, so an exchange student in Los Angeles, a student travelling
// through London or Auckland, and one in Seoul see the same dates, weekdays, times, D-days, today grouping, week and
// overdue state. Each instant (23:59 and 00:01 KST on a Sunday→Monday boundary and at a month end) renders Today,
// the calendar's day/week/month views and the courses view over the DP04.6 `full` synthetic scenario; the text of
// each view in every zone must equal Seoul's, and Seoul's must carry the expected KST date. A device clock a few
// minutes either side of the server's observation time must not flip the stale state.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-kst-zones-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://kst-zones.invalid";
const ZONES = ["Asia/Seoul", "America/Los_Angeles", "Europe/London", "Pacific/Auckland"];
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const INSTANTS = [
  { at: "2026-09-13T23:59:00+09:00", m: 9, d: 13, dow: 0, label: "Sunday 23:59 KST" },
  { at: "2026-09-14T00:01:00+09:00", m: 9, d: 14, dow: 1, label: "Monday 00:01 KST" },
  { at: "2026-09-30T23:59:00+09:00", m: 9, d: 30, dow: 3, label: "month end 23:59 KST" },
  { at: "2026-10-01T00:01:00+09:00", m: 10, d: 1, dow: 4, label: "first of the month 00:01 KST" },
];
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** The visible text of each option C view at one instant, in one browser zone and width. */
async function views({ at, zone, width, height }) {
  const context = await browser.newContext({ viewport: { width, height }, timezoneId: zone, locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block" });
  try {
    await mountLiveApp(context, { html, origin });
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.clock.setFixedTime(new Date(at));
    const text = () => page.evaluate(() => [document.querySelector(".topbar")?.innerText ?? "", document.querySelector("#c-views")?.innerText ?? ""].join("\n"));
    const settle = async () => {
      await page.waitForFunction(re => !new RegExp(re).test(document.querySelector("#c-views")?.innerText ?? ""), LOADING.source);
      await page.waitForTimeout(150);
    };
    const out = {};
    await page.goto(origin + "/?ui=c&onboarding=0#today");
    // the browser really is in that zone: its own local hour differs from KST outside Seoul
    const local = await page.evaluate(() => ({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, hour: new Date().getHours() }));
    assert.equal(local.zone, zone);
    assert.equal(local.hour === new Date(new Date(at).getTime() + 9 * 3_600_000).getUTCHours(), zone === "Asia/Seoul", `${zone}: local hour is ${zone === "Asia/Seoul" ? "" : "not "}KST`);
    const shows = t => page.waitForFunction(x => (document.querySelector("#c-views")?.innerText ?? "").includes(x), t);
    await shows("테스트 과목 A");
    await settle(); out.today = await text();
    await page.goto(origin + "/?ui=c&onboarding=0#calendar");
    for (const [mode, label] of [["week", "주"], ["month", "월"], ["day", "일"]]) {
      await page.getByRole("tab", { name: label, exact: true }).click();
      await page.locator(`#c-cal-body[data-mode="${mode}"]`).waitFor();
      await settle(); out[`calendar-${mode}`] = await text();
    }
    await page.goto(origin + "/?ui=c&onboarding=0#courses");
    await shows("테스트 과목 B");
    await settle(); out.courses = await text();
    assert.deepEqual(errors, [], `${zone} ${at}: no page error`);
    return out;
  } finally { await context.close(); }
}

let compared = 0;
try {
  for (const [width, height, zones] of [[1440, 900, ZONES], [390, 844, ["Asia/Seoul", "America/Los_Angeles", "Pacific/Auckland"]]]) {
    for (const i of INSTANTS) {
      const seoul = await views({ at: i.at, zone: "Asia/Seoul", width, height });
      // Seoul's own reading is the KST one: the clock's date and weekday are the expected KST day.
      assert.match(seoul.today, new RegExp(`${i.m}/${i.d}\\(${DOW[i.dow]}\\)|${i.m}월 ${i.d}일 ${DOW[i.dow]}`), `${width} ${i.label}: Today names the KST day`);
      for (const zone of zones.slice(1)) {
        const other = await views({ at: i.at, zone, width, height });
        for (const view of Object.keys(seoul)) {
          assert.equal(other[view], seoul[view], `${width} ${i.label} ${zone}: ${view} reads exactly as in Seoul`);
          compared++;
        }
      }
    }
  }

  // The memory surface (설정 · 내 기억): a confirmed memory's 갱신일 and 확인 기한 at 00:01 KST Monday read the same everywhere.
  const MEMORY_AT = "2026-09-13T15:01:00Z";
  const memoryPage = { items: [{ operationId: "test-op-1", artifactId: "test-memory/1", revisionId: "1", contentHash: "h".repeat(64),
    state: "confirmed", statement: "테스트 기억: 실습은 화요일에 복습해요.", scope: { kind: "user" }, updatedAt: MEMORY_AT,
    reason: null, expiresAt: MEMORY_AT, evidence: [] }], next: null, canManage: false, decisionPath: null };
  const memory = {};
  for (const zone of ZONES) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: zone, locale: "ko-KR", serviceWorkers: "block" });
    await mountLiveApp(context, { html, origin, answer: (method, path) => path === "/memory/review" ? [200, memoryPage] : undefined });
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    await page.clock.setFixedTime(new Date("2026-09-14T09:00:00+09:00"));
    await page.goto(origin + "/?ui=c&onboarding=0#settings");
    const panel = page.locator("details", { has: page.locator("summary", { hasText: "내 기억" }) }).last();
    await panel.locator("summary").first().click();
    const card = panel.locator("article", { hasText: "테스트 기억" });
    await card.waitFor();
    memory[zone] = await card.innerText();
    await context.close();
  }
  for (const zone of ZONES) {
    assert.match(memory[zone], /갱신일 · 2026년 9월 14일\(월\)/, `${zone}: 갱신일 is the KST day`);
    assert.match(memory[zone], /확인 기한 · 2026년 9월 14일\(월\) 00:01 KST/, `${zone}: 확인 기한 is the KST time`);
    assert.equal(memory[zone], memory["Asia/Seoul"], `${zone}: the memory card reads exactly as in Seoul`);
  }

  // A device clock several minutes off the server's observation time (09:40 KST, 9/15) does not flip fresh/stale.
  for (const at of ["2026-09-15T09:35:00+09:00", "2026-09-15T09:45:00+09:00"]) {
    const v = await views({ at, zone: "America/Los_Angeles", width: 1440, height: 900 });
    assert.doesNotMatch(v.today, /오늘은 모름|오늘 갱신 전|새로 온 것 · 모름/, `${at}: the round is not shown as stale`);
  }
  console.log(`c-kst-zones-chromium: passed (${compared} view comparisons + the memory card in 4 zones; 4 instants across midnight and a month end; zones ${ZONES.join(", ")}; 1440 and 390; clock skew ±5 min)`);
} finally {
  await browser.close();
}
