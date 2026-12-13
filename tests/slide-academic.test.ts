import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { renderReportDeck, reportSlots, validateReportDeck, type ReportSlide } from "../packages/core/src/slide-deck.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { lintTemplate, type SlideTemplate } from "../packages/core/src/slide-template.js";
import { SLIDE_TEMPLATES } from "../packages/core/src/slide-templates/index.js";
import { academic } from "../packages/core/src/slide-templates/academic.js";
import { academicDeck, courseDeck } from "./slide-deck-fixture.js";

// SK03.11 (memo C4): academic keeps citations, footnotes, references and contain-fit figures, on the canonical per-script
// sans. The draft's navy accent and serif titles are not adopted: serif stays a named, unapproved creative-zone extension.
const tokens = compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);

test("academic is registered, lints clean on the column grid, and records accent → ink and serif → sans", () => {
  assert.equal(SLIDE_TEMPLATES["academic"], academic);
  assert.deepEqual(lintTemplate(academic, tokens), []);
  assert.ok(academic.exportClaims.every(c => c.status === "NOT_RUN" && c.condition.trim()));
  assert.ok(academic.deviations.some(d => /#274156.*→ ink/.test(d)), "the navy accent is recorded as moved to ink roles");
  assert.ok(academic.deviations.some(d => /serif.*unapproved/.test(d)), "serif titles are recorded as an unapproved extension");
});

test("the lint refuses the draft's navy accent and a cropped figure", () => {
  const navy: SlideTemplate = { ...academic, slides: { ...academic.slides,
    cover: academic.slides.cover.map(s => "fill" in s ? { ...s, fill: "#274156" } : s) } };
  assert.match(lintTemplate(navy, tokens).join("\n"), /role #274156 is not in the compiled profile/);
  const cropped: SlideTemplate = { ...academic, slides: { ...academic.slides,
    figure: academic.slides.figure!.map(s => "fit" in s ? { ...s, fit: "cover" as const } : s) } };
  assert.match(lintTemplate(cropped, tokens).join("\n"), /figure image must be contain-fit/);
});

test("a figure slide shows a contained, source-bound figure with a derived 그림 n caption and cited bullets", async () => {
  const deck = await academicDeck();
  validateReportDeck(deck);
  const figure = deck.slides.find(s => s.type === "figure")!;
  const slots = reportSlots(figure, deck);
  const image = slots.find(s => s.kind === "image");
  assert.equal(image?.kind === "image" && image.fit, "contain");
  const caption = slots.find(s => s.name === "caption");
  assert.equal(caption?.kind === "text" && caption.text, "그림 1 · 8주차 강의 자료 p. 3");
  const html = renderReportDeck(deck, tokens);
  assert.match(html, /object-fit:contain/);
  const body = html.slice(html.indexOf("<body>"));
  assert.doesNotMatch(body, /(?<!sans-)serif|Batang|#274156|--slide-primary/, "no serif face, no navy accent, primary only via citations");
  const listed = deck.slides.flatMap(s => s.type === "closing" ? s.sources : []);
  for (const k of deck.sources.map(s => s.key)) assert.ok(listed.includes(k), `references list ${k}`);
});

test("figure slides are admitted only where the template defines them, need an image and cite every bullet", async () => {
  const deck = await academicDeck();
  const figure = deck.slides.find((s): s is Extract<ReportSlide, { type: "figure" }> => s.type === "figure")!;
  const report = await courseDeck("minimal-report");
  assert.throws(() => validateReportDeck({ ...report, images: deck.images, slides: [...report.slides.slice(0, -1), figure, report.slides.at(-1)!] }),
    /minimal-report does not admit figure slides/);
  const swap = (patch: Partial<Extract<ReportSlide, { type: "figure" }>>) =>
    ({ ...deck, slides: deck.slides.map(s => s.type === "figure" ? { ...s, ...patch } : s) });
  assert.throws(() => validateReportDeck(swap({ image: undefined })), /figure-1 needs a source image/);
  assert.throws(() => validateReportDeck(swap({ bullets: [{ text: "근거 없음", sources: [] }] })), /every content bullet cites a source/);
});
