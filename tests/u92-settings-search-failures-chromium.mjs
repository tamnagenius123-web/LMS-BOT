// U92: 설정 · 내 기억 · 노트북's search, 색인 준비, page change and cited answer name what happened when the request fails in
// transit, with the same sentences as the ⌘K palette (offline: 오프라인이에요…, timeout: 응답이 늦어…), and a query of only
// spaces says to type one instead of clearing the results silently. 1440 and 390, synthetic routes only, no model call.
// "offline" is a dropped connection at the network boundary; "timeout" is the client's own AbortSignal.timeout firing.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/u92-settings-search-failures-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u92-settings-search.invalid", NOTEBOOK = "test-notebook-1", REVISION = "test-rev-1";
const source = id => ({ artifactId: `raw-item/test-course/${id}`, revisionId: `test-r-${id}` });
const ref = id => ({ tenantId: "test-tenant", ...source(id), anchor: { kind: "span", start: 0, end: 14 } });
const BODY = "중간고사 범위는 3주차부터 7주차까지입니다.";
const OFFLINE = "오프라인이에요. 인터넷에 연결되면 다시 시도해 주세요.";
const SAID = {
  search: { offline: OFFLINE, timeout: "응답이 늦어 검색을 멈췄어요. 다시 시도해 주세요." },
  prepare: { offline: OFFLINE, timeout: "응답이 늦어 색인 준비를 멈췄어요. 다시 시도해 주세요." },
  answer: { offline: OFFLINE, timeout: "응답이 늦어 기다리기를 멈췄어요. 답변은 아직 만들어지고 있을 수 있어요 · 다시 누르면 같은 요청의 결과를 확인해요 (추가 비용 없음)." }, // U101
};
let searches = 0;
function answer(method, path, body) {
  if (path === "/api/student/notebooks") {
    if (body?.action === "read") return [200, { sourceSet: { notebookId: NOTEBOOK, revisionId: REVISION, sources: [source("n1")] } }];
    if (body?.action === "list-sources") return [200, { sources: [{ ...source("n1"), title: "[공지] 중간고사" }], cursor: null }];
    if (body?.action === "list-notebooks") return [200, { notebooks: [NOTEBOOK], cursor: null }];
    if (body?.action === "list-notes") return [200, { noteIds: [], cursor: null }];
    if (body?.action === "ask") return [200, { status: "passages_only", reason: "no_route", passages: [{ evidence: ref("n1"), quote: BODY.slice(0, 14), stale: false }] }];
  }
  if (path === "/api/student/course-search") {
    if (body?.action === "prepare") return [200, { state: "ready" }];
    searches++;
    return [200, { mode: "lexical", matches: [{ ref: ref("n1"), title: "[공지] 중간고사", excerpt: BODY }], pagination: { page: body?.page ?? 0, pageCount: 2 } }];
  }
  return undefined;
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const failures = [];
const check = (name, ok, detail = "") => { if (!ok) { failures.push(name); console.log(`FAIL ${name}${detail ? "  — " + detail : ""}`); } };
let total = 0;
try {
  for (const width of [1440, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });
    const net = await mountLiveApp(ctx, { html, origin, answer });
    // The client's own AbortSignal.timeout (12 s search, 60 s answer) rejects fetch with a TimeoutError; this stands in for it
    // on one path at a time, so the case runs in under a second. One real hang past the 12 s search timeout runs below.
    await ctx.addInitScript(() => {
      const real = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
        return window.__timeOut === path ? Promise.reject(new DOMException("signal timed out", "TimeoutError")) : real(input, init);
      };
    });
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    const fail = (path, mode) => mode === "offline" ? net.fail([path], "offline") : p.evaluate(x => { window.__timeOut = x; }, path);
    const heal = () => { net.heal(); return p.evaluate(() => { window.__timeOut = null; }); };
    const errors = []; p.on("pageerror", e => errors.push(String(e)));
    await p.goto(`${origin}/?onboarding=0#settings`); await p.waitForTimeout(800);
    await p.getByText("노트북 자료 선택").first().click();
    await p.getByLabel("노트북 ID").fill(NOTEBOOK);
    await p.getByRole("button", { name: "노트북 열기" }).click(); await p.waitForTimeout(400);
    const panel = p.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" });
    const said = async () => (await panel.getByRole("status").allInnerTexts()).map(t => t.trim()).filter(Boolean).join(" | ");
    const search = async () => { await panel.getByRole("button", { name: "검색", exact: true }).click(); await p.waitForTimeout(500); };
    const is = (name, ok, detail) => { total++; check(`${name}-${width}`, ok, detail); };

    // search: offline and timeout each say what happened; after healing the same press works
    await panel.getByLabel("공지·과제 검색").fill("범위");
    for (const mode of ["offline", "timeout"]) {
      await fail("/api/student/course-search", mode); await search();
      const s = await said(); is(`search-${mode}`, s.includes(SAID.search[mode]), s);
      await heal();
    }
    await search(); is("search-healed", /단어 검색 결과 1건/.test(await said()), await said());

    // page change (다음 결과): the same sentences
    for (const mode of ["offline", "timeout"]) {
      await search();
      await fail("/api/student/course-search", mode);
      await panel.getByRole("button", { name: "다음 결과" }).click(); await p.waitForTimeout(500);
      const s = await said(); is(`page-${mode}`, s.includes(SAID.search[mode]), s);
      await heal();
    }

    // cited answer: offline and timeout name what happened (never only 가져오지 못했어요)
    for (const mode of ["offline", "timeout"]) {
      await search();
      await fail("/api/student/notebooks", mode);
      await panel.getByRole("button", { name: "이 결과로 답변 생성" }).click(); await p.waitForTimeout(500);
      const s = await said(); is(`answer-${mode}`, s.includes(SAID.answer[mode]), s);
      await heal();
    }

    // 색인 준비 (semantic opt-in): offline and timeout
    await panel.getByLabel("의미 검색 사용").check();
    for (const mode of ["offline", "timeout"]) {
      await fail("/api/student/course-search", mode);
      await panel.getByRole("button", { name: "선택 자료 색인 준비" }).click(); await p.waitForTimeout(500);
      const s = await said(); is(`prepare-${mode}`, s.includes(SAID.prepare[mode]), s);
      await heal();
    }
    await panel.getByLabel("의미 검색 사용").uncheck();

    // a query of only spaces: no request, and the status says to type one (the results are not cleared silently)
    await search();
    const before = searches;
    await panel.getByLabel("공지·과제 검색").fill("   ");
    await search();
    const s = await said();
    is("spaces-only-says", s.includes("검색어를 입력해 주세요."), s);
    is("spaces-only-no-request", searches === before, `${searches - before} requests`);
    if (width === 390) {
      // the real path: the search never answers, and the client's own 12 s timeout ends it with the timeout sentence
      await panel.getByLabel("공지·과제 검색").fill("범위");
      net.fail(["/api/student/course-search"], "hang");
      await panel.getByRole("button", { name: "검색", exact: true }).click();
      await panel.getByText(SAID.search.timeout).waitFor({ timeout: 15_000 }).catch(() => {});
      const s = await said(); is("search-real-hang", s.includes(SAID.search.timeout), s);
      net.heal();
    }
    is("no-page-errors", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
} finally { await browser.close(); }
console.log(`${total - failures.length}/${total} 설정 search failure checks passed`);
assert.equal(failures.length, 0);
