// DP04.20: option C containment of malformed responses and view crashes, over the DP04.8 helper
// (tests/live-failure-injection.mjs). Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/dp04-20-containment-chromium.mjs        (synthetic data only, 1440 and 390)
// Every live read option C makes is answered with a 200 whose body breaks its schema, a non-JSON body, or a truncated one:
//   - its view names the unknown in Korean, and a retry there reads it again once the gateway heals;
//   - nothing partial is shown as complete (e.g. no "할 일은 없어요" while the drafts are unreadable);
//   - no raw body, key or tenant id reaches the page, nothing throws, and the shell still moves between views.
// Reads sent only when the student acts (lectures, recordings status, a rating, an assignment draft) get the same
// three bodies: the failure is named where the student asked, with a retry that sends it again.
// A view that throws while it renders shows its own honest state with 다시 그리기, every other view keeps working, and
// the console carries one named line for it, never the raw error or a line per model change.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LONG_TITLE } from "../apps/web/scripts/check-scenarios.mjs";
import { LEAK_SENTINEL, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dp04-20-containment.invalid";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null; // e.g. ONLY=throws runs the render-exception cases
const check = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return;
  try { await fn(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};

/** The three malformed answers. `invalid` goes through the helper's 200 switch; the byte-level two through a later route. */
const BODIES = {
  invalid: { json: () => ({ unexpected: LEAK_SENTINEL, courses: "x", items: 7, drafts: { a: 1 }, tasks: null, status: 42 }) },
  nonjson: { contentType: "text/html", body: `<html><body>Bad gateway ${LEAK_SENTINEL}</body></html>` },
  truncated: { contentType: "application/json", body: `{"courses":[{"name":"${LEAK_SENTINEL}` },
};
/** One row per load-time read: the view where it surfaces, the honest copy it must show there, and what must not be
 *  claimed while it is unknown. `away` is a view the shell must still reach intact (its own read answered normally); never
 *  the board, whose 수집함 is folded away at 390. `within` scopes the retry to the read's own section when the view has
 *  several (설정 holds the account panel's 다시 확인 too). */
const READS = [
  { path: "/api/student/overview", view: "courses", named: /시간표를 읽지 못했어요/, forbid: /응답하지 않아요|응답 없음/, away: ["today", /새 소식 3건/] },
  { path: "/api/student/connection", view: "settings", named: /연결 상태를 확인하지 못했어요/, forbid: /응답하지 않아|응답 없음/, away: ["notes", /노트 만들기/] },
  { path: "/api/student/inbox", view: "today", named: /새 항목 모름/, away: ["settings", /US\$0\.42/] },
  { path: "/api/student/tasks", view: "board", named: /에이전트 제안 기록을 읽지 못했어요/, away: ["today", /새 소식 3건/] },
  { path: "/api/student/usage", view: "settings", named: /사용량을 확인할 수 없어요/, away: ["today", /새 소식 3건/] },
  { path: "/api/student/calendar", view: "calendar", named: /적용된 일정을 읽을 수 없어요/, away: ["today", /새 소식 3건/] },
  { path: "/api/student/course-notices", view: "calendar", named: /날짜 후보를 읽지 못했어요/, away: ["settings", /US\$0\.42/] },
  { path: "/api/student/study-drafts", view: "today", named: /복습 노트 초안을 지금 확인할 수 없어요/, forbid: /할 일은 없어요/, away: ["today", /새 소식 3건/] },
  { path: "/api/student/workspace-proof", view: "settings", named: /Google 연결 상태를 확인할 수 없어요/, within: ".set-ws", away: ["today", /새 소식 3건/] },
];
/** A healthy Google status (the full scenario has none): no grant yet, so every operation is honestly not connected. */
const WORKSPACE = { status: "ok", operations: ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"]
  .map(operation => ({ operation, status: "missing", reason: "not_connected", recordedAt: null, remoteId: null })) };
/** Healthy answers the full scenario lacks, so a healed read has something true to show. */
const HEALTHY = { "/api/student/workspace-proof": WORKSPACE, "/api/student/lectures": { status: "ready", lectures: [], cursor: null },
  "/api/student/recordings/status": { available: true, tenantId: "app:test" }, "/api/student/feedback": { result: "stored" } };
const healthy = (method, path) => HEALTHY[path] ? [200, HEALTHY[path]] : undefined;
/** Reads made only when the student acts: where, the act that sends it, the honest copy, and the retry that sends it again
 *  (`heals`: the retry is pressed after healing and the copy must go; otherwise it must at least be offered). */
const ACTIONS = [
  { path: "/api/student/lectures", hash: "courses", named: /강의 자료를 불러오지 못했어요/, retry: /^재시도$/, heals: true,
    scope: async page => { const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
      await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ index: 1 }); return panel; },
    act: panel => panel.getByRole("button", { name: "강의 조회", exact: true }).click() },
  { path: "/api/student/recordings/status", hash: "settings", named: /녹음 및 전사 연결을 사용할 수 없습니다/, retry: /^마이크 녹음 준비$/, heals: true,
    scope: page => page.locator("[data-live-recording]"), act: live => live.getByRole("button", { name: "마이크 녹음 준비" }).click() },
  { path: "/api/student/feedback", hash: "notes/study", named: /지금은 보낼 수 없어요/, retry: /^보내기$/, heals: true,
    // the full scenario's drafts carry no run, so only the rating list (requestId "rating-…") gets one rateable draft
    answer: (method, path, body) => path === "/api/student/study-drafts" && String(body?.requestId).startsWith("rating-")
      ? [200, { drafts: [{ title: "테스트 평가 초안", runId: "test-run-rating-1" }], cursor: null }] : healthy(method, path),
    scope: page => page.getByRole("region", { name: /결과 평가$/ }).first(),
    act: async card => { await card.getByRole("button", { name: "도움이 됐어요" }).click(); await card.getByRole("button", { name: "보내기" }).click(); } },
  { path: "/api/student/assignment-drafts", hash: "today", named: /초안을 확인할 수 없어요/, retry: /초안 만들기|다시/, heals: false,
    scope: async page => { await page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: LONG_TITLE })
      .getByRole("button", { name: "본문 열기", exact: true }).click();
      return page.getByRole("dialog", { name: "원문 보기", exact: true }).getByRole("region", { name: "과제 초안" }); },
    act: section => section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click() },
];
const RETRY = /다시 (확인|읽기|불러오기|시도)|새로고침|재시도/;
const viewText = (page, view) => page.locator(`#v-${view}`).innerText();

