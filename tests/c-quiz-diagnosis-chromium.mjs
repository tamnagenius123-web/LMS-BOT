// SK07.1 · option C board: the student's own provisional quiz diagnosis (GET /api/student/quiz-diagnosis) over
// synthetic same-origin fixtures at 1440 and 390. Empty means no diagnosis; one response is item-level only; a
// provisional topic hypothesis shows its observations and the visible uncertainty label (the threshold, a calibration
// experiment); excluded responses are said; nothing is saved to learner memory; a 401 shows the shared expired state
// (DP04.27); offline says so and a re-read works. DP04.59: closing with 닫기 or Esc gives keyboard focus back to the
// 내 퀴즈 진단 control that opened the dialog, never to <body>.
// Build apps/web first, then: node --import tsx tests/c-quiz-diagnosis-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://quiz-diagnosis.invalid";
const course = { id: "test-2026-2:TST1001:01", name: "합성 과목", schedule: null, room: null };
const obs = (quizId, kind, hinted = false) => ({ quizId, itemId: quizId + "/0", itemRevision: "r", topic: "미분", kind, hinted,
  answeredAt: "2026-12-13T01:00:00.000Z" });
const LABEL = "잠정 · 서로 다른 퀴즈 2개에서 힌트 없이 틀림 · 기준 2개 (보정 실험)";
const DIAGNOSIS = { status: "ok", excluded: 1,
  items: [{ quizId: "q1", itemId: "q1/0", topic: "미분", feedback: "review_item", observation: obs("q1", "wrong") },
    { quizId: "q2", itemId: "q2/0", topic: "미분", feedback: "review_item", observation: obs("q2", "wrong") },
    { quizId: "q3", itemId: "q3/0", topic: "적분", feedback: "unanswered", observation: { ...obs("q3", "skipped"), topic: "적분" } }],
  hypotheses: [{ topic: "미분", status: "provisional", observations: [obs("q1", "wrong"), obs("q2", "wrong")],
    basis: { unhintedWrongQuizzes: 2, hintedWrong: 0, skipped: 0, correct: 1 }, uncertainty: LABEL }] };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

async function open(width, height, answer) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const reads = [];
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null,
      credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [course], updatedAt: null } });
    if (url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } });
    if (url.pathname === "/api/student/quiz-diagnosis") { reads.push(req.method()); return answer(route); }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(origin + "/?ui=c&onboarding=0#board");
  await page.getByRole("button", { name: "내 퀴즈 진단" }).click();
  const dialog = page.getByRole("dialog", { name: "내 퀴즈 진단" });
  await dialog.waitFor();
  return { ctx, page, dialog, reads };
}
const noScroll = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    // Empty: no responses, no diagnosis.
    let t = await open(width, height, route => route.fulfill({ json: { status: "no_responses" } }));
    await t.dialog.getByText("아직 진단할 응답이 없어요.").waitFor();
    assert.doesNotMatch(await t.dialog.innerText(), /잠정|가설/, `${width}: nothing is diagnosed without responses`);
    await t.ctx.close();

    // A diagnosis: items to review, an unanswered prompt, one provisional hypothesis with its label and observations.
    t = await open(width, height, route => route.fulfill({ json: DIAGNOSIS }));
    await t.dialog.getByText(LABEL).waitFor();
    await t.dialog.getByText("잠정 판단 · 미분").waitFor();
    await t.dialog.getByText("근거 · 서로 다른 퀴즈에서 틀린 응답 2개 · 맞힌 응답 1개").waitFor();
    assert.equal(await t.dialog.getByText("다시 볼 문제 · 미분").count(), 2);
    await t.dialog.getByText("답하지 않은 문제 · 적분").waitFor();
    await t.dialog.getByText("검증되지 않았거나 바뀐 문제의 응답 1개는 빼고 봤어요.").waitFor();
    await t.dialog.getByText("응답에서 나온 잠정 판단이에요. 내 학습 기억에는 저장하지 않아요.").waitFor();
    assert.deepEqual(t.reads, ["GET"]);
    assert.equal(await noScroll(t.page), false, `${width}: no horizontal scroll`);
    await t.ctx.close();

    // Expired session: the shared state, not a generic error.
    t = await open(width, height, route => route.fulfill({ status: 401, json: { status: "sign_in_required" } }));
    await t.dialog.getByRole("status").filter({ hasText: "로그인이 만료되었어요" }).waitFor();
    await t.dialog.getByRole("button", { name: "다시 로그인" }).waitFor();
    await t.ctx.close();

    // DP04.59: 닫기 and Esc both return focus to the opener (opened from the keyboard, as a keyboard user would).
    t = await open(width, height, route => route.fulfill({ json: DIAGNOSIS }));
    const opener = t.page.getByRole("button", { name: "내 퀴즈 진단" });
    const focusIsOpener = () => t.page.evaluate(() => {
      const a = document.activeElement; return !!a && a !== document.body && a.matches("[data-quiz-diagnosis]");
    });
    for (const how of ["닫기", "Escape"]) {
      if (how === "닫기") await t.dialog.getByRole("button", { name: "닫기" }).click();
      else { await opener.focus(); await t.page.keyboard.press("Enter"); await t.dialog.waitFor(); await t.page.keyboard.press("Escape"); }
      await t.dialog.waitFor({ state: "detached" });
      assert.equal(await focusIsOpener(), true, `${width}: ${how} returns focus to 내 퀴즈 진단, not <body>`);
    }
    await t.ctx.close();

    // Offline: say so; a re-read works once the network is back.
    let offline = true;
    t = await open(width, height, route => offline ? route.abort("internetdisconnected") : route.fulfill({ json: DIAGNOSIS }));
    await t.dialog.getByText("네트워크에 연결하지 못했어요. 진단을 읽지 못했어요.").waitFor();
    offline = false;
    await t.dialog.getByRole("button", { name: "다시 읽기" }).click();
    await t.dialog.getByText(LABEL).waitFor();
    await t.ctx.close();
  }
  console.log("c-quiz-diagnosis-chromium: passed (empty, item-level review and unanswered, provisional hypothesis with its label and basis, excluded count, no memory, expired and offline, focus back to the opener on 닫기 and Esc; 1440 and 390)");
} finally { await browser.close(); }
