// DP04.60: enter through /, without the onboarding opt-out or a preconnected cookie.
// Build apps/web first, then run node --import tsx tests/first-visit-chromium.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw Error("Unexpected external fetch"); };

async function visit(width, tap) {
  const f = studentCollectionFixture();
  const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 600,
    hasTouch: width < 600, serviceWorkers: "block" });
  let connects = 0, collects = 0;
  const errors = [], reminderReads = [];
  try {
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) { outbound++; return route.abort(); }
      if (url.pathname === "/api/student/connect") connects++;
      if (url.pathname === "/api/student/collect") collects++;
      const res = await app.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(),
        body: req.postDataBuffer() }), f.env);
      if (url.pathname === "/api/student/attendance-reminders") reminderReads.push(res.status);
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
    });
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.name));
    page.setDefaultTimeout(8000);
    const button = name => page.getByRole("button", { name, exact: true });
    await page.goto(origin + "/");
    await button("바로 학교 계정 연결").click();
    await page.getByLabel("LMS 아이디").fill("synthetic-student");
    await page.getByLabel("비밀번호").fill("synthetic-password");
    // No settling delay, fallback click, or forced interaction.
    if (tap) await button("연결하기").tap(); else await button("연결하기").click();
    await button("첫 읽기 시작").waitFor();
    assert.equal(connects, 1);
    assert.equal(collects, 0);
    await button("첫 읽기 시작").click();
    await button("설명 접고 시작").click();
    await page.locator('#app [data-lms-region="strip"] [data-lms-item]').filter({ hasText: "합성 자료구조", visible: true }).first().waitFor();
    await page.locator("#c-remind [data-rm-add]").waitFor();
    assert.doesNotMatch(await page.locator("#c-remind").innerText(), /로그인이 만료|다시 로그인/);
    assert.equal(collects, 1);
    assert.ok(reminderReads.length > 0 && reminderReads.every(status => status === 200), JSON.stringify(reminderReads));
    assert.deepEqual(errors, []);
    assert.equal(outbound, 0);
    console.log("PASS first visit", width, tap ? "tap" : "click");
  } finally { await context.close(); f.close(); }
}

try {
  for (const [width, tap] of [[390, false], [390, true], [360, true], [1440, false]]) await visit(width, tap);
} finally { globalThis.fetch = originalFetch; await browser.close(); }
