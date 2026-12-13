// SK05.3 · option C board quiz attempt and reveal over synthetic same-origin fixtures (1440 and 390). The answer is not
// on the page before the attempt; the student picks a choice (a hint shows the topic and is recorded), the server scores
// it and only then reveals the answer, accepted alternatives and source; a retry sends the same attempt key so nothing
// new is stored; a 401 shows the shared expired state (DP04.27) and offline keeps the choice for a retry with the same key.
// Build apps/web first, then: node --import tsx tests/c-board-quiz-attempt-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const course = { id: "test-2026-2:TST1001:01", name: "합성 과목", schedule: null, room: null };
const note = { noteId: "a".repeat(64), revisionId: "b".repeat(64), title: "기말 시험 복습" };
const pin = "note:" + note.noteId + ":" + note.revisionId;
const origin = "https://board-quiz-attempt.invalid";
const item = { id: "quiz-1/0", revision: "c".repeat(64), sourceRevision: "d".repeat(64), kind: "quiz",
  prompt: "BFS가 사용하는 자료구조는?", choices: ["스택", "큐", "힙"], topic: "그래프 탐색" };
const reveal = outcome => ({ outcome, correctChoice: 1, answer: "큐", acceptedAnswers: ["대기열"],
  anchors: [{ tenantId: "app:test", artifactId: "note/1", revisionId: "r3", anchor: { kind: "span", start: 12, end: 30 } }] });
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
    try {
      const page = await ctx.newPage(); page.setDefaultTimeout(8000);
      const attempts = [], stored = new Map();
      let mode = "ok";
      await page.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null,
          credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
        if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } }); // the live agent is ready (board quiz button)
        if (url.pathname === "/api/student/course-notes") return route.fulfill({ json: { context: "e".repeat(64), notes: [note], cursor: null } });
        if (url.pathname === "/api/student/agent/proposals") return route.fulfill({ json: { proposal: { kind: "board-quiz", title: "합성 퀴즈",
          steps: [{ kind: "add-card", sourceId: pin, title: item.prompt, text: "1. 스택\n2. 큐\n3. 힙", quizId: "quiz-1", item }] } } });
        if (url.pathname === "/api/student/quiz-attempts") {
          if (mode === "offline") return route.abort("internetdisconnected");
          const body = req.postDataJSON(); attempts.push(body);
          if (mode === "expired") return route.fulfill({ status: 401, json: { status: "sign_in_required" } });
          const first = stored.get(body.attemptKey);
          if (first) return route.fulfill({ json: { status: "repeat", reveal: first, hintShown: false } });
          const r = reveal(body.choice === null ? "skipped" : body.choice === 1 ? "correct" : "incorrect");
          stored.set(body.attemptKey, r);
          return route.fulfill({ json: { status: "admitted", reveal: r, hintShown: body.hintShown } });
        }
        return route.fulfill({ status: 503, json: {} });
      });
      await page.goto(origin + "/?ui=c&onboarding=0#board");
      await page.getByRole("button", { name: /노트로 퀴즈/ }).click();
      const dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
      await dialog.getByLabel("과목", { exact: true }).selectOption(course.id);
      await dialog.getByLabel("저장된 노트").selectOption(pin);
      await dialog.getByRole("button", { name: /퀴즈 제안 받기/ }).click();
      const card = dialog.getByRole("group", { name: item.prompt });
      await card.waitFor();

      // Before the attempt: the choices are there, the answer is not.
      for (const choice of item.choices) await card.getByRole("radio", { name: choice }).waitFor();
      assert.doesNotMatch(await dialog.innerText(), /정답|대기열|맞았어요|틀렸어요/, `${width}: no answer before the attempt`);

      // A hint shows the topic and is recorded with the attempt; a wrong choice is scored by the server, then revealed.
      await card.getByRole("button", { name: "힌트 보기" }).click();
      await card.getByText("주제 · 그래프 탐색").waitFor();
      await card.getByRole("radio", { name: "스택" }).check();
      await card.getByRole("button", { name: "답 제출" }).click();
      await card.getByText("틀렸어요").waitFor();
      await card.getByText("정답 · 2. 큐").waitFor();
      await card.getByText("다른 정답 · 대기열").waitFor();
      await card.getByText(/근거 · 노트의 13–30번째 글자/).waitFor();
      assert.deepEqual([attempts[0].choice, attempts[0].hintShown, "outcome" in attempts[0]], [0, true, false]);

      // Retry: the same attempt key goes again, the first answer stays the recorded one.
      await card.getByRole("button", { name: "다시 풀기" }).click();
      await card.getByRole("radio", { name: "큐" }).check();
      await card.getByRole("button", { name: "답 제출" }).click();
      await card.getByText("처음 답이 기록돼 있어요").waitFor();
      assert.equal(attempts[1].attemptKey, attempts[0].attemptKey, `${width}: a retry reuses the attempt key`);
      assert.equal(stored.size, 1, `${width}: nothing new is stored`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: no horizontal scroll`);
    } finally { await ctx.close(); }

    // Expired session and offline, on a fresh quiz each.
    for (const failure of ["expired", "offline"]) {
      const ctx2 = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
      try {
        const page = await ctx2.newPage(); page.setDefaultTimeout(8000);
        let mode = failure; const keys = [];
        await page.route("**/*", async route => {
          const req = route.request(), url = new URL(req.url());
          if (url.origin !== origin) return route.abort();
          if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
          if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null,
            credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
          if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
          if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } }); // the live agent is ready (board quiz button)
          if (url.pathname === "/api/student/course-notes") return route.fulfill({ json: { context: "e".repeat(64), notes: [note], cursor: null } });
          if (url.pathname === "/api/student/agent/proposals") return route.fulfill({ json: { proposal: { kind: "board-quiz", title: "합성 퀴즈",
            steps: [{ kind: "add-card", sourceId: pin, title: item.prompt, text: "1. 스택\n2. 큐\n3. 힙", quizId: "quiz-1", item }] } } });
          if (url.pathname === "/api/student/quiz-attempts") {
            if (mode === "offline") return route.abort("internetdisconnected");
            keys.push(req.postDataJSON().attemptKey);
            if (mode === "expired") return route.fulfill({ status: 401, json: { status: "sign_in_required" } });
            return route.fulfill({ json: { status: "admitted", reveal: reveal("correct"), hintShown: false } });
          }
          return route.fulfill({ status: 503, json: {} });
        });
        await page.goto(origin + "/?ui=c&onboarding=0#board");
        await page.getByRole("button", { name: /노트로 퀴즈/ }).click();
        const dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
        await dialog.getByLabel("과목", { exact: true }).selectOption(course.id);
        await dialog.getByLabel("저장된 노트").selectOption(pin);
        await dialog.getByRole("button", { name: /퀴즈 제안 받기/ }).click();
        const card = dialog.getByRole("group", { name: item.prompt });
        await card.getByRole("radio", { name: "큐" }).check();
        await card.getByRole("button", { name: "답 제출" }).click();
        if (failure === "expired") {
          await card.getByRole("status").filter({ hasText: "로그인이 만료되었어요" }).waitFor();
          await card.getByRole("button", { name: "다시 로그인" }).waitFor();
        } else await card.getByText("네트워크에 연결하지 못했어요. 답은 저장되지 않았어요.").waitFor();
        assert.equal(await card.getByRole("radio", { name: "큐" }).isChecked(), true, `${width} ${failure}: the choice is kept`);
        assert.doesNotMatch(await card.innerText(), /정답 ·/, `${width} ${failure}: no reveal without a stored answer`);
        mode = "ok";
        await card.getByRole("button", { name: "답 제출" }).click();
        await card.getByText("맞았어요").waitFor();
        if (failure === "expired") assert.equal(keys[0], keys[1], `${width}: the retry after sign-in reuses the attempt key`);
      } finally { await ctx2.close(); }
    }
  }
  // U63: hiding the page keeps the quiz, and asking again shows the same cards and recorded answers without a second
  // generation. The gateway answers 409 to an admitted request id (student-agent-proposals.ts), as this mock does.
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const ctx3 = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
    try {
      const seen = new Set(), generations = [], attempts = [];
      let hold = null;
      await ctx3.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null,
          credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
        if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
        if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } });
        if (url.pathname === "/api/student/course-notes") return route.fulfill({ json: { context: "e".repeat(64), notes: [note], cursor: null } });
        if (url.pathname === "/api/student/agent/proposals") {
          const { requestId } = req.postDataJSON();
          if (seen.has(requestId)) return route.fulfill({ status: 409, json: {} }); // an admitted request id
          seen.add(requestId); generations.push(requestId);
          if (hold) await hold;
          return route.fulfill({ json: { proposal: { kind: "board-quiz", title: "합성 퀴즈",
            steps: [{ kind: "add-card", sourceId: pin, title: item.prompt, text: "1. 스택\n2. 큐\n3. 힙", quizId: "quiz-1", item }] } } });
        }
        if (url.pathname === "/api/student/quiz-attempts") {
          const body = req.postDataJSON(); attempts.push(body);
          return route.fulfill({ json: { status: "admitted", reveal: reveal(body.choice === 1 ? "correct" : "incorrect"), hintShown: body.hintShown } });
        }
        return route.fulfill({ status: 503, json: {} });
      });
      let page = await ctx3.newPage(); page.setDefaultTimeout(8000);
      await page.goto(origin + "/?ui=c&onboarding=0#board");
      let dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
      const expectGenerations = async n => { for (let i = 0; i < 50 && generations.length < n; i++) await page.waitForTimeout(50);
        assert.equal(generations.length, n); };
      const ask = async () => {
        await page.getByRole("button", { name: /노트로 퀴즈/ }).click();
        await dialog.getByLabel("과목", { exact: true }).selectOption(course.id);
        await dialog.getByLabel("저장된 노트").selectOption(pin);
        await dialog.getByRole("button", { name: /퀴즈 제안 받기/ }).click();
      };
      await ask();
      let card = dialog.getByRole("group", { name: item.prompt });
      await card.getByRole("radio", { name: "스택" }).check();
      await card.getByRole("button", { name: "답 제출" }).click();
      await card.getByText("틀렸어요").waitFor();

      // (a) the page goes hidden (a phone switching apps) and comes back: the quiz and its answer are still there
      const setHidden = hidden => page.evaluate(h => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => h ? "hidden" : "visible" });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
      await setHidden(true); await page.waitForTimeout(200); await setHidden(false);
      assert.equal(await dialog.isVisible(), true, `${width}: hiding the page keeps the quiz open`);
      await card.getByText("틀렸어요").waitFor();

      // (b) closed and asked again: the same card with the recorded answer, no second generation, never '이미 처리한 요청'
      await dialog.getByRole("button", { name: "닫기" }).click();
      await dialog.waitFor({ state: "detached" });
      await ask();
      await card.getByText("틀렸어요").waitFor();
      await card.getByText("정답 · 2. 큐").waitFor();
      assert.equal(await card.getByRole("radio", { name: "스택" }).isChecked(), true, `${width}: the recorded choice is shown`);
      assert.equal(generations.length, 1, `${width}: reopening sends no second generation`);
      assert.equal(await page.getByText(/이미 처리한 요청이에요/).count(), 0, `${width}: no 'already handled' close`);
      // a retry on the reopened card keeps the attempt key, so nothing new is stored
      await card.getByRole("button", { name: "다시 풀기" }).click();
      await card.getByRole("radio", { name: "큐" }).check();
      await card.getByRole("button", { name: "답 제출" }).click();
      await card.getByText("맞았어요").waitFor();
      assert.equal(attempts[1].attemptKey, attempts[0].attemptKey, `${width}: the reopened card reuses its attempt key`);

      // (c) a fresh page asks, and the dialog is closed while the generation is still running: the generation is not
      // abandoned, and asking again shows its cards with no second generation (the mock would answer the repeat with 409)
      await page.close();
      page = await ctx3.newPage(); page.setDefaultTimeout(8000);
      await page.goto(origin + "/?ui=c&onboarding=0#board");
      dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
      card = dialog.getByRole("group", { name: item.prompt });
      let release; hold = new Promise(r => { release = r; });
      await ask();
      await expectGenerations(2);
      await dialog.getByRole("button", { name: "닫기" }).click();
      await dialog.waitFor({ state: "detached" });
      release(); hold = null;
      await page.waitForTimeout(300);
      await ask();
      await card.waitFor();
      assert.equal(generations.length, 2, `${width}: one generation for the fresh page, even after closing mid-way`);
      assert.equal(await page.getByText(/이미 처리한 요청이에요/).count(), 0, `${width}: the in-flight quiz is not lost`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: no horizontal scroll`);
    } finally { await ctx3.close(); }
  }
  console.log("c-board-quiz-attempt-chromium: passed (answer hidden until the attempt, hint recorded, server-scored reveal with alternatives and source, retry stores nothing new, expired and offline keep the choice; U63: hiding the page keeps the quiz, reopening shows the same cards and recorded answers with one generation, also after closing mid-generation; 1440 and 390)");
} finally { await browser.close(); }
