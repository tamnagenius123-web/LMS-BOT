import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u103.invalid";
const note = { noteId: "a".repeat(64), revisionId: "b".repeat(64), title: "합성 노트", body: "합성 노트의 본문" };
const pin = "note:" + note.noteId + ":" + note.revisionId;
const item = { id: "q/0", revision: "c".repeat(64), sourceRevision: "d".repeat(64), kind: "quiz",
  prompt: "큐의 자료 접근 순서는?", choices: ["FIFO", "LIFO"], topic: "자료구조" };

const browser = await chromium.launch({ executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) for (const kind of ["board-quiz", "note-summary"]) {
    const quiz = kind === "board-quiz";
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, serviceWorkers: "block" });
    const calls = [];
    await mountLiveApp(context, { origin, html, answer(method, path, body) {
      if (path === "/api/student/overview") return [200, { status: "ready", courses: [{ id: "test-2026-2:TST1001:01", name: "합성 과목", schedule: null, room: null }], updatedAt: null }];
      if (path === "/api/student/tasks") return [200, { generationReady: true, tasks: [] }];
      if (path === "/api/student/course-notes") return [200, body.action === "read"
        ? { note: { ...note, courseId: body.courseId } } : { notes: [{ noteId: note.noteId, revisionId: note.revisionId, title: note.title }], context: "e".repeat(64), cursor: null }];
      if (path !== "/api/student/agent/proposals") return;
      calls.push(body);
      if (calls.length === 1) return [503, { code: "invalid_output", retryOf: body.requestId }];
      const step = quiz ? { kind: "add-card", title: item.prompt, text: "1. FIFO\n2. LIFO", quizId: "q", item }
        : { kind: "add-block", text: "확인한 요약" };
      return [200, { proposal: { kind, title: "제안", steps: [{ ...step, sourceId: pin }] } }];
    } });
    try {
      const page = await context.newPage(); page.setDefaultTimeout(5000);
      await page.goto(origin + (quiz ? "/?ui=c&onboarding=0#board" : "/?onboarding=0#settings"));
      if (quiz) await page.getByRole("button", { name: /노트로 퀴즈/ }).click();
      const surface = quiz ? page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" })
        : page.getByRole("region", { name: "강의 노트", exact: true });
      await surface.getByRole("combobox", { name: "과목", exact: true }).selectOption({ index: 1 });
      if (quiz) await surface.getByLabel("저장된 노트").selectOption(pin);
      else await surface.getByRole("list", { name: "저장된 노트" }).getByRole("button", { name: note.title }).click();
      const ask = surface.getByRole("button", { name: quiz ? /퀴즈 제안 받기/ : /요약 제안 받기/ });
      await ask.click();
      const refusal = surface.getByText(/모델 응답으로/);
      await refusal.waitFor();
      assert.match(await surface.innerText(), /비용|유료|과금/);
      assert.equal(calls.length, 1);
      await ask.click();
      await surface.getByText(quiz ? item.prompt : "확인한 요약", { exact: true }).first().waitFor();
      assert.equal(calls.length, 2);
      const [first, second] = calls;
      assert.equal(first.kind, kind);
      assert.equal(first.retryOf, undefined);
      assert.equal(second.retryOf, first.requestId);
      assert.notEqual(second.requestId, first.requestId);
      assert.equal(second.sourceId, pin);
      assert.equal(second.courseKey, first.courseKey);
      console.log("PASS", width, kind, "explicit retry after invalid output");
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
