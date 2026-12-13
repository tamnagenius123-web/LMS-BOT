// Built mobile workspace, local gateway and synthetic inputs. The test intercepts every browser request.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { memoryOriginalFixture } from "./memory-original-fixture.ts";
import { DETAIL_BODY, DETAIL_ORIGIN, DETAIL_TITLE } from "./student-source-detail-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const f = await memoryOriginalFixture();
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const signIn = cookie => ctx.addCookies([{ name: "__Host-lms-session", value: cookie.split("=")[1], url: DETAIL_ORIGIN, secure: true, httpOnly: true }]);
  const opens = [];
  const outside = [];
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== DETAIL_ORIGIN) { outside.push(url.origin); return route.abort(); }
    if (url.pathname === "/memory/evidence") opens.push(req.postDataJSON());
    const response = await app.fetch(new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), f.env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await signIn(f.cookie);
  const page = await ctx.newPage(); page.setDefaultTimeout(5_000);
  await page.goto(DETAIL_ORIGIN + "/?onboarding=0");
  const review = page.getByRole("region", { name: "내 기억", exact: true });
  await review.getByText("내 기억", { exact: true }).click();
  await review.getByText("연결된 근거 1개", { exact: true }).click();
  assert.equal(opens.length, 0);
  assert.ok(!(await page.locator("body").textContent()).includes(DETAIL_BODY));
  await review.getByRole("button", { name: /원문/ }).click();
  await review.getByText(DETAIL_TITLE, { exact: false }).waitFor();
  assert.ok((await review.textContent()).includes(DETAIL_BODY));
  assert.equal(await review.locator("img").count(), 0);
  assert.equal(await page.evaluate(() => window.sourceExecuted), undefined);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(opens.length, 1);
  const { requestId, ...intent } = opens[0];
  assert.ok(requestId); assert.deepEqual(intent, f.intent);
  await review.getByRole("button", { name: "원문 닫기" }).click();
  const grants = await f.objects.list("memory/" + encodeURIComponent(f.owner.tenantId) + "/observed-originals/");
  assert.ok(grants.length > 0);
  for (const key of grants) await f.objects.delete(key);
  await review.getByRole("button", { name: "근거 원문 보기" }).click();
  const panel = review.getByRole("region", { name: "근거 원문", exact: true });
  await panel.getByText("이 기억에 연결된 원문을 지금 열 수 없어요.", { exact: true }).waitFor();
  assert.equal(await panel.getByRole("link").count(), 0);
  assert.ok(!(await panel.textContent()).includes(DETAIL_TITLE));
  assert.ok(!(await panel.textContent()).includes(DETAIL_BODY));
  const foreign = await f.connect(true, "mobile-other-reader"); assert.ok(foreign);
  await signIn(foreign); await page.reload();
  await review.getByText("내 기억", { exact: true }).click();
  await review.getByText(/이 페이지에 표시할 기억이 없어요/).waitFor();
  assert.ok(!(await page.locator("body").textContent()).includes(DETAIL_BODY));
  assert.equal(await review.getByRole("button", { name: /원문/ }).count(), 0);
  assert.deepEqual(outside, []);
  console.log("PASS mobile built workspace: memory card to course evidence to exact original, with separate session isolation.");
} finally { await browser?.close(); f.close(); }
