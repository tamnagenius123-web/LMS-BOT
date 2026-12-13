// TF01.1: option C's 설정 shows the signed-in student's own runs, grouped by logical run, at 1440 and 390. A retry that
// succeeded keeps its failed attempt and cost; an unknown cost reads 비용 모름, never US$0; today's total is settled plus
// held only when it reconciles, otherwise it says so. Build apps/web first; the student API is synthetic, same-origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-run-history.invalid";
const DAY = "2026-09-15";

const attempt = (o) => ({ taskType: "assignment-draft", day: DAY, outcome: "success", failureCause: null, reason: null,
  route: "generation", model: "fixture/model", settledUSD: 0.02, heldUSD: 0, durationMs: 1200, ...o });
const today = (o) => ({ day: DAY, settledUSD: 0, heldUSD: 0, unknownCostAttempts: 0, totalUSD: 0, reconciliation: "reconciled", issues: [], ...o });
const CASES = {
  empty: { day: DAY, runs: [], today: today({}) },
  failed: { day: DAY, today: today({ settledUSD: 0.034, totalUSD: 0.034 }), runs: [
    { taskType: "assignment-draft", trigger: "student", outcome: "success", attempts: [
      attempt({ outcome: "failure", failureCause: "timeout", reason: "시간 초과", settledUSD: 0.01 }), attempt({})] },
    { taskType: "agent-proposal", trigger: "student", outcome: "failure", attempts: [
      attempt({ taskType: "agent-proposal", outcome: "failure", failureCause: "parse_error", reason: "응답을 읽지 못했습니다", settledUSD: 0.004 })] }] },
  held: { day: DAY, today: today({ heldUSD: 0.05, unknownCostAttempts: 1, totalUSD: 0.05 }), runs: [
    { taskType: "study-page", trigger: "collection", outcome: "failure", attempts: [
      attempt({ taskType: "study-page", outcome: "failure", failureCause: "unknown_outcome", reason: "결과를 확인하지 못했습니다", settledUSD: null, heldUSD: 0.05 })] }] },
  reconciledLater: { day: DAY, today: today({ settledUSD: 0.04, totalUSD: 0.04 }), runs: [
    { taskType: "study-page", trigger: "collection", outcome: "failure", attempts: [
      attempt({ taskType: "study-page", outcome: "failure", failureCause: "unknown_outcome", reason: "결과를 확인하지 못했습니다", settledUSD: 0.04 })] }] },
  unreconciled: { day: DAY, today: today({ settledUSD: 0.02, unknownCostAttempts: 1, totalUSD: null, reconciliation: "unreconciled",
    issues: ["settled_mismatch", "unknown_cost_not_held"] }), runs: [
    { taskType: "study-page", trigger: "collection", outcome: "success", attempts: [
      attempt({ taskType: "study-page", outcome: "failure", failureCause: "unknown_outcome", reason: "결과를 확인하지 못했습니다", settledUSD: null }),
      attempt({ taskType: "study-page" })] }] },
};

async function open(browser, width, runs) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
    if (url.pathname === "/api/student/runs") return route.fulfill({ json: runs });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`${origin}/?ui=c&onboarding=0#settings`);
  const pane = page.locator("#v-settings .rh-pane");
  await pane.locator("[data-rh-state=ready]").waitFor();
  return { ctx, page, pane, errors };
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
let n = 0;
try {
  for (const width of [1440, 390]) {
    for (const [name, runs] of Object.entries(CASES)) {
      const { ctx, page, pane, errors } = await open(browser, width, runs);
      try {
        const text = (await pane.innerText()).replace(/\s+/g, " ");
        if (name === "empty") {
          assert.match(text, /아직 기록된 실행이 없어요/);
          assert.match(text, /오늘 합계 US\$0\.00/);
        }
        if (name === "failed") {
          const runsList = pane.locator(".rh-run");
          assert.equal(await runsList.count(), 2);
          const retry = (await runsList.nth(0).innerText()).replace(/\s+/g, " ");
          assert.match(retry, /과제 초안.*완료.*시도 2회/);
          assert.doesNotMatch(retry, /수집 후 자동/, "a student's own request carries no collection label");
          assert.match(retry, /실패 · 시간 초과 · US\$0\.01/, "the failed attempt and its cost stay beside the success");
          assert.match(retry, /완료 · US\$0\.02/);
          assert.match((await runsList.nth(1).innerText()).replace(/\s+/g, " "), /에이전트 제안.*실패.*응답을 읽지 못했습니다 · US\$0\.004/);
          assert.match(text, /오늘 합계 US\$0\.034/);
        }
        if (name === "held") {
          assert.match(text, /결과를 확인하지 못했습니다 · 비용 모름 · 예약 US\$0\.05/, "the attempt shows the reserve held for it");
          assert.match(text, /학습 페이지 수집 후 자동/, "a collection-started run names its trigger");
          assert.doesNotMatch(text, /결과를 확인하지 못했습니다 · US\$0(\.00)?\b/);
          assert.match(text, /오늘 합계 US\$0\.05 = 정산 US\$0\.00 \+ 예약 US\$0\.05/);
        }
        if (name === "reconciledLater") {
          assert.match(text, /실패 · 결과를 확인하지 못했습니다 · US\$0\.04/, "once settled: the outcome stays a failure, its cost is known");
          assert.doesNotMatch(text, /비용 모름|예약/);
          assert.match(text, /오늘 합계 US\$0\.04/);
        }
        if (name === "unreconciled") {
          assert.match(text, /오늘 합계를 맞추지 못했어요/);
          assert.match(text, /정산 기록과 사용량 장부가 달라요/);
          assert.match(text, /결과를 모르는 시도의 비용이 예약으로 잡혀 있지 않아요/);
          assert.match(text, /결과를 확인하지 못했습니다 · 비용 모름(?! · 예약)/, "nothing held: no reserve is claimed");
          assert.doesNotMatch(text, /오늘 합계 US\$/);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 0, `no horizontal scroll at ${width} (${overflow}px)`);
        const box = await pane.boundingBox();
        assert.ok(box && box.width <= width, `the pane fits ${width}`);
        assert.deepEqual(errors, []);
        n++;
      } finally { await ctx.close(); }
    }
  }
  console.log(`PASS: option C lists the student's own runs with failed and unknown attempts and an honest daily total (${n}/10 width × case).`);
} finally { await browser.close(); }
