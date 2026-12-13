// Built-app UI acceptance with synthetic API responses. No school or model calls.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const origin = "https://inbox.synthetic.invalid", courseKey = "2099-1/SYNTHETIC/01";
const body = "시험 예시는 시험 공지와 다릅니다. 🔔 긴급 확인.";
function evidence(text, start = body.indexOf(text)) { return { start, end: start + text.length, text }; }
const exam = evidence("시험", body.lastIndexOf("시험"));
const classification = { categories: [{ kind: "exam", evidence: exam }],
  urgency: { level: "explicit_urgent", evidence: [evidence("긴급 확인")] } };
const pin = { artifactId: "raw/synthetic/exam", revisionId: "revision-01" };
const item = { ...pin, title: "시험 일정", kind: "notice", modifiedAt: "2099-01-01T01:00:00Z", classification };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const option of ["a", "b", "c", "d"]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
    try {
      let outcome = "authorized", external = 0;
      const reads = [];
      await ctx.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) { external++; return route.abort(); }
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "synthetic",
          credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", updatedAt: null,
          courses: [{ id: courseKey, name: "합성 과목", schedule: "월 1교시", room: null }] } });
        if (url.pathname === "/api/student/inbox") return route.fulfill({ json: { roundId: "round-1", sequence: 1, cursor: null, baseline: false,
          courses: [{ courseKey, state: "known", items: [item, { ...item, title: "분류 없는 과제", kind: "assignment", artifactId: "raw/other", classification: null }] }] } });
        if (url.pathname === "/api/student/course-notices" && req.postDataJSON()?.action === "read") {
          reads.push(req.postDataJSON());
          if (outcome === "denied") return route.fulfill({ status: 403, json: { status: "forbidden" } });
          return route.fulfill({ json: { ...pin, title: item.title, body: outcome === "stale" ? "새 본문" : body } });
        }
        return route.fulfill({ status: 503, json: { status: "unavailable" } });
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(10_000);
      await page.goto(origin + "/?ui=" + option + "&onboarding=0#today");
      const inbox = page.locator("[data-lms-region=inbox]:visible");
      const entry = inbox.locator("article").filter({ hasText: item.title });
      await inbox.getByText("분류 모름", { exact: true }).waitFor();
      assert.equal(reads.length, 0);
      const dialog = page.getByRole("dialog", { name: "원문 보기", exact: true });
      const original = dialog.locator(".lms-source__text");
      for (const [label, expected] of [["시험", exam], ["긴급 명시", evidence("긴급 확인")]]) {
        await entry.getByRole("button", { name: label, exact: true }).click();
        const mark = original.locator("mark");
        await mark.waitFor();
        assert.equal(await mark.textContent(), expected.text);
        assert.equal(await mark.evaluate(node => node.previousSibling.textContent.length), expected.start);
        assert.equal(await original.textContent(), body);
        await dialog.getByRole("button", { name: "닫기", exact: true }).click();
      }
      for (const [mode, message] of [["stale", "분류 근거가 현재 원문과 일치하지 않아요."], ["denied", "조회 권한을 다시 확인해 주세요."]]) {
        outcome = mode;
        await entry.getByRole("button", { name: "시험", exact: true }).click();
        await dialog.getByText(message, { exact: false }).waitFor();
        assert.equal(await original.locator("mark").count(), 0);
        assert.ok(!(await original.textContent()).includes(exam.text));
        await dialog.getByRole("button", { name: "닫기", exact: true }).click();
      }
      assert.equal(reads.length, 4);
      for (const { requestId, ...intent } of reads) {
        assert.ok(requestId);
        assert.deepEqual(intent, { action: "read", courseKey, ...pin });
      }
      assert.equal(external, 0);
      console.log(option + ": exact category and urgency spans, null label, stale and denied original");
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); }
