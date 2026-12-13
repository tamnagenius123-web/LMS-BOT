// DP04.9: option C 결과 평가 (TF02 ratings) under injected failures, over the shared helper (tests/live-failure-injection.mjs).
// Build first (node apps/web/build.mjs), then: node --import tsx tests/dp04-9-ratings-chromium.mjs. Synthetic data only.
//   - the rateable-draft list read fails (401/403/409/503/timeout/offline): the unknown is named, never shown as "nothing to
//     rate"; a reload is offered (a read can be retried) and works once the network heals; nothing leaks.
//   - an empty-but-valid list stays an honest empty (no card, no failure copy).
//   - a rating refused (403) or conflicting (409) says so and offers no retry (it cannot succeed); 503 keeps 보내기.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LEAK_SENTINEL, LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dp04-9-ratings.invalid", RUN = "test-run-rating-1", TITLE = "테스트 과목 A 3주차 복습 초안";
const row = { draft: { artifactId: "test-study/draft-1", revisionId: "1" }, runId: RUN, title: TITLE, overview: "테스트용 합성 복습 초안입니다.",
  courseKey: "2026-2/TEST-A/01", weekKey: "2026-W38", state: "draft", observedAt: "2026-09-15T00:50:00.000Z", publication: null,
  units: [{ unitId: "u1", header: "합성 단원", summary: "합성 요약", selfTest: [], checkpoints: [] }], violations: [] };
const FAILED_LIST = "평가 기록을 불러오지 못했어요";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};

/** One fresh page on 복습 노트 with the rating list answered by `list`, and rates answered by `rate`. */
async function open(width, { listMode, rate } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  const net = await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
    if (path === "/api/student/study-drafts" && body?.action !== "confirm") return [200, { drafts: [row], cursor: null }];
    if (path === "/api/student/feedback" && body?.kind === "rate" && rate) return rate();
    return undefined;
  } });
  if (listMode) net.fail(["/api/student/study-drafts"], listMode, () => ({ drafts: [], cursor: null }));
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  await page.goto(origin + "/?onboarding=0#notes/study");
  return { context, net, page, card: page.getByRole("region", { name: `${TITLE} 결과 평가` }) };
}
const text = page => page.evaluate(() => document.body.innerText);

try {
  for (const width of [1440, 390]) {
    for (const mode of ["401", "403", "409", "503", "timeout", "offline"]) {
      await check(`${width} list ${mode}: the unknown is named, nothing leaks, and a reload works after healing`, async () => {
        const { context, net, page, card } = await open(width, { listMode: mode });
        try {
          await page.getByText(FAILED_LIST).first().waitFor();
          assert.equal(await card.count(), 0);
          const body = await text(page);
          assert.equal(leaked(body), false, "no raw error body, key or tenant id");
          assert.doesNotMatch(body.split(FAILED_LIST)[0].slice(-200) + body.split(FAILED_LIST)[1]?.slice(0, 200), LOADING);
          net.heal();
          await page.getByRole("button", { name: "평가할 결과 다시 불러오기" }).click();
          await card.waitFor();
          assert.equal((await text(page)).includes(FAILED_LIST), false, "the failure line clears");
        } finally { await context.close(); }
      });
    }
    await check(`${width} list empty-but-valid: an honest empty, no card and no failure copy`, async () => {
      const { context, page, card } = await open(width, { listMode: "empty" });
      try {
        await page.waitForTimeout(800);
        assert.equal(await card.count(), 0);
        assert.equal((await text(page)).includes(FAILED_LIST), false);
      } finally { await context.close(); }
    });
    for (const [status, copy, retry] of [[403, "이 결과는 평가할 수 없어요.", false], [409, "이미 다른 평가를 보냈어요.", false],
      [503, "지금은 보낼 수 없어요. 다시 눌러 주세요.", true]]) {
      await check(`${width} rate ${status}: "${copy}" ${retry ? "keeps" : "offers no"} retry, focus on the status, nothing leaks`, async () => {
        const { context, page, card } = await open(width, { rate: () => [status, { code: "x", detail: LEAK_SENTINEL }] });
        try {
          await card.waitFor();
          await card.getByRole("button", { name: "도움이 됐어요" }).click();
          await card.getByRole("button", { name: "보내기" }).click();
          await card.getByText(copy).waitFor();
          assert.equal(await card.getByRole("button", { name: "보내기" }).count(), retry ? 1 : 0);
          assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "status");
          assert.equal(leaked(await text(page)), false);
        } finally { await context.close(); }
      });
    }
  }
} finally { await browser.close(); }
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} DP04.9 rating scenarios passed`);
process.exit(failed.length ? 1 : 0);
