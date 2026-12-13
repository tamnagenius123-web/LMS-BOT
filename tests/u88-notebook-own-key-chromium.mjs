// U88: a notebook answer stopped on the student's own key says why, in option C's two ask surfaces at 1440 and 390:
// 설정's notebook search (이 결과로 답변 생성) and the ⌘K palette's ask row. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/u88-notebook-own-key-chromium.mjs        (synthetic fixtures only; no paid call)
// Each width checks, for the passages-only answer the gateway returns:
//   credits_exhausted  its own sentence and 키 설정 열기; 이 결과로 답변 생성 stays off (no retry until the credits change)
//   rate_limited       its own sentence and its wait; the button is held for the wait, then comes back
//   busy_elsewhere     its own sentence and its wait (another tab is generating)
//   reauth_required    the palette now carries 키 설정 열기 too
//   budget_wait        the daily cap keeps its own sentence; none of the own-key lines says 사용 한도
// The verified passages are shown in every case.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u88-notebook-own-key.invalid";
const NOTEBOOK = "test-notebook-1", REVISION = "test-rev-1", BODY = "중간고사 범위는 3주차부터 7주차까지입니다.", TITLE = "[공지] 중간고사 범위 안내";
const source = { artifactId: "raw-item/test-course/n1", revisionId: "test-r-n1" };
const ref = { tenantId: "test-tenant", ...source, anchor: { kind: "span", start: 0, end: 14 } };
const passage = { evidence: ref, quote: BODY.slice(0, 14), stale: false };
const CASES = {
  credits_exhausted: { reply: { reason: "credits_exhausted" }, line: /크레딧을 다 썼어요/, link: true },
  rate_limited: { reply: { reason: "rate_limited", retryAfterSeconds: 2 }, line: /요청이 많아 잠시 막았어요/, wait: "2초 뒤에 다시 시도할 수 있어요." },
  busy_elsewhere: { reply: { reason: "busy_elsewhere", retryAfterSeconds: 2 }, line: /다른 탭이나 기기에서 AI 생성이 진행 중이에요/, wait: "2초 뒤에 다시 시도할 수 있어요." },
  reauth_required: { reply: { reason: "reauth_required" }, line: /게이트웨이 키가 거부되었거나 취소됐어요/, link: true },
  budget_wait: { reply: { reason: "budget_wait" }, line: /오늘 쓸 수 있는 사용 한도에 닿아/ },
};
let askReply = CASES.credits_exhausted.reply;

function answer(method, path, body) {
  if (path === "/api/student/notebooks") {
    if (body?.action === "read") return [200, { sourceSet: { notebookId: NOTEBOOK, revisionId: REVISION, sources: [source] } }];
    if (body?.action === "list-sources") return [200, { sources: [{ ...source, title: TITLE }], cursor: null }];
    if (body?.action === "list-notebooks") return [200, { notebooks: [NOTEBOOK], cursor: null }];
    if (body?.action === "list-notes") return [200, { noteIds: [], cursor: null }];
    if (body?.action === "ask") return [200, { status: "passages_only", ...askReply, passages: [passage] }];
  }
  if (path === "/api/student/course-search") return [200, { mode: "lexical", matches: [{ ref, title: TITLE, excerpt: BODY }], pagination: { page: 0, pageCount: 1 } }];
  return undefined;
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};
async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  await mountLiveApp(context, { html, origin, answer });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  await page.goto(`${origin}/?onboarding=0#settings`);
  await page.getByText("노트북 자료 선택").first().click();
  await page.getByLabel("노트북 ID").fill(NOTEBOOK);
  await page.getByRole("button", { name: "노트북 열기" }).click();
  // The opened notebook is announced to the palette; wait for its search before asking anything.
  await page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" }).waitFor();
  return { context, page };
}

try {
  for (const width of [1440, 390]) {
    for (const [reason, want] of Object.entries(CASES)) {
      await check(`${width} 설정 ask ${reason}`, async () => {
        askReply = want.reply;
        const { context, page } = await open(width);
        try {
          const search = page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" });
          await search.getByRole("searchbox").fill("범위");
          await search.getByRole("searchbox").press("Enter");
          const ask = search.getByRole("button", { name: "이 결과로 답변 생성", exact: true });
          await ask.click();
          await search.getByText(want.line).waitFor();
          const text = await search.innerText();
          assert.ok(text.includes(BODY.slice(0, 14)), "the verified passage is shown");
          assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false);
          if (reason !== "budget_wait") assert.doesNotMatch(text, /사용 한도/, "an own-key stop is not the daily cap");
          assert.equal(await search.getByRole("link", { name: "키 설정 열기" }).count(), want.link ? 1 : 0);
          if (want.link) assert.equal(await ask.isDisabled(), true, "no retry until the key or its credits change");
          if (want.wait) {
            await search.getByText(want.wait).waitFor();
            assert.equal(await ask.isDisabled(), true, "held for the wait");
            await search.getByText(/이제 다시 시도할 수 있어요/).waitFor({ timeout: 5000 });
            assert.equal(await ask.isDisabled(), false, "the wait gives the button back");
          }
          if (reason === "budget_wait") assert.equal(await ask.isDisabled(), false, "the daily cap keeps its own behaviour");
        } finally { await context.close(); }
      });
      await check(`${width} palette ask ${reason}`, async () => {
        askReply = want.reply;
        const { context, page } = await open(width);
        try {
          await page.keyboard.press("Control+k");
          await page.locator("#c-cmdk-q").fill("범위");
          await page.getByRole("option", { name: /공지·과제에서 찾기/ }).click();
          await page.getByRole("option", { name: /인용 답변/ }).click();
          const out = page.locator("#c-cmdk-out");
          await out.getByText(want.line).waitFor();
          const text = await out.innerText();
          assert.ok(text.includes(BODY.slice(0, 14)), "the verified passage is shown");
          if (reason !== "budget_wait") assert.doesNotMatch(text, /사용 한도/, "an own-key stop is not the daily cap");
          assert.equal(await out.getByRole("link", { name: "키 설정 열기" }).count(), want.link ? 1 : 0);
          if (want.wait) await out.getByText(want.wait).waitFor();
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          assert.equal(overflow, false, "no horizontal page scroll");
        } finally { await context.close(); }
      });
    }
  }
} finally { await browser.close(); }
const failed = results.filter(ok => !ok).length;
console.log(`\n${results.length - failed}/${results.length} U88 notebook own-key scenarios passed`);
process.exit(failed ? 1 : 0);
