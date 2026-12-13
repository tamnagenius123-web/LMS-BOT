// DP04.9 slice 2: option C 과제 초안 (assignment drafts) and 저장된 강의 자료 (lectures and highlights) under injected failures,
// over the shared helper (tests/live-failure-injection.mjs). Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/dp04-9-drafts-lectures-chromium.mjs        (synthetic data only, 1440 and 390)
// Drafts: a generate refused for lost sign-in (401) or permission (403) says so instead of vanishing; 503, timeout and
// offline keep a working retry with the same request. BK11.1: used-up credits, the rate limit and another tab's generation
// each say which, with their own action. U73: a draft still being written says so and is picked up with the same
// request, never called failed. Lectures: 503, timeout and offline name the failure and offer a
// 재시도 that works once the network heals; a highlight frame whose image fails shows its honest fallback.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { ORIGINALS, LONG_TITLE } from "../apps/web/scripts/check-scenarios.mjs";
import { LEAK_SENTINEL, LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dp04-9-drafts-lectures.invalid", TENANT = "app:test", A2 = "test-assignment-a2";
const BODY = ORIGINALS[A2].body, QUOTE = "9월 22일 22:15까지 제출", start = BODY.indexOf(QUOTE);
const pin = { artifactId: A2, revisionId: "1" };
const DRAFT = { draft: { artifactId: "assignment-draft/" + "d".repeat(64), revisionId: "e".repeat(64) }, draftHash: "d".repeat(64),
  title: "테스트 과제 초안", body: "테스트 초안입니다. 보고서는 9월 22일 22:15까지 제출해요.", evidence: [{ start, end: start + QUOTE.length, text: QUOTE, sourceRef: pin }] };
const ref = (artifactId, extra = {}) => ({ tenantId: TENANT, artifactId, revisionId: "1", ...extra });
const transcript = ref("test-lecture/a/week3/transcript");
const HIGHLIGHT_LECTURE = { title: "테스트 과목 A 3주차 강의", sourceRef: ref("test-lecture/a/week3/source"), bundleRef: ref("test-lecture/a/week3/bundle"),
  transcriptRef: transcript, status: "complete", gaps: [], highlightStatus: "ready",
  highlights: [{ candidateId: "test-candidate-1", playbackSeconds: 12, selectionReason: "테스트 장면 선택 이유",
    transcriptRef: { ...transcript, anchor: { kind: "time", startSeconds: 0, endSeconds: 30 } } }],
  segments: [{ index: 0, startSeconds: 0, endSeconds: 30, text: "테스트용 합성 전사입니다.", transcriptRef: transcript }] };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};
const bodyText = page => page.evaluate(() => document.body.innerText);

async function open(width, answer) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  const net = await mountLiveApp(context, { html, origin, answer });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  return { context, net, page };
}
/** 오늘 → 새로 온 것 → the long assignment → 본문 열기 → 원문 보기 → 과제 초안. */
async function draftSection(page) {
  await page.goto(origin + "/?onboarding=0#today");
  const card = page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: LONG_TITLE });
  await card.getByRole("button", { name: "본문 열기", exact: true }).click();
  return page.getByRole("dialog", { name: "원문 보기", exact: true }).getByRole("region", { name: "과제 초안" });
}
const generate = section => section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" });

