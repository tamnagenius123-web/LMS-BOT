// U51.1: option C's live 복습 노트 shows the whole study unit (cue, labelled body blocks, read check, self-test,
// checkpoints) and every block opens the 원문 it came from, at 1440 and 390. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/c-study-unit-chromium.mjs
// The study-drafts route is answered here in the gateway's own shape (tests/collection-study-drafts.test.ts proves the
// gateway sends it); everything else is DP04.6's full scenario. Synthetic data only.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://study-unit.invalid";
const NOTICE = { artifactId: "raw/test-notice-1", revisionId: "n1" }, TALK = { artifactId: "transcript/test-1", revisionId: "t1" };
const GONE = { artifactId: "raw/test-gone", revisionId: "g1" };
const NOTICE_TEXT = "테스트 공지: 기말고사는 12월 셋째 주 화요일입니다. 범위는 3장부터 5장까지예요.";
const at = (start, quote) => ({ kind: "span", start, end: start + quote.length });
const QUOTE = "기말고사는 12월 셋째 주 화요일입니다";
// a course on the student's timetable: drafts of courses not taken are not shown (DP04.29)
const COURSE = FULL_COURSES[0].id;
const draft = { draft: { artifactId: `study-page/${COURSE}/week-3`, revisionId: "d1" }, runId: "run-1",
  title: "테스트 과목 A 3주차 복습", overview: "기말 범위와 날짜", courseKey: COURSE, weekKey: "week-3", state: "draft",
  observedAt: "2026-09-15T01:00:00Z", publication: null, violations: [], sourceMap: [NOTICE, TALK, GONE],
  units: [{ unitId: "u1", header: "기말 안내", cue: "기말 날짜와 범위를 먼저 확인해요",
    body: [
      { kind: "quote", text: QUOTE, evidence: { ...NOTICE, anchor: at(NOTICE_TEXT.indexOf(QUOTE), QUOTE) } },
      { kind: "professor-interpretation", text: "3장이 제일 중요해요", evidence: { ...TALK, anchor: { kind: "time", startSeconds: 61, endSeconds: 70 } } },
      { kind: "generated-interpretation", text: "3~5장을 주차별로 나눠 보세요", evidence: { ...NOTICE, anchor: { kind: "body" } } },
      { kind: "quote", text: "근거 없는 문장", evidence: null },
      { kind: "body", text: "지워진 원문에서 온 정리", evidence: { ...GONE, anchor: { kind: "body" } } },
    ],
    summary: "기말은 12월 셋째 주 화요일, 범위는 3~5장", readCheck: "기말 날짜를 말할 수 있나요?",
    selfTest: [{ question: "기말 범위는?", answer: "3장부터 5장", evidence: { ...NOTICE, anchor: { kind: "body" } } }],
    checkpoints: [{ text: "교재 범위 표시", evidence: { ...NOTICE, artifactId: NOTICE.artifactId, anchor: { kind: "page", page: 4 } } }] }] };
const SOURCES = {
  [NOTICE.artifactId]: { kind: "notice", title: "기말고사 안내", text: NOTICE_TEXT, observedAt: "2026-09-14T09:00:00Z", segments: [] },
  [TALK.artifactId]: { kind: "transcript", title: "강의 전사", text: "안녕하세요 3장이 제일 중요해요", observedAt: "2026-09-14T09:00:00Z",
    segments: [{ startSeconds: 0, endSeconds: 5, text: "안녕하세요" }, { startSeconds: 60, endSeconds: 75, text: "3장이 제일 중요해요" }] },
};
const answer = (method, path, body) => {
  if (path !== "/api/student/study-drafts") return undefined;
  if (body?.action === "source") {
    const s = SOURCES[body.evidence?.artifactId];
    return s && body.draft?.artifactId === draft.draft.artifactId ? [200, s] : [404, { status: "not_found" }];
  }
  return [200, { drafts: [draft], cursor: null }];
};

