import assert from "node:assert/strict";
import test from "node:test";
import { TYPO_REVIEW_NOTES, UNRESOLVED_LOCATOR, alignmentReview, sectionWords, textbookLocator } from "../apps/web/src/live/alignment-review.js";
import { mappingRunSchema } from "../packages/contracts/src/offline-mapping-wire.js";
import { alignmentFixture } from "./alignment-review-fixture.js";

const tenantId = "tenant-a";
const recording = { tenantId, artifactId: "recordings/owner/abc", revisionId: "abc" };
const transcript = { tenantId, artifactId: "transcript", revisionId: "t1" };

test("U48 red: a suggested STT edit is never shown as the original speech", async () => {
  const run = await alignmentFixture(tenantId, recording, transcript), view = alignmentReview(run);
  const span = view.spans[1]!;
  assert.deepEqual(span.sttCorrections.map(p => [p.heard, p.suggested]), [["연산음", "연산은"]]);
  assert.equal(span.speech, "push 연산음 원소를 맨 위에 넣는다");
  for (const [i, s] of view.spans.entries()) assert.equal(s.speech, run.results[i]!.lecturerSpeech);
});

test("U48 red: a suspected textbook typo is never applied to the material text", async () => {
  const run = await alignmentFixture(tenantId, recording, transcript), view = alignmentReview(run);
  const span = view.spans[0]!;
  assert.deepEqual(span.textbookTypos.map(p => [p.quote, p.suggested, p.where]), [["후입선출", "후입 선출", "교재 p.141 · 1번째 단락"]]);
  assert.equal(span.material, "스택은 후입선출 구조이다.");
  assert.equal(span.material, run.results[0]!.materialText);
});

test("U48 green: each span has one primary anchor with alternatives, or is shown unresolved with its candidates", async () => {
  const run = await alignmentFixture(tenantId, recording, transcript), view = alignmentReview(run);
  assert.deepEqual(view.spans.map(s => s.state), ["mapped", "mapped", "unresolved", "mapped", "unresolved"]);
  assert.deepEqual(view.counts, { mapped: 3, unresolved: 2, sttCorrections: 1, textbookTypos: 1 });
  assert.deepEqual(view.spans.map(s => s.locator), ["교재 p.141 · 3판", "교재 p.142 · 3판", UNRESOLVED_LOCATOR, "교재 p.141 · 3판", UNRESOLVED_LOCATOR]);
  const ambiguous = view.spans[4]!;
  assert.equal(ambiguous.primary, null);
  assert.equal(ambiguous.material, null);
  assert.equal(ambiguous.unresolved, "후보가 비슷해서 하나로 정하지 않았어요.");
  // Every candidate stays inspectable, best first, exactly as U47 kept it.
  assert.deepEqual(ambiguous.alternatives.map(a => a.anchorId), run.results[4]!.candidates.map(c => c.anchorId));
  assert.ok(ambiguous.alternatives.some(a => a.locator === "교재 p.1 · 2026 유인물"));
  assert.ok(ambiguous.alternatives.some(a => a.locator === "교재 p.144 · 3판"));
  assert.equal(view.spans[2]!.unresolved, "맞는 자료 구간을 찾지 못했어요.");
  assert.equal(view.spans[3]!.repeatOfSegment, 0);
  assert.equal(view.spans[0]!.time, "12:15–12:45");
  for (const s of view.spans) assert.ok(!s.alternatives.some(a => a.anchorId === s.primary?.anchorId));
  assert.deepEqual(view.recording, recording);
});

test("U48: the textbook locator names page and edition, or the block when the parser had no pages", () => {
  assert.equal(textbookLocator({ edition: "3판", page: 142, blockIndex: 4 }), "교재 p.142 · 3판");
  assert.equal(textbookLocator({ edition: "3판", page: null, blockIndex: 4 }), "교재 3판 · 5번째 단락");
  assert.equal(textbookLocator(null), UNRESOLVED_LOCATOR);
});