try {
  for (const width of [1440, 390]) {
    for (const [mode, named] of [["401", /로그인/], ["403", /권한/]]) {
      await check(`${width} draft generate ${mode}: the refusal is named (${named}), nothing leaks, no spinner`, async () => {
        const { context, net, page } = await open(width);
        try {
          const section = await draftSection(page);
          net.fail(["/api/student/assignment-drafts"], mode);
          await generate(section).click();
          const dialog = page.getByRole("dialog", { name: "원문 보기", exact: true });
          await dialog.getByText(named).first().waitFor();
          const text = await dialog.innerText();
          assert.equal(leaked(await bodyText(page)), false);
          assert.doesNotMatch(text, /만들고 있어요/);
          assert.equal(text.includes(DRAFT.body), false, "no draft is shown");
        } finally { await context.close(); }
      });
    }
    for (const mode of ["503", "timeout", "offline"]) {
      await check(`${width} draft generate ${mode}: named, retry with the same request works after healing`, async () => {
        const bodies = [];
        const { context, net, page } = await open(width, (method, path, body) => {
          if (path === "/api/student/assignment-drafts") { bodies.push(body); return [200, DRAFT]; }
          return undefined;
        });
        try {
          const section = await draftSection(page);
          net.fail(["/api/student/assignment-drafts"], mode);
          await generate(section).click();
          await section.getByText(/초안을 확인할 수 없어요|연결/).first().waitFor();
          assert.doesNotMatch(await section.innerText(), /만들고 있어요/);
          assert.equal(leaked(await bodyText(page)), false);
          net.heal();
          await generate(section).click();
          await section.getByText(DRAFT.body).waitFor();
          assert.ok(bodies.length >= 1 && bodies.every(b => b.requestId === bodies[0].requestId), "the retry reuses the paid request");
        } finally { await context.close(); }
      });
    }
    // BK11.1: each own-key outcome has its own sentence and action, none of them the daily cap's (BK04.1, 한도) wording.
    await check(`${width} draft generate credits used up: its sentence and 키 설정 열기, no retry`, async () => {
      const { context, page } = await open(width, (method, path) =>
        path === "/api/student/assignment-drafts" ? [424, { code: "ai_key_refused", reason: "credits_exhausted" }] : undefined);
      try {
        const section = await draftSection(page);
        await generate(section).click();
        await section.getByText(/크레딧을 다 썼어요/).waitFor();
        assert.equal(await section.getByRole("link", { name: "키 설정 열기" }).count(), 1);
        assert.equal(await generate(section).isDisabled(), true, "no retry until the credits change");
        assert.doesNotMatch(await section.innerText(), /한도|만들고 있어요|다시 시도할 수 있어요/);
      } finally { await context.close(); }
    });
    for (const [reason, named] of [["rate_limited", /요청이 많아 잠시 막았어요/], ["busy_elsewhere", /다른 탭이나 기기에서 AI 생성이 진행 중이에요/]]) {
      await check(`${width} draft generate ${reason}: named with its wait, then a new request works`, async () => {
        const bodies = [];
        const { context, page } = await open(width, (method, path, body) => {
          if (path !== "/api/student/assignment-drafts") return undefined;
          bodies.push(body);
          return bodies.length === 1 ? [429, { code: "ai_generation_wait", reason, retryAfterSeconds: 2 }] : [200, DRAFT];
        });
        try {
          const section = await draftSection(page);
          await generate(section).click();
          await section.getByText(named).waitFor();
          await section.getByText("2초 뒤에 다시 시도할 수 있어요.").waitFor();
          assert.equal(await generate(section).isDisabled(), true, "held for the wait");
          assert.doesNotMatch(await section.innerText(), /한도|키 설정 열기/);
          await section.getByText(/이제 다시 시도할 수 있어요/).waitFor({ timeout: 5000 });
          await generate(section).click();
          await section.getByText(DRAFT.body).waitFor();
          assert.equal(bodies.length, 2);
          assert.notEqual(bodies[1].requestId, bodies[0].requestId, "nothing was charged: the retry is a new request");
          assert.equal(leaked(await bodyText(page)), false);
        } finally { await context.close(); }
      });
    }
    // U73: the first call is still being written on the server (202). Reopening and retrying says so, polls the same
    // request, and shows the draft when it is done; it is never called failed and never offers a second paid call.
    await check(`${width} draft still being written: reopened and retried, it says so and picks the draft up with one request`, async () => {
      const bodies = [];
      let done = false;
      const { context, page } = await open(width, (method, path, body) => {
        if (path !== "/api/student/assignment-drafts") return undefined;
        bodies.push(body);
        return done ? [200, DRAFT] : [202, { code: "draft_in_progress" }];
      });
      try {
        let section = await draftSection(page);
        await generate(section).click();
        await section.getByText(/아직 만드는 중이에요/).waitFor();
        assert.equal(await generate(section).isDisabled(), true, "no second paid click while it is being written");
        // Closing the source view disposes the section; reopening it and pressing again reuses the same request.
        await page.keyboard.press("Escape");
        section = await draftSection(page);
        await generate(section).click();
        await section.getByText(/아직 만드는 중이에요/).waitFor();
        const text = await section.innerText();
        assert.doesNotMatch(text, /실패한 채로 닫혔어요|새 요청으로 초안을 만들어요/);
        done = true;
        await section.getByText(DRAFT.body).waitFor({ timeout: 15_000 });
        assert.ok(bodies.length >= 3, `polled the stored record (${bodies.length} requests)`);
        assert.ok(bodies.every(b => b.requestId === bodies[0].requestId && b.retryOf === undefined), "one request, never a new paid one");
        assert.equal(leaked(await bodyText(page)), false);
      } finally { await context.close(); }
    });
    for (const mode of ["503", "timeout", "offline"]) {
      await check(`${width} lectures ${mode}: named with 재시도, which works after healing; nothing leaks`, async () => {
        const { context, net, page } = await open(width);
        try {
          await page.goto(origin + "/?onboarding=0#courses");
          const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
          await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ index: 1 });
          net.fail(["/api/student/lectures"], mode);
          await panel.getByRole("button", { name: "강의 조회", exact: true }).click();
          await panel.getByText("강의 자료를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.").waitFor();
          assert.equal(leaked(await bodyText(page)), false);
          assert.doesNotMatch(await panel.innerText(), LOADING);
          net.heal();
          await panel.getByRole("button", { name: "재시도" }).click();
          await panel.getByText("테스트 과목 A 3주차 강의").waitFor();
        } finally { await context.close(); }
      });
    }
    await check(`${width} lectures: a highlight frame whose image fails shows the honest fallback`, async () => {
      const { context, page } = await open(width, (method, path, body, query) => {
        if (path === "/api/student/lectures" && query.get("frame")) return [503, { detail: LEAK_SENTINEL }];
        if (path === "/api/student/lectures") return [200, { status: "ready", lectures: [HIGHLIGHT_LECTURE], cursor: null }];
        return undefined;
      });
      try {
        await page.goto(origin + "/?onboarding=0#courses");
        const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
        await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ index: 1 });
        await panel.getByRole("button", { name: "강의 조회", exact: true }).click();
        // The broken image hides itself and its fallback line shows in its place (the img is never left broken on screen).
        await panel.getByText("장면 이미지를 불러오지 못했어요.").waitFor();
        assert.equal(await panel.locator("img:visible").count(), 0);
        assert.equal(leaked(await bodyText(page)), false);
      } finally { await context.close(); }
    });
    // U62: a stopped lecture says why — the step it failed at, or a refused speech key with the way to 설정 — on one line each.
    await check(`${width} lectures: a failed step and a refused speech key are named, readable and unclipped`, async () => {
      const stopped = (title, extra) => ({ ...HIGHLIGHT_LECTURE, title, transcriptRef: null, segments: [], gaps: [], highlights: [],
        highlightStatus: "unavailable", ...extra });
      const { context, page } = await open(width, (method, path) => path === "/api/student/lectures" ? [200, { status: "in_progress", cursor: null,
        lectures: [stopped("테스트 과목 A 4주차 강의", { status: "failed", stoppedAt: "audio.extract" }),
          stopped("테스트 과목 A 5주차 강의", { status: "processing", waiting: "speech_key_rejected" })] }] : undefined);
      try {
        await page.goto(origin + "/?onboarding=0#courses");
        const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
        await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ index: 1 });
        await panel.getByRole("button", { name: "강의 조회", exact: true }).click();
        for (const text of ["오디오 추출 단계에서 멈췄어요.", "강의 전사에 연결한 OpenRouter 키가 거절됐어요. 설정에서 키를 확인해 주세요."]) {
          const line = panel.getByText(text, { exact: true });
          await line.waitFor();
          const box = await line.boundingBox();
          assert.ok(box && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 1, `${text} fits ${width}px`);
          assert.equal(await line.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, `${text} is not clipped`);
        }
        await panel.getByText("전사 처리 실패", { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "no sideways scroll");
        assert.equal(leaked(await bodyText(page)), false);
      } finally { await context.close(); }
    });
    // U99: a lecture being retried after a passing media fault, and one whose retries ran out, each say so on one line.
    await check(`${width} lectures: a retried and a gave-up lecture are named, readable and unclipped`, async () => {
      const stopped = (title, extra) => ({ ...HIGHLIGHT_LECTURE, title, transcriptRef: null, segments: [], gaps: [], highlights: [],
        highlightStatus: "unavailable", ...extra });
      const { context, page } = await open(width, (method, path) => path === "/api/student/lectures" ? [200, { status: "in_progress", cursor: null,
        lectures: [stopped("테스트 과목 A 6주차 강의", { status: "processing", waiting: "media_retrying" }),
          stopped("테스트 과목 A 7주차 강의", { status: "failed", stoppedAt: "download.prepare", gaveUp: true })] }] : undefined);
      try {
        await page.goto(origin + "/?onboarding=0#courses");
        const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
        await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ index: 1 });
        await panel.getByRole("button", { name: "강의 조회", exact: true }).click();
        for (const text of ["영상을 가져오는 중 일시적인 문제가 있어 다음 수집 때 다시 시도해요.", "다운로드 준비 단계에서 여러 번 시도했지만 멈췄어요."]) {
          const line = panel.getByText(text, { exact: true });
          await line.waitFor();
          const box = await line.boundingBox();
          assert.ok(box && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 1, `${text} fits ${width}px`);
          assert.equal(await line.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, `${text} is not clipped`);
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "no sideways scroll");
        assert.equal(leaked(await bodyText(page)), false);
      } finally { await context.close(); }
    });
    // U135: a replaced video keeps the earlier transcript on screen, with one line saying which state the new one is in.
    await check(`${width} lectures: an earlier transcript kept for a replaced video is marked, readable and unclipped`, async () => {
      const { context, page } = await open(width, (method, path, body, query) => path === "/api/student/lectures" && !query.get("frame") ? [200, {
        status: "ready", cursor: null, lectures: [{ ...HIGHLIGHT_LECTURE, title: "테스트 과목 A 8주차 강의", replacing: "processing" },
          { ...HIGHLIGHT_LECTURE, title: "테스트 과목 A 9주차 강의", replacing: "failed",
            sourceRef: ref("test-lecture/a/week9/source"), bundleRef: ref("test-lecture/a/week9/bundle") }] }] : undefined);
      try {
        await page.goto(origin + "/?onboarding=0#courses");
        const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
        await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ index: 1 });
        await panel.getByRole("button", { name: "강의 조회", exact: true }).click();
        for (const text of ["새 영상 처리 중 · 이전 영상의 전사를 보여 드려요.", "새 영상을 처리하지 못했어요 · 이전 영상의 전사를 보여 드려요."]) {
          const line = panel.getByText(text, { exact: true });
          await line.waitFor();
          const box = await line.boundingBox();
          assert.ok(box && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 1, `${text} fits ${width}px`);
          assert.equal(await line.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, `${text} is not clipped`);
        }
        assert.equal(await panel.getByText("테스트용 합성 전사입니다.").count(), 2, "both earlier transcripts stay on screen");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "no sideways scroll");
        assert.equal(leaked(await bodyText(page)), false);
      } finally { await context.close(); }
    });
  }
} finally { await browser.close(); }
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} DP04.9 draft and lecture scenarios passed`);
process.exit(failed.length ? 1 : 0);
