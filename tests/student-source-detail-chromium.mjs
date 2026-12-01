// Local built-app proof only. Every browser request is intercepted; no deployed site or paid provider is used.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { DETAIL_BODY, DETAIL_ORIGIN as origin, DETAIL_TITLE, sourceDetailFixture } from "./student-source-detail-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const fetchBefore = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const f = await sourceDetailFixture();
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
  const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
  const app = withStudentWeb(gateway, () => html);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const useSession = cookie => ctx.addCookies([{ name: "__Host-lms-session", value: cookie.slice(cookie.indexOf("=") + 1),
    url: origin, secure: true, httpOnly: true }]);
  await useSession(f.cookie);
  const requests = [], details = [];
  let delayed = null;
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    requests.push(url.origin);
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/student/source-detail") details.push(req.postDataJSON());
    const response = await app.fetch(new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), f.env);
    const pending = url.pathname === "/api/student/source-detail" ? delayed : null;
    if (pending) { delayed = null; pending.entered.resolve(); await pending.release.promise; }
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    pending?.finished.resolve();
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(5_000);
  await page.goto(origin + "/?onboarding=0");
  await page.getByText("노트북 자료 선택", { exact: true }).click();
  await page.getByLabel("노트북 ID", { exact: true }).fill("semester");
  await page.getByRole("button", { name: "노트북 열기", exact: true }).click();
  const source = page.getByRole("checkbox", { name: /합성 공지/ });
  await source.check();
  await page.getByRole("button", { name: "선택 저장", exact: true }).click();
  await page.getByText("자료 선택을 저장했어요.", { exact: true }).waitFor();
  const search = page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" });
  const query = search.getByRole("searchbox");
  await query.fill("기말고사"); await query.press("Enter");
  const opener = search.getByRole("button", { name: DETAIL_TITLE + " 원문 열기", exact: true });
  await opener.waitFor();
  assert.equal(details.length, 0, "search does not fetch the full original");
  assert.ok(!(await page.locator("body").textContent()).includes(DETAIL_BODY));
  await opener.click();
  const panel = page.getByRole("region", { name: "선택한 자료 원문", exact: true });
  await panel.getByText("날짜 후보 · 확정 일정이 아닙니다.", { exact: true }).waitFor();
  await panel.getByText("원문만으로 날짜를 확정할 수 없어요. 출처에서 확인해 주세요.", { exact: true }).waitFor();
  assert.ok((await panel.textContent()).includes(DETAIL_BODY));
  assert.equal(await panel.evaluate(node => node.contains(document.activeElement)), true);
  assert.equal(await panel.locator("img,b,script").count(), 0);
  assert.equal(await page.evaluate(() => window.sourceExecuted), undefined);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "long originals fit the 390px viewport");
  await page.screenshot({ path: fileURLToPath(new URL("../../원문detail-local.png", import.meta.url)) });
  assert.equal(await panel.getByRole("link", { name: "원래 출처 열기", exact: true }).getAttribute("href"), "https://lms.fixture.invalid/notices/1");
  assert.equal(details[0].source.revisionId, f.source.revisionId);
  assert.deepEqual(Object.keys(details[0]).sort(), ["notebookId", "requestId", "source", "sourceSetRevisionId"]);
  await panel.getByRole("button", { name: "원문 닫기", exact: true }).click();
  assert.equal(await panel.count(), 0);
  assert.ok(!(await page.locator("body").textContent()).includes(DETAIL_BODY));
  assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  // Complete a server response after the user has changed selection; stale text must stay gone.
  const pause = { entered: Promise.withResolvers(), release: Promise.withResolvers(), finished: Promise.withResolvers() };
  delayed = pause;
  await opener.click(); await pause.entered.promise;
  await source.uncheck(); pause.release.resolve(); await pause.finished.promise;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await panel.count(), 0); assert.ok(!(await page.locator("body").textContent()).includes(DETAIL_BODY));
  await source.check(); await page.getByRole("button", { name: "선택 저장", exact: true }).click();
  await page.getByText("자료 선택을 저장했어요.", { exact: true }).waitFor();
  await query.fill("기말고사"); await query.press("Enter"); await opener.click();
  await panel.getByRole("button", { name: "원문 닫기", exact: true }).waitFor();
  await page.getByRole("button", { name: "연결 해제", exact: true }).click();
  await page.getByText("학생 계정이 연결되어 있지 않아요.", { exact: true }).waitFor();
  assert.ok(!(await page.locator("body").textContent()).includes(DETAIL_BODY));
  assert.equal(await panel.count(), 0);
  assert.equal(outbound, 0); assert.deepEqual([...new Set(requests)], [origin]);
  assert.equal(f.bodyReads(), 1, "opening and reopening use the committed original");
  console.log("PASS built student detail: connect-issued session, collect/select/search/open/close, stale response, disconnect; external requests 0");
} finally { await browser?.close(); f.close(); globalThis.fetch = fetchBefore; }
