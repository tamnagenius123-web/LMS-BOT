import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderReportDeck, reportSlots, validateReportDeck } from "../packages/core/src/slide-deck.js";
import { planSlidesExport } from "../packages/core/src/slides-export-plan.js";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { contrast, lintTemplate, type SlideTemplate } from "../packages/core/src/slide-template.js";
import { SLIDE_TEMPLATES } from "../packages/core/src/slide-templates/index.js";
import { courseDeck } from "./slide-deck-fixture.js";

// SK03.8 (memo C1): bold-title is the reference template migration — one module, one registry line, role-only bindings
// on the 74px column grid, contrast checked per text pair, and conditional (NOT_RUN) export claims.
const tokens = compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);
const bold = SLIDE_TEMPLATES["bold-title"]!;
const withSlot = (t: SlideTemplate, type: "cover", i: number, patch: object): SlideTemplate =>
  ({ ...t, slides: { ...t.slides, [type]: t.slides[type].map((s, j) => j === i ? { ...s, ...patch } : s) } });

test("the registry holds minimal-report and bold-title, each keyed by its own id", () => {
  for (const id of ["minimal-report", "bold-title"]) assert.equal(SLIDE_TEMPLATES[id]!.id, id);
  assert.equal(bold.revision, "bold-title@c1.1");
  assert.equal(bold.grid, "columns");
});

test("bold-title passes the source/profile lint: real roles, inside the canvas, on the column grid, contrast met", () => {
  assert.deepEqual(lintTemplate(bold, tokens), []);
  assert.deepEqual(lintTemplate(SLIDE_TEMPLATES["minimal-report"]!, tokens), [], "minimal-report (draft grid) still lints clean");
});

test("the lint refuses a non-canonical role, an off-grid box, a box off the canvas and a low-contrast pair", () => {
  assert.match(lintTemplate(withSlot(bold, "cover", 1, { color: "vermilion" }), tokens).join("\n"), /role vermilion is not in the compiled profile/);
  assert.match(lintTemplate(withSlot(bold, "cover", 1, { box: [70, 200, 1146, 220] }), tokens).join("\n"), /off the 74px column grid/);
  assert.match(lintTemplate(withSlot(bold, "cover", 1, { box: [64, 600, 1152, 220] }), tokens).join("\n"), /leaves the 1280×720 canvas/);
  // The TEMPLATES.md draft put the cover kicker in the accent on the dark block; that pair is too weak for caption-size text.
  assert.match(lintTemplate(withSlot(bold, "cover", 0, { color: "primary" }), tokens).join("\n"), /primary on inverse is .*below 4.5:1/);
  assert.match(lintTemplate(withSlot(bold, "cover", 0, { on: "canvas" }), tokens).join("\n"), /sits on canvas, which nothing paints/);
  assert.ok(contrast("#000000", "#FFFFFF") > 20.9);
});

test("bold-title keeps primary for source links only: no text slot or fill uses it for content emphasis", () => {
  const roles = Object.values(bold.slides).flat().map(s => "fill" in s ? s.fill : s.color);
  assert.ok(!roles.includes("primary"), roles.join(","));
});

test("export claims are conditional NOT_RUN claims, and every deviation from the draft is written down", () => {
  for (const t of Object.values(SLIDE_TEMPLATES)) {
    assert.ok(t.exportClaims.length > 0 && t.exportClaims.every(c => c.status === "NOT_RUN" && c.condition.length > 0), t.id);
    assert.ok(t.deviations.length > 0, t.id);
  }
});

test("a bold-title deck renders inverse cover/closing, numbered content slides and cited bullets with role variables only", async () => {
  const deck = await courseDeck("bold-title");
  assert.equal(deck.templateRevision, bold.revision);
  validateReportDeck(deck);
  const content = deck.slides.filter(s => s.type === "content");
  assert.deepEqual(content.map(s => s.type === "content" && s.bullets.length), [5, 2], "bold-title holds at most five bullets");
  const html = renderReportDeck(deck, tokens);
  const slide = (type: string, n = 0) => html.split(`data-type="${type}"`)[n + 1]!.split("</section>")[0]!;
  assert.match(slide("cover"), /^ style="background:var\(--slide-inverse\)"/);
  assert.match(slide("closing"), /^ style="background:var\(--slide-inverse\)"/);
  assert.match(slide("section"), /^>/, "the section slide keeps the canvas");
  assert.match(slide("content", 1), /data-slot="index"[^>]*>02</);
  assert.match(slide("content"), /class="cite" data-cite="S1"/);
  for (const style of html.match(/class="slot"[^>]*style="[^"]*"/g)!)
    assert.doesNotMatch(style, /#[0-9a-f]{3,6}|rgb\(|font-family|box-shadow|opacity/i);
});

test("a deck pinned to another template revision, or to an unknown template, is refused", async () => {
  const deck = await courseDeck("bold-title");
  assert.throws(() => validateReportDeck({ ...deck, templateRevision: "bold-title@c1.0" }), /registered template is bold-title@c1.1/);
  assert.throws(() => validateReportDeck({ ...deck, template: "constructor" }), /unknown SK03 template constructor/);
  const minimal = await courseDeck();
  assert.throws(() => validateReportDeck({ ...minimal, template: "bold-title", templateRevision: bold.revision }), /1\.\.5 bullets/);
});

test("one slot model feeds every target: bold-title slots come from its template, and the minimal-report Slides plan refuses it", async () => {
  const deck = await courseDeck("bold-title");
  const cover = reportSlots(deck.slides[0]!, deck);
  assert.deepEqual(cover.map(s => s.name), bold.slides.cover.map(s => s.slot));
  assert.deepEqual(cover[1]!.box, [64, 200, 1152, 220]);
  assert.throws(() => planSlidesExport(deck, tokens), /Slides plan covers minimal-report only, not bold-title/);
});