const rows = [];
const record = (name, ok, detail = "") => { rows.push(ok); if (!ok) console.log(`FAIL ${name}${detail ? "  — " + String(detail).slice(0, 200) : ""}`); };
/** The open source region once its read has answered (it says 원문을 불러오고 있어요… until then). */
const settledSource = async page => {
  await page.waitForFunction(() => { const r = document.querySelector("[data-study-source]"); return r && !/불러오고 있어요/.test(r.textContent); },
    undefined, { timeout: 4000 }).catch(() => {});
  return page.locator("[data-study-source]").innerText().catch(() => "");
};
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    await mountLiveApp(context, { html, origin, answer });
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(4000);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${origin}/?onboarding=0#notes/study`);
    const study = page.locator(".lms-study-drafts");
    await page.waitForFunction(() => document.querySelector(".lms-study-drafts")?.textContent?.includes("기말 안내"), undefined, { timeout: 12000 }).catch(() => {});
    const text = await study.innerText().catch(() => "");
    const n = `${width}`;
    record(`${n} unit: cue, summary and read check are shown`,
      text.includes("기말 날짜와 범위를 먼저 확인해요") && text.includes("기말 날짜를 말할 수 있나요?") && text.includes("기말은 12월 셋째 주 화요일, 범위는 3~5장"), text.slice(0, 300));
    record(`${n} unit: every body block is shown with who said it`, ["인용 · 교수 발언 그대로", "교수 해석 · 원문 그대로", "생성된 해설", "생성된 해설 · 근거 없음", "본문 정리"]
      .every(label => text.includes(label)) && text.includes(QUOTE) && text.includes("3~5장을 주차별로 나눠 보세요"));
    // the block without evidence is never dressed as a quote, and offers no 원문
    const bare = study.locator("[data-study-block]").filter({ hasText: "근거 없는 문장" });
    record(`${n} unit: a block without evidence is generated, not a quote, and has no 원문`,
      (await bare.getAttribute("data-study-kind").catch(() => null)) === "generated-interpretation" && (await bare.getByRole("button").count()) === 0);
    // the quote opens its 원문 with the cited span marked; focus moves in, and closing returns it to the opener
    const opener = study.locator("[data-study-block]").filter({ hasText: QUOTE }).getByRole("button", { name: /원문/ });
    await opener.click().catch(() => {});
    const region = study.getByRole("region", { name: /원문/ });
    await settledSource(page);
    const marked = await region.locator("mark").first().innerText().catch(() => "");
    record(`${n} 원문: the quote's source opens with the cited span marked`, marked === QUOTE && (await region.innerText()).includes("기말고사 안내"), marked);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/study-unit-${width}.png`, fullPage: true });
    record(`${n} 원문: focus moves into the source`, await page.evaluate(() => !!document.activeElement?.closest("[data-study-source]")));
    await region.getByRole("button", { name: /원문 닫기/ }).click().catch(() => {});
    record(`${n} 원문: closing returns focus to its opener`, await opener.evaluate(e => e === document.activeElement).catch(() => false), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
    // the professor's interpretation opens the transcript at its time
    await study.locator("[data-study-block]").filter({ hasText: "3장이 제일 중요해요" }).getByRole("button", { name: /원문/ }).click().catch(() => {});
    const talk = await settledSource(page);
    record(`${n} 원문: a transcript block shows its cited time`, talk.includes("01:00–01:15") && talk.includes("3장이 제일 중요해요"), talk.slice(0, 200));
    // a source that can no longer be read says so, never an empty box or a raw error
    await study.locator("[data-study-block]").filter({ hasText: "지워진 원문에서 온 정리" }).getByRole("button", { name: /원문/ }).click().catch(() => {});
    const gone = await settledSource(page);
    record(`${n} 원문: an unreadable source is said honestly`, /원문을 지금 열 수 없어요/.test(gone), gone.slice(0, 160));
    // a checkpoint anchored on a textbook page names the page; self-test items link their 원문 too
    const after = await study.innerText();
    record(`${n} unit: a page anchor names 교재 p.4`, after.includes("교재 p.4"));
    record(`${n} unit: self-test and checkpoints carry 원문 links`, (await study.locator("[data-study-check] button, [data-study-quiz] button").count()) >= 1);
    record(`${n} no horizontal page scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    record(`${n} no raw error or key on the page`, !leaked(await page.evaluate(() => document.body.innerText)));
    record(`${n} no page errors`, errors.length === 0, errors[0]);
    await context.close();
  }
} finally { await browser.close(); }
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok · ${failed} failed`);
assert.equal(failed, 0);
