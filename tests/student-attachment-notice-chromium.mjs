// U56 offline built-v3 acceptance. Run after building apps/web, with Playwright on NODE_PATH.
// An attachment-only notice opens with its attachment count and the LMS link, never blank, and an assignment with
// no body text offers no model draft. Checked at 1440 and 390 px; no request ever leaves the fixture.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const app = withStudentWeb(gateway, () => html);
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const lms = "https://canvas.ssu.ac.kr/courses/101/discussion_topics/9";
const files = [{ name: "", sourceLocator: "https://canvas.ssu.ac.kr/files/555/download" },
  { name: "", sourceLocator: "https://canvas.ssu.ac.kr/files/556/download" }];
const items = {
  "notice-1": { kind: "notice", title: "합성 첨부 공지", body: "", attachments: files, sourceLocator: lms },
  "assignment-1": { kind: "assignment", title: "합성 빈 과제", body: "", attachments: [],
    sourceLocator: "https://canvas.ssu.ac.kr/courses/101/assignments/7" },
};
const shots = process.env.LMS_SHOT_DIR;
const fixture = studentCollectionFixture(), auditDb = nodeSqlitePort();
const originalFetch = globalThis.fetch, blocked = [], errors = [], drafts = [];
let browser;
globalThis.fetch = async () => { blocked.push("server outbound"); throw new Error("unexpected external request"); };
try {
  fixture.env.AUDIT = new SqliteAudit(auditDb.sql);
  const school = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE;
  fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const capture = await school.open(owner);
    assert.ok(capture);
    return { ...capture, source: {
      async list(target) {
        return { items: target.sourceId !== "synthetic-source-101" ? [] : Object.entries(items).map(([itemId, item]) =>
          ({ itemId, kind: item.kind, modifiedAt: "2099-01-01T00:00:00Z" })), nextCursor: null };
      },
      async body(target, header) {
        const { kind, ...item } = items[header.itemId];
        return { ...target, ...header, kind, ...item, bodyFetched: true };
      },
    } };
  } };
  const cookie = await fixture.connect();
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ serviceWorkers: "block", reducedMotion: "reduce",
      viewport: { width, height: width === 390 ? 844 : 900 } });
    await context.addCookies([{ name: "__Host-lms-session", value: cookie.slice(cookie.indexOf("=") + 1),
      url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { blocked.push("browser outbound"); return route.abort(); }
      if (url.pathname.startsWith("/api/student/assignment-drafts")) drafts.push(url.pathname);
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
        body: request.postData() }), fixture.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000); page.on("pageerror", error => errors.push(error.name));
    const read = async (button) => {
      const [response] = await Promise.all([page.waitForResponse(response =>
        new URL(response.url()).pathname === "/api/student/course-notices" && response.request().postDataJSON()?.action === "read"),
      button.click()]);
      assert.equal(response.status(), 200);
      return response.json();
    };
    await page.goto(origin + "/?onboarding=0#settings");
    if (width === 1440) { // collected once; the 390 pass reads the same stored collection
      const connection = page.getByRole("region", { name: "학생 계정 연결", exact: true });
      const [collected] = await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/collect"),
        connection.getByRole("button", { name: "수집 시작", exact: true }).click()]);
      assert.equal(collected.status(), 200);
    }
    if (width === 1440) await page.getByRole("navigation", { name: "주 메뉴" }).locator('a[href="#today"]').click();
    else await page.goto(origin + "/?onboarding=0#today"); // the phone layout folds the main menu
    const inbox = page.getByRole("region", { name: "새로 온 것", exact: true });
    const modal = page.getByRole("dialog", { name: "원문 보기" });

    const notice = await read(inbox.locator("article").filter({ hasText: items["notice-1"].title }).getByRole("button", { name: "본문 열기" }));
    assert.equal(notice.attachmentCount, 2); assert.equal(notice.sourceUrl, lms);
    assert.doesNotMatch(JSON.stringify(notice), /\/files\//);
    await modal.getByText("본문 없이 첨부파일 2개", { exact: true }).waitFor();
    const link = modal.getByRole("link", { name: "LMS에서 원문 열기 ↗" });
    assert.equal(await link.getAttribute("href"), lms);
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.match(await link.getAttribute("rel"), /noopener/);
    assert.equal(await modal.getByRole("region", { name: "과제 초안" }).count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page overflow at ${width}`);
    if (shots) await page.waitForTimeout(800), await page.screenshot({ path: `${shots}/u56-notice-${width}.png` });
    await modal.getByRole("button", { name: "닫기" }).click();

    await read(inbox.locator("article").filter({ hasText: items["assignment-1"].title }).getByRole("button", { name: "본문 열기" }));
    await modal.getByText("본문이 비어 있어요", { exact: true }).waitFor();
    await modal.getByText("본문이 없는 과제라 초안을 만들 수 없어요 · LMS에서 과제 원문과 첨부파일을 확인해 주세요").waitFor();
    assert.equal(await modal.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).count(), 0);
    assert.equal(await modal.getByRole("link", { name: "LMS에서 원문 열기 ↗" }).getAttribute("href"), items["assignment-1"].sourceLocator);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page overflow at ${width}`);
    if (shots) await page.waitForTimeout(800), await page.screenshot({ path: `${shots}/u56-assignment-${width}.png` });
    await context.close();
  }
  assert.deepEqual(drafts, []); assert.deepEqual(blocked, []); assert.deepEqual(errors, []);
  console.log("PASS attachment-only notice → count + LMS link; empty assignment → no draft offered (1440, 390)");
} finally {
  await browser?.close(); globalThis.fetch = originalFetch; fixture.close(); auditDb.close();
}
