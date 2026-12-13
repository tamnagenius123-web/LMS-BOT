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
    checkpoints: [{ text: "교재 범위 표시", evidence: { ...NOTICE, artifactId: NOTICE.artifactId, anchor: { kind: "page", page: 4 } } }],
    // U51.2: one marker of each F5-R4 kind; 중간고사 is not in the body, so it is listed as unplaced
    markers: [
      { kind: "exam-point", text: "기말고사는", evidence: { ...NOTICE, anchor: { kind: "body" } } },
      { kind: "evidence", text: "12월 셋째 주", evidence: { ...NOTICE, anchor: at(NOTICE_TEXT.indexOf("12월 셋째 주"), "12월 셋째 주") } },
      { kind: "keyword", text: "3장", evidence: { ...TALK, anchor: { kind: "time", startSeconds: 61, endSeconds: 70 } } },
      { kind: "emphasis", text: "제일 중요해요", evidence: { ...TALK, anchor: { kind: "time", startSeconds: 61, endSeconds: 70 } } },
      { kind: "core-sentence", text: "주차별로 나눠", evidence: { ...NOTICE, anchor: { kind: "body" } } },
      { kind: "memorization", text: "중간고사", evidence: { ...NOTICE, anchor: { kind: "body" } } },
    ] }] };
const LABELS = { "core-sentence": "핵심 문장", memorization: "암기 어휘", evidence: "근거·예시", emphasis: "교수 강조", keyword: "대표 키워드", "exam-point": "시험 포인트" };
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
/** Marked spans whose text is under 4.5:1 against the colour behind it (their own highlighter, else the nearest painted
 *  ancestor); "" when every mark reads. */