/** A fresh page whose `path` answers `kind`; console errors other than resource loads, and page errors, are collected. */
async function open(width, { path, kind, answer, init } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const net = await mountLiveApp(context, { html, origin, answer: answer ?? healthy });
  let broken = Boolean(path);
  if (path && kind === "invalid") net.fail([path], "empty", BODIES.invalid.json);
  if (path && kind !== "invalid") await context.route(url => url.pathname === path, route => broken
    ? route.fulfill({ status: 200, contentType: BODIES[kind].contentType, body: BODIES[kind].body }) : route.fallback());
  if (init) await context.addInitScript(init);
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  const errors = [];
  page.on("console", m => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  const heal = () => { broken = false; net.heal(); };
  return { context, net, page, errors, heal };
}
const go = async (page, view) => { await page.evaluate(v => { location.hash = v; }, view); await page.locator(`#v-${view}.on`).waitFor(); };

try {
  for (const width of [1440, 390]) {
    for (const read of READS) for (const kind of Object.keys(BODIES)) {
      await check(`${width} ${read.path} ${kind}: named in ${read.view}, retry heals it, nothing leaks or throws, shell intact`, async () => {
        const { context, page, errors, heal } = await open(width, { path: read.path, kind });
        try {
          await page.goto(origin + "/?onboarding=0#" + read.view);
          await page.locator(`#v-${read.view}`).getByText(read.named).first().waitFor();
          const text = await viewText(page, read.view);
          if (read.forbid) assert.doesNotMatch(text, read.forbid, "nothing claimed while the read is unknown");
          const [away, intact] = read.away;
          await go(page, away);
          await page.locator(`#v-${away}`).getByText(intact).filter({ visible: true }).first().waitFor();
          assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, "no raw body, key or tenant id");
          assert.deepEqual(errors, [], "nothing thrown and no console error for a malformed answer");
          await go(page, read.view);
          heal();
          const retry = page.locator(`#v-${read.view} ${read.within ?? ""}`.trim()).getByRole("button", { name: RETRY });
          assert.ok(await retry.count() > 0, "the view offers a retry for this read");
          await retry.first().click();
          await page.waitForFunction(([v, src]) => !new RegExp(src).test(document.querySelector("#v-" + v)?.innerText ?? ""),
            [read.view, read.named.source]);
        } finally { await context.close(); }
      });
    }

    for (const a of ACTIONS) for (const kind of Object.keys(BODIES)) {
      await check(`${width} ${a.path} ${kind}: named where the student asked, retry offered${a.heals ? " and heals it" : ""}, nothing leaks or throws`, async () => {
        const { context, page, errors, heal } = await open(width, { path: a.path, kind, answer: a.answer });
        try {
          await page.goto(origin + "/?onboarding=0#" + a.hash);
          const scope = await a.scope(page);
          await a.act(scope);
          await scope.getByText(a.named).first().waitFor();
          assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, "no raw body, key or tenant id");
          assert.deepEqual(errors, [], "nothing thrown and no console error for a malformed answer");
          const retry = scope.getByRole("button", { name: a.retry });
          assert.ok(await retry.first().isEnabled(), "a retry is offered");
          if (!a.heals) return;
          heal();
          await retry.first().click();
          await assert.doesNotReject(scope.getByText(a.named).first().waitFor({ state: "detached" }), "the retry reads it again");
        } finally { await context.close(); }
      });
    }

    // A render exception: every innerHTML write inside the calendar view throws (message carries the sentinel) until cleared.
    const CRASH = `(() => {
      window.__crashView = "calendar";
      const d = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
      Object.defineProperty(Element.prototype, "innerHTML", { configurable: true, get: d.get, set(v) {
        const host = this.closest && this.closest(".view");
        if (window.__crashView && host && host.dataset.view === window.__crashView) throw new Error("render bug ${LEAK_SENTINEL}");
        d.set.call(this, v);
      } });
    })()`;
    await check(`${width} calendar throws while rendering: contained with 다시 그리기, other views work, one named console line`, async () => {
      const { context, page, errors } = await open(width, { init: CRASH });
      try {
        await page.goto(origin + "/?onboarding=0#calendar");
        const cal = page.locator("#v-calendar");
        await cal.getByText("이 화면을 그리지 못했어요").waitFor();
        assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, "no raw error on the page");
        for (const [view, intact] of [["today", /새 소식 3건/], ["courses", /테스트 과목/], ["settings", /US\$0\.42/]]) {
          await go(page, view);
          await page.locator(`#v-${view}`).getByText(intact).first().waitFor();
        }
        await go(page, "calendar");
        await page.waitForTimeout(1500); // model changes keep arriving (clock, reads); none may add a line
        assert.equal(errors.length, 1, "one console line, not one per change: " + JSON.stringify(errors.slice(0, 3)));
        assert.match(errors[0], /^option C: calendar view failed to render/);
        assert.equal(leaked(errors[0]), false, "the line names the view, not the raw error");
        await page.evaluate(() => { window.__crashView = null; });
        await cal.getByRole("button", { name: "다시 그리기" }).click();
        await cal.getByText("적용된 일정").first().waitFor();
        assert.equal(await cal.getByText("이 화면을 그리지 못했어요").count(), 0);
      } finally { await context.close(); }
    });
  }
} finally { await browser.close(); }

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
