// Build apps/web first. The real live option shells run against synthetic, same-origin fixtures.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const course = { id: "test-2026-2:TST1001:01", name: "합성 과목", schedule: null, room: null };
const note = { noteId: "a".repeat(64), revisionId: "b".repeat(64), title: "기말 시험 복습" };
const pin = "note:" + note.noteId + ":" + note.revisionId;
const origin = "https://board-quiz.invalid";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const ui of ["a", "b", "c", "d"]) {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(8000);
      const requests = [];
      let refusal = "", foreign = false;
      await page.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        assert.equal(url.origin, origin);
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null,
          credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
        if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } }); // the live agent is ready (board quiz button)
        if (url.pathname === "/api/student/course-notes") {
          const input = req.postDataJSON();
          assert.equal(input.action, "list"); assert.equal(input.courseId, course.id);
          return route.fulfill({ json: { context: "c".repeat(64), notes: [note], cursor: null } });
        }
        if (url.pathname === "/api/student/agent/proposals") {
          const input = req.postDataJSON();
          requests.push(input); assert.equal(input.kind, "board-quiz"); assert.equal(input.sourceId, pin); assert.equal(input.courseKey, course.id);
          if (refusal) return route.fulfill({ status: 503, json: { code: "agent_unavailable", ...(refusal === "unsent" && { retryable: true }) } });
          return route.fulfill({ json: { proposal: { kind: "board-quiz", title: "합성 퀴즈", steps: [
            { kind: "add-card", sourceId: foreign ? "foreign" : pin, title: "문제", text: "<strong>합성 보기</strong>" }] } } });
        }
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin + "/?ui=" + ui + "&onboarding=0#board");
      const open = page.getByRole("button", { name: "노트로 퀴즈 만들기" }), dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
      async function choose() {
        await open.click();
        await dialog.waitFor();
        await dialog.getByLabel("과목", { exact: true }).selectOption(course.id);
        await dialog.getByLabel("저장된 노트").selectOption(pin);
      }
      await choose();
      assert.equal(requests.length, 0);
      const send = dialog.getByRole("button", { name: /퀴즈 제안 받기/ });
      if (ui === "a") {
        refusal = "unknown"; await send.click(); await dialog.getByRole("status").filter({ hasText: /추가 요청을 보내지/ }).waitFor();
        assert.equal(await send.isDisabled(), true);
        await dialog.getByRole("button", { name: "닫기" }).click(); await choose();
        refusal = "unsent"; await send.click(); await dialog.getByRole("status").filter({ hasText: /읽어 오지 못/ }).waitFor();
        assert.equal(requests[0].requestId, requests[1].requestId);
        refusal = "";
      }
      await send.click(); await dialog.getByText("<strong>합성 보기</strong>", { exact: true }).waitFor();
      if (ui === "a") assert.notEqual(requests[1].requestId, requests[2].requestId);
      assert.equal(await dialog.locator("li p strong").count(), 0);
      await dialog.getByRole("button", { name: "이 화면에서 카드 수락" }).click();
      assert.equal(await dialog.getByRole("button", { name: "수락한 카드" }).isDisabled(), true);
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await dialog.waitFor({ state: "detached" });
      assert.equal(await page.getByText("<strong>합성 보기</strong>", { exact: true }).count(), 0);
      if (ui === "a") {
        await page.reload();
        foreign = true; await choose(); await send.click(); await dialog.waitFor({ state: "detached" });
        assert.equal(await page.getByText("<strong>합성 보기</strong>", { exact: true }).count(), 0);
      }
    } finally { await ctx.close(); }
  }
  // DP04.59: 닫기 and Esc give keyboard focus back to the control that opened the quiz, never <body>, on every live board
  // at 1440 and 390 (opened from the keyboard, as a keyboard user would).
  for (const [width, height] of [[1440, 900], [390, 844]]) for (const ui of ["a", "b", "c", "d"]) {
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(8000);
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null,
          credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
        if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } });
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin + "/?ui=" + ui + "&onboarding=0#board");
      // option C's header key drops " 만들기" at narrow widths, so it is named 노트로 퀴즈 there
      const open = page.getByRole("button", { name: /^노트로 퀴즈( 만들기)?$/ }).first(), dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
      for (const how of ["닫기", "Escape"]) {
        await open.focus(); await page.keyboard.press("Enter"); await dialog.waitFor();
        if (how === "닫기") await dialog.getByRole("button", { name: "닫기" }).click(); else await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
        const back = await page.evaluate(() => {
          const a = document.activeElement; return !!a && a !== document.body && a.matches("[data-live-quiz]");
        });
        assert.equal(back, true, `${ui} ${width}: ${how} returns focus to the 노트로 퀴즈 control, not <body>`);
      }
    } finally { await ctx.close(); }
  }
  console.log("PASS: all four live boards select a pinned course note, review safe quiz steps, and forget the result on hide; 닫기 and Esc return focus to the opener at 1440 and 390.");
} finally { await browser.close(); }
