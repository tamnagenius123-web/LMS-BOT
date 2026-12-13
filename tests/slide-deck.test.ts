import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { deckFromSummary, renderReportDeck, validateReportDeck, MINIMAL_REPORT_REVISION, type ReportDeckSpec }
  from "../packages/core/src/slide-deck.js";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { SK03_PROFILE, SK03_PROFILE_PIN } from "../packages/core/src/slide-profile.js";
// SK03.5 (memo H1): the course-source deck comes from tests/slide-deck-fixture.ts (real SK04 summarizer, fake model).
import { courseDeck, doc } from "./slide-deck-fixture.js";

const tokens = () => compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);

test("a course-source summary becomes a minimal-report deck with cover, section, content and cited closing slides", async () => {
  const deck = await courseDeck();
  assert.equal(deck.template, "minimal-report");
  assert.equal(deck.templateRevision, MINIMAL_REPORT_REVISION);
  assert.deepEqual(deck.profile, SK03_PROFILE_PIN);
  assert.deepEqual(deck.slides.map(s => s.type), ["cover", "section", "content", "content", "closing"]);
  const content = deck.slides.filter(s => s.type === "content");
  assert.deepEqual(content.map(s => s.type === "content" && s.bullets.length), [6, 1], "at most six bullets per content slide");
  assert.equal(deck.sources.length, 7);
  assert.deepEqual(deck.sources[1], { key: "S2", title: "8주차 강의 자료", artifactId: "uploads/ds-week8", revisionId: "r3", locator: "p. 2" });
  const closing = deck.slides.at(-1)!;
  assert.ok(closing.type === "closing" && closing.sources.length === 7);
});

test("the HTML renders every slot with canonical role variables, per-script type and visible citations", async () => {
  const deck = await courseDeck(), compiled = tokens();
  const html = renderReportDeck(deck, compiled);
  assert.match(html, new RegExp(`data-profile="${SK03_PROFILE_PIN.contractVersion}@${SK03_PROFILE_PIN.sha256}"`));
  for (const [type, slots] of [["cover", ["kicker", "title", "rule", "subtitle", "meta"]], ["section", ["index", "title", "desc"]],
    ["content", ["kicker", "title", "rule", "bullets", "footer"]], ["closing", ["title", "sources"]]] as const) {
    const section = html.split(`data-type="${type}"`)[1]!.split("</section>")[0]!;
    for (const name of slots) assert.ok(section.includes(`data-slot="${name}"`), `${type}.${name}`);
  }
  // Roles only: every color/font in slots is a --slide-* variable, never a literal value.
  for (const style of html.match(/class="slot"[^>]*style="[^"]*"/g)!)
    assert.doesNotMatch(style, /#[0-9a-f]{3,6}|rgb\(|font-family|box-shadow/i);
  assert.match(html, /font:var\(--slide-display-ko-font\)/);
  assert.match(html, /--slide-primary:#[0-9A-Fa-f]{6}/, "the compiled profile's values are on :root");
  assert.equal((html.match(/class="cite"/g) ?? []).length, 7, "each bullet carries its citation");
  assert.match(html, /출처 · 8주차 강의 자료: \[1\] p\. 1, \[2\] p\. 2, \[3\] p\. 3/);
  assert.match(html, /data-source="S7">\[7\] 8주차 강의 자료 · p\. 7 · uploads\/ds-week8@r3/);
});

test("invalid decks and mismatched tokens are refused before rendering", async () => {
  const deck = await courseDeck(), compiled = tokens();
  const content = deck.slides.find(s => s.type === "content")!;
  const withSlide = (slide: object) => ({ ...deck, slides: deck.slides.map(s => s === content ? { ...content, ...slide } : s) }) as ReportDeckSpec;
  assert.throws(() => validateReportDeck(withSlide({ bullets: [{ text: "근거 없는 주장", sources: [] }] })), /cites a source/);
  assert.throws(() => validateReportDeck(withSlide({ bullets: [{ text: "x", sources: ["S99"] }] })), /unknown source/);
  assert.throws(() => validateReportDeck(withSlide({ bullets: Array(7).fill({ text: "x", sources: ["S1"] }) })), /1\.\.6/);
  assert.throws(() => validateReportDeck({ ...deck, profile: { ...deck.profile, sha256: "0".repeat(64) } }), /does not match/);
  assert.throws(() => validateReportDeck({ ...deck, slides: deck.slides.filter(s => s.type !== "closing") }), /closing slides list/);
  assert.throws(() => renderReportDeck(deck, { ...compiled, $meta: { ...compiled.$meta, profile: { ...compiled.$meta.profile, sha256: "1".repeat(64) } } }),
    /different profile/);
  assert.throws(() => deckFromSummary({ source: doc, sourceKind: "document", language: "ko", coverage: { complete: true, missing: [] }, receipts: [],
    points: [{ text: "x", anchors: [] }] }, { profile: SK03_PROFILE_PIN, course: "c", title: "t", subtitle: "s", meta: "m", sourceTitles: {} }), /uncited/);
});

test("a long bibliography splits across closing slides instead of being clipped, and coverage gaps are stated", () => {
  const points = Array.from({ length: 10 }, (_, i) => ({ text: `요점 ${i + 1}`, anchors: [{ ...doc, anchor: { kind: "page" as const, page: i + 1 } }] }));
  const deck = deckFromSummary({ source: doc, sourceKind: "document", language: "ko", points, receipts: [],
    coverage: { complete: false, missing: ["p. 11–12"] } }, { profile: SK03_PROFILE_PIN, course: "c", title: "t", subtitle: "s", meta: "m",
    sourceTitles: { "uploads/ds-week8": "강의 자료" } });
  const closing = deck.slides.filter(s => s.type === "closing");
  assert.deepEqual(closing.map(s => s.type === "closing" && [s.title, s.sources.length]), [["출처 (1/2)", 8], ["출처 (2/2)", 2]]);
  const section = deck.slides.find(s => s.type === "section");
  assert.ok(section?.type === "section" && section.desc.includes("빠진 구간: p. 11–12"));
  validateReportDeck(deck);
});
