import assert from "node:assert/strict";
import test from "node:test";
import type { EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { StudyPageDraftData, StudyUnit } from "../packages/contracts/src/study.js";
import { renderReportDeck, validateReportDeck } from "../packages/core/src/slide-deck.js";
import { SK03_PROFILE_PIN } from "../packages/core/src/slide-profile.js";
import { deckFromStudyPage, NoCitedStudyText } from "../packages/core/src/study-deck.js";
import filedTokens from "../docs/design/sk03-design/tokens.json" with { type: "json" };

// SK03.14 — a deterministic outline of a student's study page into a minimal-report deck. Synthetic course content.
const ev = (artifactId: string, page: number): EvidenceRef => ({ tenantId: "tenant-a", artifactId, revisionId: "r1", anchor: { kind: "page", page } });
const unit = (unitId: string, over: Partial<StudyUnit> = {}): StudyUnit => ({ unitId, header: `단원 ${unitId}`, cue: "", summary: "근거 없는 요약 문장",
  readCheck: { prompt: "" }, selfTest: [], markers: [], sourceRefs: [], checkpoints: [], body: [], ...over });
const page = (units: readonly StudyUnit[]): StudyPageDraftData => ({ courseKey: "2099-1/SYN-101/01", weekKey: "w08", title: "그래프 탐색",
  overview: "개요", units, sourceMap: [], integrity: { chunks: { expected: 0, actual: 0 }, selfTest: { expected: 0, actual: 0 },
    checkpoints: { expected: 0, actual: 0 }, violations: [], rendering: { status: "not-verified", note: "" } },
  generation: { model: "synthetic", calls: [], accountedUSD: 0 } });
const titles = { "notes/lec8": "8주차 강의 노트", "slides/lec8": "8주차 슬라이드" };
const outline = (p: StudyPageDraftData) => deckFromStudyPage(p, { profile: SK03_PROFILE_PIN, course: "자료구조", sourceTitles: titles });

const cited = page([
  unit("u1", { checkpoints: [{ text: "BFS는 큐를 쓴다.", evidence: ev("notes/lec8", 3) }],
    body: [{ kind: "quote", text: "가까운 층부터 방문한다.", locator: "p. 4", evidence: ev("slides/lec8", 4) },
      { kind: "generated-interpretation", text: "모델이 쓴 해석", locator: "p. 4", evidence: ev("slides/lec8", 4) }] }),
  unit("u2"),
  unit("u3", { body: [{ kind: "body", text: "DFS는 스택을 쓴다.", locator: "p. 5", evidence: ev("notes/lec8", 5) }] }),
]);

test("bullets come only from evidence-backed text and keep their sources; the cover names title, course and week", () => {
  const deck = outline(cited);
  validateReportDeck(deck);
  const cover = deck.slides[0]!;
  assert.equal(cover.type, "cover");
  assert.deepEqual(cover.type === "cover" && [cover.title, cover.kicker, cover.subtitle], ["그래프 탐색", "자료구조", "w08"]);
  const content = deck.slides.filter(s => s.type === "content");
  assert.deepEqual(content.map(s => s.type === "content" && s.title), ["단원 u1", "단원 u3"], "the uncited unit gives no slide");
  const bullets = content.flatMap(s => s.type === "content" ? s.bullets : []);
  assert.deepEqual(bullets.map(b => b.text), ["BFS는 큐를 쓴다.", "가까운 층부터 방문한다.", "DFS는 스택을 쓴다."]);
  assert.ok(!JSON.stringify(deck).includes("모델이 쓴 해석"), "generated interpretation is not presented as a cited bullet");
  assert.ok(!JSON.stringify(deck).includes("근거 없는 요약 문장"), "uncited summary text is dropped");
  const source = (key: string) => deck.sources.find(s => s.key === key)!;
  assert.deepEqual(bullets.map(b => b.sources.map(k => [source(k).title, source(k).locator])),
    [[["8주차 강의 노트", "p. 3"]], [["8주차 슬라이드", "p. 4"]], [["8주차 강의 노트", "p. 5"]]]);
  const closing = deck.slides.filter(s => s.type === "closing").flatMap(s => s.type === "closing" ? s.sources : []);
  assert.deepEqual(closing, deck.sources.map(s => s.key), "the closing slide lists every source");
});

test("a unit's bullets split across slides within the template limit, and sources across closing slides", () => {
  const many = page([unit("u1", { checkpoints: Array.from({ length: 13 }, (_, i) => ({ text: `요점 ${i}`, evidence: ev("notes/lec8", i + 1) })) })]);
  const deck = outline(many);
  validateReportDeck(deck);
  const content = deck.slides.filter(s => s.type === "content");
  assert.deepEqual(content.map(s => s.type === "content" ? s.bullets.length : 0), [6, 6, 1]);
  assert.deepEqual(content.map(s => s.type === "content" && s.title), ["단원 u1 (1/3)", "단원 u1 (2/3)", "단원 u1 (3/3)"]);
  assert.deepEqual(deck.slides.filter(s => s.type === "closing").map(s => s.type === "closing" ? s.sources.length : 0), [8, 5]);
});

test("the outline is byte-stable and renders with the filed tokens", () => {
  assert.equal(JSON.stringify(outline(cited)), JSON.stringify(outline(structuredClone(cited))));
  const html = renderReportDeck(outline(cited), filedTokens);
  assert.ok(html.includes("BFS는 큐를 쓴다.") && html.includes("8주차 강의 노트"));
  assert.equal(html, renderReportDeck(outline(cited), filedTokens));
});

test("a page with no cited text is refused, never filled with invented bullets", () => {
  assert.throws(() => outline(page([unit("u1"), unit("u2", { body: [{ kind: "generated-interpretation", text: "해석", locator: "", evidence: ev("notes/lec8", 1) }] })])),
    NoCitedStudyText);
  assert.throws(() => deckFromStudyPage(cited, { profile: SK03_PROFILE_PIN, course: "자료구조", sourceTitles: {} }), /no title/);
});