const lowContrastMarks = () => {
  const rgb = c => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.9) return c; } return [255, 255, 255]; };
  return [...document.querySelectorAll("[data-study-marker], .lms-mk-margin")].filter(e => e.checkVisibility()).map(e => {
    const fg = rgb(getComputedStyle(e).color), bg = bgOf(e), [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    return ratio < 4.5 ? `${e.dataset.markerKind}:${ratio.toFixed(2)}` : "";
  }).filter(Boolean).join(" ");
};
/** The open source region once its read has answered (it says 원문을 불러오고 있어요… until then). */
const settledSource = async page => {
  await page.waitForFunction(() => { const r = document.querySelector("[data-study-source]"); return r && !/불러오고 있어요/.test(r.textContent); },
    undefined, { timeout: 4000 }).catch(() => {});
  return page.locator("[data-study-source]").innerText().catch(() => "");
};
const browser = await chromium.launch({ headless: true });
try {
  for (const [width, theme] of [[1440, "light"], [390, "light"], [1440, "dark"]]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    await mountLiveApp(context, { html, origin, answer });
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(4000);
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${origin}/?onboarding=0&theme=${theme}#notes/study`);
    const study = page.locator(".lms-study-drafts");
    await page.waitForFunction(() => document.querySelector(".lms-study-drafts")?.textContent?.includes("기말 안내"), undefined, { timeout: 12000 }).catch(() => {});
    const text = await study.innerText().catch(() => "");
    const n = `${width}${theme === "dark" ? " dark" : ""}`;
    record(`${n} unit: cue, summary and read check are shown`,
      text.includes("기말 날짜와 범위를 먼저 확인해요") && text.includes("기말 날짜를 말할 수 있나요?") && text.includes("기말은 12월 셋째 주 화요일, 범위는 3~5장"), text.slice(0, 300));
    record(`${n} unit: every body block is shown with who said it`, ["인용 · 교수 발언 그대로", "교수 해석 · 원문 그대로", "생성된 해설", "생성된 해설 · 근거 없음", "본문 정리"]
      .every(label => text.includes(label)) && text.includes("화요일입니다") && text.includes("3~5장을"));
    // the block without evidence is never dressed as a quote, and offers no 원문
    const bare = study.locator("[data-study-block]").filter({ hasText: "근거 없는 문장" });
    record(`${n} unit: a block without evidence is generated, not a quote, and has no 원문`,
      (await bare.getAttribute("data-study-kind").catch(() => null)) === "generated-interpretation" && (await bare.getByRole("button").count()) === 0);
    // the quote opens its 원문 with the cited span marked; focus moves in, and closing returns it to the opener
    const opener = study.locator("[data-study-block]").filter({ hasText: "화요일입니다" }).getByRole("button", { name: /원문/ });
    await opener.click().catch(() => {});
    const region = study.getByRole("region", { name: /원문/ });
    await settledSource(page);
    const marked = await region.locator("mark").first().innerText().catch(() => "");
    record(`${n} 원문: the quote's source opens with the cited span marked`, marked === QUOTE && (await region.innerText()).includes("기말고사 안내"), marked);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/study-unit-${width}-${theme}.png`, fullPage: true });
    record(`${n} 원문: focus moves into the source`, await page.evaluate(() => !!document.activeElement?.closest("[data-study-source]")));
    await region.getByRole("button", { name: /원문 닫기/ }).click().catch(() => {});
    record(`${n} 원문: closing returns focus to its opener`, await opener.evaluate(e => e === document.activeElement).catch(() => false), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
    // the professor's interpretation opens the transcript at its time
    await study.locator("[data-study-block]").filter({ hasText: "제일 중요해요" }).getByRole("button", { name: /원문/ }).click().catch(() => {});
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
    // U51.2: every marker kind shows with its own words beside it, a legend says what each means, nothing guessed
    for (const [kind, label] of Object.entries(LABELS)) {
      if (kind === "memorization") continue;
      const said = await study.locator(`[data-study-block] [data-study-marker][data-marker-kind="${kind}"]`).evaluateAll(els =>
        els.map(e => e.nextElementSibling?.matches("[data-marker-label]") ? e.nextElementSibling.textContent : null));
      record(`${n} marker ${kind}: placed in the body with its label for assistive technology`, said.length === 1 && said[0]?.includes(label), JSON.stringify(said));
    }
    const legend = await study.locator("[data-study-legend]").innerText().catch(() => "");
    record(`${n} marker: a visible legend names every kind on the page`, Object.values(LABELS).every(l => legend.includes(l)), legend);
    const unplaced = await study.locator("[data-study-marker-unplaced]").innerText().catch(() => "");
    record(`${n} marker: a marker not found verbatim is listed as unplaced, never placed`, unplaced.includes("중간고사") && unplaced.includes("암기 어휘")
      && (await study.locator('[data-study-block] [data-marker-kind="memorization"]').count()) === 0, unplaced);
    record(`${n} marker: the exam point has a red star with a text label in the margin`,
      /★\s*시험 포인트/.test(await study.locator('[data-study-block] .lms-mk-margin[data-marker-kind="exam-point"]').innerText().catch(() => "")));
    await study.locator("[data-study-marker-list] summary").first().click().catch(() => {});
    await study.locator("[data-study-marker-item]").filter({ hasText: "12월 셋째 주" }).getByRole("button", { name: /원문/ }).click().catch(() => {});
    const fromMarker = await settledSource(page);
    record(`${n} marker: a marker opens its evidence like a block does`, fromMarker.includes("기말고사 안내"), fromMarker.slice(0, 120));
    record(`${n} marker: every marked span reads at 4.5:1 or better`, await page.evaluate(lowContrastMarks) === "", await page.evaluate(lowContrastMarks));
    record(`${n} no horizontal page scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    record(`${n} no raw error or key on the page`, !leaked(await page.evaluate(() => document.body.innerText)));
    record(`${n} no page errors`, errors.length === 0, errors[0]);
    await context.close();
  }
} finally { await browser.close(); }
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok · ${failed} failed`);
assert.equal(failed, 0);
