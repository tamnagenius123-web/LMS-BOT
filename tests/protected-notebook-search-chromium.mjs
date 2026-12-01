// Explicit local Chromium check. Build apps/web first, then run with node --import tsx.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { protectedNotebookFixture } from "./protected-notebook-search-fixture.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const fixture = await protectedNotebookFixture();
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await ctx.addCookies([{ name: "__Host-lms-session", value: fixture.cookie, url: fixture.origin, httpOnly: true, secure: true }]);
  const searches = [];
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== fixture.origin) return route.abort();
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null,
      credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/course-search") searches.push(req.postDataJSON());
    const res = await app.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(),
      body: req.postData() }), fixture.env);
    return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(fixture.origin + "/?onboarding=0");
  await page.getByText("노트북 자료 선택", { exact: true }).click();
  await page.getByLabel("노트북 ID", { exact: true }).fill("large");
  await page.getByRole("button", { name: "노트북 열기" }).click();
  const region = page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" });
  await region.getByRole("searchbox").fill(fixture.query);
  await region.getByRole("button", { name: "검색", exact: true }).click();
  const next = region.getByRole("button", { name: "다음 결과" }), prev = region.getByRole("button", { name: "이전 결과" });
  await next.waitFor();
  assert.equal(await prev.isDisabled(), true);
  const titles = region.getByRole("button", { name: /원문 열기$/ });
  const first = await titles.allTextContents();
  assert.equal(new Set(first).size, 10);
  const citation = region.getByRole("button", { name: "인용 저장", exact: true }).first();
  await citation.click();
  await region.getByText("인용을 저장했어요.", { exact: true }).waitFor();
  await region.getByRole("button", { name: "저장한 인용 열기", exact: true }).click();
  await region.locator("blockquote").waitFor();
  await next.click();
  await region.getByRole("status").filter({ hasText: "2/" }).waitFor();
  assert.equal(await region.locator("blockquote").count(), 0);
  const second = await titles.allTextContents();
  const shown = new Set([...first, ...second]);
  assert.deepEqual(shown, new Set(["frequent", ...fixture.witnesses.map((_,i) => "witness-" + i)]));
  assert.deepEqual(searches.map(s => [s.page, s.query, s.sourceSetRevisionId]), [
    [0, fixture.query, fixture.large], [1, fixture.query, fixture.large],
  ]);
  await prev.click();
  await region.getByRole("status").filter({ hasText: "1/" }).waitFor();
  assert.deepEqual(await titles.allTextContents(), first);
  await fixture.deselectWitness();
  await next.click();
  await region.getByRole("status").filter({ hasText: "자료 선택이 바뀌었어요" }).waitFor();
  assert.equal(await titles.count(), 0);
  console.log("PASS student paging exposed all 13 matching originals and cleared stale results");
} finally { await browser?.close(); fixture.close(); }
