// U101: a notebook question is paid once, in option C's two ask surfaces (설정's 이 결과로 답변 생성 and the ⌘K palette)
// at 1440 and 390. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/u101-ask-once-chromium.mjs        (synthetic fixtures only; no paid call)
// Each width and surface checks:
//   timeout   the client's own timeout says the answer may still arrive; 다시 시도 re-sends the SAME request id and the
//             answer the gateway kept is shown
//   pending   a 202 (the first call still running) says so; the next press re-sends the same id and gets the answer
//   closed    a 409 {status:"closed"} says the request was closed; the next press is a NEW request id
// The client's AbortSignal.timeout is stood in for by a fetch that rejects with a TimeoutError after the request was
// recorded (the gateway received it), as tests/u92-settings-search-failures-chromium.mjs does.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u101-ask-once.invalid";
const NOTEBOOK = "test-notebook-1", REVISION = "test-rev-1", BODY = "중간고사 범위는 3주차부터 7주차까지입니다.", TITLE = "[공지] 중간고사 범위 안내";
const source = { artifactId: "raw-item/test-course/n1", revisionId: "test-r-n1" };
const ref = { tenantId: "test-tenant", ...source, anchor: { kind: "span", start: 0, end: 14 } };
const cited = { evidence: ref, quote: BODY.slice(0, 14), stale: false };
const SENTENCE = "중간고사는 3주차부터 7주차까지예요.";
const generated = { status: "generated", passages: [cited], answer: { dropped: 0, model: "test-model", sentences: [{ text: SENTENCE, citations: [cited] }] } };
const SAID = {
  timeout: "답변은 아직 만들어지고 있을 수 있어요 · 다시 누르면 같은 요청의 결과를 확인해요 (추가 비용 없음).",
  pending: "답변을 아직 만들고 있어요. 잠시 뒤 다시 누르면 같은 요청의 결과를 확인해요 (추가 비용 없음).",
  closed: "이전 요청은 답변 없이 닫혔어요. 다시 누르면 새 요청으로 답변을 만들어요 (새 유료 호출).",
};
let replies = [];   // what the gateway answers to the next asks, in order ([status, body]); then the answer
const asked = [];   // the request ids the gateway received

function answer(method, path, body) {
  if (path === "/api/student/notebooks") {
    if (body?.action === "read") return [200, { sourceSet: { notebookId: NOTEBOOK, revisionId: REVISION, sources: [source] } }];
    if (body?.action === "list-sources") return [200, { sources: [{ ...source, title: TITLE }], cursor: null }];
    if (body?.action === "list-notebooks") return [200, { notebooks: [NOTEBOOK], cursor: null }];
    if (body?.action === "list-notes") return [200, { noteIds: [], cursor: null }];
    if (body?.action === "ask") { asked.push(body.requestId); return replies.shift() ?? [200, generated]; }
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
  // The next ask reaches the gateway, then the browser's own timeout fires (window.__timeOutNextAsk).
  await context.addInitScript(() => {
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const body = typeof init?.body === "string" ? init.body : "";
      if (window.__timeOutNextAsk && body.includes('"action":"ask"')) {
        window.__timeOutNextAsk = false;
        await real(input, init).catch(() => null);
        throw new DOMException("signal timed out", "TimeoutError");
      }
      return real(input, init);
    };
  });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  await page.goto(`${origin}/?onboarding=0#settings`);
  await page.getByText("노트북 자료 선택").first().click();
  await page.getByLabel("노트북 ID").fill(NOTEBOOK);
  await page.getByRole("button", { name: "노트북 열기" }).click();
  await page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" }).waitFor();
  return { context, page };
}
const SURFACES = {
  async 설정(page) {
    const search = page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" });
    await search.getByRole("searchbox").fill("범위");
    await search.getByRole("searchbox").press("Enter");
    const button = search.getByRole("button", { name: "이 결과로 답변 생성", exact: true });
    await button.waitFor();
    return { press: () => button.click(), area: search };
  },
  async palette(page) {
    await page.keyboard.press("Control+k");
    await page.locator("#c-cmdk-q").fill("범위");
    await page.getByRole("option", { name: /공지·과제에서 찾기/ }).click();
    const row = page.getByRole("option", { name: /인용 답변/ });
    await row.waitFor();
    return { press: () => row.click(), area: page.locator("#c-cmdk-out") };
  },
};

try {
  for (const width of [1440, 390]) {
    for (const [surface, mount] of Object.entries(SURFACES)) {
      for (const scenario of ["timeout", "pending", "closed"]) {
        await check(`${width} ${surface} ${scenario}`, async () => {
          asked.length = 0;
          replies = scenario === "pending" ? [[202, { status: "pending" }]] : scenario === "closed" ? [[409, { status: "closed" }]] : [];
          const { context, page } = await open(width);
          try {
            const { press, area } = await mount(page);
            if (scenario === "timeout") await page.evaluate(() => { window.__timeOutNextAsk = true; });
            await press();
            await area.getByText(SAID[scenario], { exact: false }).waitFor();
            assert.equal(asked.length, 1, "the first ask reached the gateway");
            await press();
            await area.getByText(SENTENCE).waitFor();
            assert.equal(asked.length, 2);
            if (scenario === "closed") assert.notEqual(asked[1], asked[0], "a closed request is followed by a new one");
            else assert.equal(asked[1], asked[0], "the retry re-reads the same request: one question, one paid call");
            assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, "no horizontal page scroll");
          } finally { await context.close(); }
        });
      }
    }
  }
} finally { await browser.close(); }
const failed = results.filter(ok => !ok).length;
console.log(`\n${results.length - failed}/${results.length} U101 ask-once scenarios passed`);
process.exit(failed ? 1 : 0);
