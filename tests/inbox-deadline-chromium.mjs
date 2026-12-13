// U54: option C's 수집함 rows read an assignment's LMS deadline (Canvas due_at) in KST, with D-n, 지난 마감, or
// "LMS 마감 정보 없음", over the built app, the actual gateway/collector and persisted synthetic originals, at 1440
// and 390 px. A moved deadline comes back as a changed row. Build apps/web first, then run with --import tsx.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const shots = process.env.LMS_SHOTS_DIR;
const NOW = new Date("2026-12-13T03:00:00Z"); // 12/13(일) 12:00 KST
const assignment = (itemId, title, dueAt) => ({ itemId, kind: "assignment", title, modifiedAt: "",
  body: `${title}: 설명에 마감 날짜가 없는 합성 과제 본문.`, ...(dueAt ? { dueAt } : {}) });
const items = new Map([
  ["synthetic-source-101", [{ itemId: "notice-1", kind: "notice", title: "합성 공지", body: "합성 공지 본문.", modifiedAt: "2026-12-12T01:00:00Z" }]],
  ["synthetic-source-102", [assignment("a-soon", "합성 보고서", "2026-12-14T14:59:59Z"),
    assignment("a-midnight", "합성 퀴즈", "2026-12-14T15:00:00Z"), assignment("a-none", "합성 실습"),
    assignment("a-past", "합성 지난 과제", "2026-12-12T14:59:59Z")]],
]);
const originalFetch = globalThis.fetch;
let outbound = 0, browser;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const fixture = studentCollectionFixture();
try {
  const school = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE;
  fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await school.open(owner); assert.ok(source);
    return { ...source, source: {
      async list(target) {
        return { items: items.get(target.sourceId).map(({ itemId, kind, modifiedAt }) => ({ itemId, kind, modifiedAt })), nextCursor: null };
      },
      async body(target, header) {
        const item = items.get(target.sourceId).find(item => item.itemId === header.itemId); assert.ok(item);
        return { ...target, ...item, bodyFetched: true, attachments: [], sourceLocator: "https://school.synthetic.invalid/" + item.itemId };
      },
    } };
  } };
  const cookie = await fixture.connect();
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addCookies([{ name: "__Host-lms-session", value: cookie.slice(cookie.indexOf("=") + 1),
      url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const errors = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postData() }), fixture.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage(); page.setDefaultTimeout(15_000);
    await page.clock.setFixedTime(NOW);
    page.on("pageerror", error => errors.push(error.name));
    const reply = path => page.waitForResponse(response => new URL(response.url()).pathname === path && response.status() === 200);
    await page.goto(origin + "/?onboarding=0#settings");
    const connection = page.getByRole("region", { name: "학생 계정 연결", exact: true });
    const collect = connection.getByRole("button", { name: width === 1440 ? "수집 시작" : "다시 수집", exact: true });
    await Promise.all([reply("/api/student/collect"), reply("/api/student/inbox"), collect.click()]);
    await page.goto(origin + "/?onboarding=0#today");
    const inbox = page.getByRole("region", { name: "새로 온 것", exact: true });
    const row = title => inbox.locator("article").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    const expected = { "합성 보고서": "마감 12/14(월) 23:59 · D-1", "합성 퀴즈": "마감 12/15(화) 00:00 · D-2",
      "합성 실습": "LMS 마감 정보 없음", "합성 지난 과제": "지난 마감 · 12/12(토) 23:59" };
    if (width === 1440) {
      for (const [title, words] of Object.entries(expected)) {
        await row(title).getByText(words, { exact: true }).waitFor();
        assert.doesNotMatch(await row(title).textContent(), /과제 · $|T\d{2}:\d{2}/m);
      }
      assert.equal(await row("합성 보고서").locator("time").getAttribute("datetime"), "2026-12-14T14:59:59Z");
      await row("합성 공지").getByText("12/12(토) 10:00", { exact: true }).waitFor();
      console.log("PASS 1440: assignment rows read the LMS deadline in KST (D-1, D-2 at 00:00, none, 지난 마감); notices keep their time");
      // The school moves one deadline; the next round lists that assignment as changed with the new deadline.
      items.get("synthetic-source-102")[0].dueAt = "2026-12-21T14:59:59Z";
    } else {
      await row("합성 보고서").getByText("마감 12/21(월) 23:59 · D-8", { exact: true }).waitFor();
      assert.equal(await inbox.locator("article").count(), 1, "only the moved deadline is new in this round");
      console.log("PASS 390: a moved deadline comes back as the only changed row, with its new deadline");
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `no horizontal page scroll at ${width}px (overflow ${overflow})`);
    if (shots) await inbox.screenshot({ path: `${shots}/u54-inbox-${width}.png` });
    assert.deepEqual(errors, []);
    await context.close();
  }
  assert.equal(outbound, 0);
} finally {
  await browser?.close(); fixture.close(); globalThis.fetch = originalFetch;
}