test("U46.2: the locator names the section from the material's own heading and cites the heading's page", () => {
  const section = { heading: "3장 스택", page: 140, anchorId: "h" };
  assert.equal(textbookLocator({ edition: "3판", page: 142, blockIndex: 4, section }), "교재 p.142 · 3판 · 단원 「3장 스택」 p.140");
  assert.equal(textbookLocator({ edition: "3판", page: null, blockIndex: 4, section: { ...section, page: null } }),
    "교재 3판 · 5번째 단락 · 단원 「3장 스택」");
  // No heading in the material: the page only, nothing about a section.
  assert.equal(textbookLocator({ edition: "3판", page: 142, blockIndex: 4, section: null }), "교재 p.142 · 3판");
  assert.equal(sectionWords(null), null);
  assert.equal(sectionWords({ heading: "4장 큐", page: 5 }), "단원 「4장 큐」 p.5");
});

test("U48: the wire check accepts a real mapping run and refuses a mapped span without its material", async () => {
  const run = await alignmentFixture(tenantId, recording, transcript);
  assert.equal(mappingRunSchema.safeParse(JSON.parse(JSON.stringify(run))).success, true);
  const broken = { ...run, results: run.results.map((r, i) => i === 0 ? { ...r, materialText: null } : r) };
  assert.equal(mappingRunSchema.safeParse(broken).success, false);
});

test("U46.2: the review's span locator carries the section of a material with headings and none for one without", async () => {
  const review = alignmentReview(await alignmentFixture(tenantId, recording, transcript, { sections: true }));
  assert.deepEqual(review.spans.map(s => s.locator), ["교재 p.141 · 3판 · 단원 「3장 스택」 p.140",
    "교재 p.142 · 3판 · 단원 「3장 스택」 p.140", UNRESOLVED_LOCATOR, "교재 p.141 · 3판 · 단원 「3장 스택」 p.140", UNRESOLVED_LOCATOR]);
  const ambiguous = review.spans[4]!.alternatives.map(a => a.locator);
  assert.ok(ambiguous.includes("교재 p.144 · 3판 · 단원 「4장 큐」 p.143") && ambiguous.includes("교재 p.1 · 2026 유인물"));
  assert.deepEqual(alignmentReview(await alignmentFixture(tenantId, recording, transcript)).spans[0]!.locator, "교재 p.141 · 3판");
});

test("U48.2: the review explains in one line why it shows no suspected typos, and never says no-key to a student with a key", async () => {
  const note = async (typoReview?: "checked" | "no-student-key" | "not-enabled" | "budget-wait" | "failed") =>
    alignmentReview(await alignmentFixture(tenantId, recording, transcript, { typoReview })).typoNote;
  assert.equal(await note("checked"), null);
  assert.equal(await note("no-student-key"), TYPO_REVIEW_NOTES["no-student-key"]);
  assert.match(TYPO_REVIEW_NOTES["no-student-key"], /내 게이트웨이 키/);
  assert.equal(await note("not-enabled"), TYPO_REVIEW_NOTES["not-enabled"]);
  assert.doesNotMatch(TYPO_REVIEW_NOTES["not-enabled"], /키/, "the not-enabled line never asks a student to connect a key");
  assert.equal(await note("failed"), TYPO_REVIEW_NOTES.failed);
  // U48.4: a cap refusal says it waits for a later day, and never asks for a key the student already has.
  assert.equal(await note("budget-wait"), TYPO_REVIEW_NOTES["budget-wait"]);
  assert.match(TYPO_REVIEW_NOTES["budget-wait"], /오늘|내일|다음/);
  assert.doesNotMatch(TYPO_REVIEW_NOTES["budget-wait"], /키를 연결/);
  const legacy = await alignmentFixture(tenantId, recording, transcript, { typoReview: "not-enabled" });
  delete (legacy as { typoReview?: unknown }).typoReview;
  assert.equal(alignmentReview(legacy).typoNote, TYPO_REVIEW_NOTES["not-enabled"], "a run stored before U48.2 reads as not enabled");
  assert.equal(new Set(Object.values(TYPO_REVIEW_NOTES)).size, 4);
});
