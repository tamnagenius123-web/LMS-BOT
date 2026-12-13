// Explicit offline v3 acceptance: build apps/web first; run with --import tsx and Playwright.
// Only school verification/capture/session observations are synthetic. All student HTTP paths use real handlers.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { CollectionError } from "../packages/core/src/collection.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
  for (const mode of ["source-current-expired", "timetable-reauth"]) {
    const fixture = studentCollectionFixture();
    let context;
    try {
      // Seed through ordinary connect/collect requests, never by writing a timetable or receipt into storage.
      const cookie = await fixture.connect();
      const firstResponse = await fixture.request("/api/student/collect", cookie, {});
      assert.equal(firstResponse.status, 200);
      const first = await firstResponse.json();
      assert.equal(first.collection.status, "committed");
      assert.equal(first.collection.fault, undefined);
      const initialOverview = await (await fixture.request("/api/student/overview", cookie)).json();
      assert.equal(initialOverview.status, "ready");
      assert.equal(initialOverview.courses.length, 2);

      let expired = false, collectRequests = 0, connectRequests = 0;
      const source = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE;
      fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
        const opened = await source.open(owner); assert.ok(opened);
        return { ...opened,
          current: async () => expired && mode === "source-current-expired" ? false : opened.current(),
          async timetable() {
            if (expired && mode === "timetable-reauth") throw new CollectionError("reauth_required");
            return opened.timetable();
          },
        };
      } };
      context = await browser.newContext({ viewport: { width: 1365, height: 950 },
        reducedMotion: "reduce", serviceWorkers: "block" });
      await context.addCookies([{ name: "__Host-lms-session", value: cookie.slice(cookie.indexOf("=") + 1),
        url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
      await context.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/api/student/collect" && request.method() === "POST") collectRequests++;
        if (url.pathname === "/api/student/connect" && request.method() === "POST") connectRequests++;
        const response = await app.fetch(new Request(url, { method: request.method(),
          headers: await request.allHeaders(), body: request.postData() }), fixture.env);
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
      const page = await context.newPage(), errors = [];
      page.setDefaultTimeout(8_000);
      page.on("pageerror", error => errors.push(error.name));
      // No preview/option override: the normal v3 workspace and its actual settings panel.
      await page.goto(origin + "/?onboarding=0#settings");
      const connection = page.getByRole("region", { name: "학생 계정 연결", exact: true });
      const collect = connection.getByRole("button", { name: "다시 수집", exact: true });
      await collect.waitFor();
      assert.equal(collectRequests, 0, "opening settings must not collect automatically");

      expired = true;
      const schoolReads = fixture.calls.length;
      const [response] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/collect"), collect.click(),
      ]);
      assert.equal(response.status(), 200);
      const failed = await response.json();
      assert.equal(failed.collection.status, "blocked");
      assert.equal(failed.collection.fault, "reauth_required");
      assert.deepEqual(failed.collection.result, first.collection.result);
      assert.equal(fixture.calls.length, schoolReads, "expired school authority must not read courses");
      const assertRecovery = async () => {
        await connection.getByText("수집하려면 학교 로그인 확인이 필요해요.", { exact: true }).waitFor();
        await connection.getByRole("button", { name: "로그인 다시 확인", exact: true }).waitFor();
        assert.equal(await connection.getByRole("button", { name: /수집/ }).count(), 0);
        // DP04.2 #951: the session rows live in the 연결 pane (#c-set-conn), its own host in the settings side column
        await page.locator("#c-set-conn .sess-row").filter({ hasText: "LMS 세션" })
          .getByText("로그인 필요", { exact: true }).waitFor();
        await page.locator("#c-need-count").getByText("1", { exact: true }).waitFor();
      };
      await assertRecovery();

      // Reconstruct both durable authorities and the object store before the browser re-reads the same account.
      fixture.reopen();
      const [connectionRead, overviewRead] = await Promise.all([
        page.waitForResponse(origin + "/api/student/connection"),
        page.waitForResponse(origin + "/api/student/overview"), page.reload(),
      ]);
      assert.equal(connectionRead.status(), 200);
      assert.deepEqual((await connectionRead.json()).collection, failed.collection);
      assert.equal(overviewRead.status(), 200);
      const overview = await overviewRead.json();
      assert.equal(overview.status, "ready");
      assert.deepEqual(overview.courses, initialOverview.courses);
      await assertRecovery();
      await page.getByRole("navigation", { name: "주 메뉴", exact: true }).locator('a[href="#courses"]').click();
      for (const title of ["합성 자료구조", "합성 운영체제"])
        await page.locator("#v-courses").getByRole("button", { name: new RegExp(title) }).waitFor();

      await page.getByRole("button", { name: /필요해요 큐 열기/ }).click();
      const needs = page.getByRole("region", { name: "지금 필요해요", exact: true });
      await needs.getByText("학교 로그인을 다시 확인해 주세요", { exact: false }).waitFor();
      await needs.getByRole("button", { name: "로그인 다시 확인하러 가기", exact: true }).click();
      const gate = page.getByRole("dialog");
      await gate.getByLabel("LMS 아이디", { exact: true }).waitFor();
      assert.equal(await gate.getByLabel("LMS 아이디", { exact: true }).inputValue(), "synthetic-student");
      assert.equal(await gate.getByLabel("비밀번호", { exact: true }).inputValue(), "");
      assert.equal(collectRequests, 1, "reload and recovery navigation must not silently recollect");
      assert.equal(connectRequests, 0, "opening recovery must not silently resubmit credentials");
      assert.deepEqual(errors, []);
      console.log(`PASS ${mode}: settings collection, persisted reauth, retained courses, explicit login recovery`);
    } finally {
      await context?.close();
      fixture.close();
    }
  }
  assert.equal(outbound, 0);
} finally {
  await browser?.close();
  globalThis.fetch = originalFetch;
}
