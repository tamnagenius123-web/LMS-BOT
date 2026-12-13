import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { reportSlots } from "../packages/core/src/slide-deck.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { SLIDE_TEMPLATES } from "../packages/core/src/slide-templates/index.js";
import { assertNoSilentDrop, deckElements, planSlidesExport, type SlidesRequest } from "../packages/core/src/slides-export-plan.js";
import { GoogleSlidesHttp } from "../packages/providers/src/google-slides-http.js";
import type { WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { exportDeckToSlides } from "../packages/providers/src/workspace-slides-export.js";
import { academicDeck, courseDeck, dataDeck, photoDeck } from "./slide-deck-fixture.js";
import { fakeSlides } from "./slides-fake.js";

// SK03.15 (memo E1 extended): the Slides plan covers the migrated text templates. Each page takes its template's
// background role in the deck's mode, and citation marks take the template's citation role (dark-keynote: ink-strong
// on the ink canvas). Slot kinds the plan cannot map yet are refused by name, never dropped.
const tokens = compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);
const op = (r: SlidesRequest) => Object.keys(r)[0]!;
const body = (r: SlidesRequest) => Object.values(r)[0] as Record<string, any>;
const hex = (c: { rgbColor: { red: number; green: number; blue: number } }) => "#" + [c.rgbColor.red, c.rgbColor.green, c.rgbColor.blue]
  .map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
const pageColor = (requests: SlidesRequest[], slideId: string) => hex(body(requests.find(r => op(r) === "updatePageProperties"
  && body(r).objectId === `p_${slideId}`)!).pageProperties.pageBackgroundFill.solidFill.color);

for (const id of ["bold-title", "dark-keynote"]) test(`${id}: every element maps to requests or a named loss, on its template's page backgrounds`, async () => {
  const deck = await courseDeck(id), template = SLIDE_TEMPLATES[id]!, colors = tokens.modes[template.mode].slides.colors;
  const plan = planSlidesExport(deck, tokens);
  assertNoSilentDrop(deck, plan);
  assert.deepEqual(plan.ledger.map(e => e.element).sort(), deckElements(deck).sort());
  for (const slide of deck.slides) assert.equal(pageColor(plan.requests, slide.id), colors[template.background[slide.type as "cover"]],
    `${slide.id} page uses the ${template.background[slide.type as "cover"]} role in ${template.mode} mode`);
  // Every text slot's color is its template role, compiled for the deck's mode.
  for (const slide of deck.slides) for (const slot of reportSlots(slide, deck)) {
    if (slot.kind === "rule" || slot.kind === "image") continue;
    const style = plan.requests.find(r => op(r) === "updateTextStyle" && body(r).objectId === `e_${slide.id}_${slot.name}` && body(r).textRange.type === "ALL");
    assert.equal(hex(body(style!).style.foregroundColor.opaqueColor), colors[slot.color], `${slide.id}.${slot.name}`);
  }
  const cites = plan.requests.filter(r => op(r) === "updateTextStyle" && body(r).style.baselineOffset === "SUPERSCRIPT");
  assert.ok(cites.length > 0);
  for (const c of cites) assert.equal(hex(body(c).style.foregroundColor.opaqueColor), colors[template.citation ?? "primary"]);
});

test("dark-keynote pages are the ink canvas and its citations are ink-strong, not primary", async () => {
  const deck = await courseDeck("dark-keynote"), plan = planSlidesExport(deck, tokens);
  assert.equal(pageColor(plan.requests, "cover"), "#0B0D10");
  const cite = plan.requests.find(r => op(r) === "updateTextStyle" && body(r).style.baselineOffset === "SUPERSCRIPT")!;
  assert.equal(hex(body(cite).style.foregroundColor.opaqueColor), "#D9DDE3");
});

test("slot kinds without a Slides mapping are refused by name, never dropped", async () => {
  assert.throws(() => planSlidesExport(deckOf(photoDeck), tokens), /no mapping for image slots/);
  assert.throws(() => planSlidesExport(deckOf(academicDeck), tokens), /no mapping for image slots/);
});
// Resolved before the tests run (top-level await is not available in this test's module format).
const decks = new Map<unknown, Awaited<ReturnType<typeof photoDeck>>>();
const deckOf = (f: typeof photoDeck) => decks.get(f)!;
test.before(async () => { for (const f of [photoDeck, academicDeck, dataDeck]) decks.set(f, await f()); });

test("the Slides claim records the synthetic plan result apart from the live readback, which stays NOT_RUN", () => {
  for (const id of ["bold-title", "dark-keynote"]) {
    const claim = SLIDE_TEMPLATES[id]!.exportClaims.find(c => c.target === "slides")!;
    assert.equal(claim.status, "NOT_RUN", "no live Slides readback has run");
    assert.deepEqual(claim.synthetic, { result: "PASSED", ref: "tests/slides-export-templates.test.ts" });
  }
  for (const id of ["photo-cover", "academic"]) assert.equal(SLIDE_TEMPLATES[id]!.exportClaims.find(c => c.target === "slides")!.synthetic, undefined);
});

for (const id of ["bold-title", "dark-keynote"]) test(`${id}: the plan applied to the synthetic Slides port reads back page for page and text for text`, async () => {
  const deck = await courseDeck(id), plan = planSlidesExport(deck, tokens), google = fakeSlides();
  const workspace = { leaseAccessToken: async () => ({ accessToken: "synthetic-access" }) } as unknown as WorkspaceConnectionService;
  const receipt = await exportDeckToSlides({ workspace, slides: new GoogleSlidesHttp(google.fetch) }, plan);
  assert.deepEqual(receipt.readback, { result: "PASSED", mismatches: [] });
  assert.deepEqual(google.slides.map(s => s.objectId), deck.slides.map(s => `p_${s.id}`));
  // Negative control: a target that loses one text element fails the readback by name.
  const lossy = fakeSlides({ dropTextFor: "e_cover_title" });
  const failed = await exportDeckToSlides({ workspace, slides: new GoogleSlidesHttp(lossy.fetch) }, plan);
  assert.deepEqual(failed.readback, { result: "FAILED", mismatches: ["e_cover_title text differs"] });
});

// SK03.15b: card-grid card bullets. Each cited point is its own card on the CARD_CSS lattice (3 across, 2×2 for four;
// 24px gutters, rows half the slot less a gutter), a rounded rectangle with the card fill and a 1px border role, holding a
// text box inset by the 24px card padding. Slides cannot set the corner radius or grow a card with its text: both are losses.
test("card-grid: each bullet becomes a filled, outlined card with its text and citations, and the gaps are named losses", async () => {
  const deck = await courseDeck("card-grid"), plan = planSlidesExport(deck, tokens), colors = tokens.modes.paper.slides.colors;
  assertNoSilentDrop(deck, plan);
  assert.deepEqual(plan.ledger.map(e => e.element).sort(), deckElements(deck).sort());
  const content = deck.slides.find(s => s.type === "content")!;
  const slot = reportSlots(content, deck).find(s => s.kind === "bullets")!;
  assert.ok(slot.kind === "bullets" && slot.card);
  if (slot.kind !== "bullets") return;
  const columns = slot.bullets.length === 4 ? 2 : 3, w = (1152 - (columns - 1) * 24) / columns, h = (472 - 24) / 2;
  slot.bullets.forEach((b, i) => {
    const card = plan.requests.find(r => op(r) === "createShape" && body(r).objectId === `e_${content.id}_bullets_c${i}`)!;
    assert.equal(body(card).shapeType, "ROUND_RECTANGLE");
    const t = body(card).elementProperties.transform;
    assert.deepEqual([t.translateX, t.translateY], [64 + (i % columns) * (w + 24), 176 + Math.floor(i / columns) * (h + 24)].map(px => Math.round(px * 7143.75)));
    const fill = plan.requests.find(r => op(r) === "updateShapeProperties" && body(r).objectId === `e_${content.id}_bullets_c${i}`)!;
    assert.equal(hex(body(fill).shapeProperties.shapeBackgroundFill.solidFill.color), colors["surface-1"]);
    assert.equal(hex(body(fill).shapeProperties.outline.outlineFill.solidFill.color), colors["hairline"]);
    const text = plan.requests.filter(r => op(r) === "insertText" && body(r).objectId === `e_${content.id}_bullets_t${i}`).map(r => body(r).text).join("");
    assert.equal(text, b.text + b.sources.map(k => `[${k.slice(1)}]`).join(""));
  });
  const codes = (element: string) => plan.ledger.find(e => e.element === element)!.losses;
  assert.ok(codes(`${content.id}.bullets`).includes("card-height-fixed"));
  assert.ok(codes(`${content.id}.bullets[0]`).includes("card-radius-approximated"));
  assert.ok(!codes(`${content.id}.bullets[0]`).includes("bullet-marker-as-text"), "cards carry no '–' marker");
  const workspace = { leaseAccessToken: async () => ({ accessToken: "synthetic-access" }) } as unknown as WorkspaceConnectionService;
  const receipt = await exportDeckToSlides({ workspace, slides: new GoogleSlidesHttp(fakeSlides().fetch) }, plan);
  assert.deepEqual(receipt.readback, { result: "PASSED", mismatches: [] });
  assert.deepEqual(SLIDE_TEMPLATES["card-grid"]!.exportClaims.find(c => c.target === "slides")!.synthetic,
    { result: "PASSED", ref: "tests/slides-export-templates.test.ts" });
});

// SK03.15c: data-focus stats and chart. Each stat is a card holding its value and its label with the citation; the bar
// chart is drawn as shapes (direct label, a bar from zero proportional to its value in the chart-data role, the value as
// text), which is a named loss: it is not a linked Sheets chart, so the numbers are not editable as chart data.
test("data-focus: stat cards and a bar chart drawn as shapes carry every source-bound number, with the chart gap named", async () => {
  const deck = await dataDeck(), plan = planSlidesExport(deck, tokens), colors = tokens.modes.paper.slides.colors;
  assertNoSilentDrop(deck, plan);
  assert.deepEqual(plan.ledger.map(e => e.element).sort(), deckElements(deck).sort());
  const data = deck.slides.find(s => s.type === "data")!;
  assert.ok(data.type === "data");
  if (data.type !== "data") return;
  const texts = (objectId: string) => plan.requests.filter(r => op(r) === "insertText" && body(r).objectId === objectId).map(r => body(r).text).join("");
  const num = (p: { value: number; unit: string }) => `${p.value.toLocaleString("en-US")} ${p.unit}`;
  data.stats.forEach((p, i) => {
    assert.equal(texts(`e_${data.id}_stats_v${i}`), num(p));
    assert.equal(texts(`e_${data.id}_stats_l${i}`), `${p.label}[${p.source.slice(1)}]`);
  });
  const max = Math.max(...data.chart.bars.map(b => b.value));
  const widths = data.chart.bars.map((_, i) => body(plan.requests.find(r => op(r) === "createShape" && body(r).objectId === `e_${data.id}_chart_b${i}`)!)
    .elementProperties.size.width.magnitude as number);
  data.chart.bars.forEach((b, i) => {
    assert.ok(Math.abs(widths[i]! / Math.max(...widths) - b.value / max) < 0.01, `bar ${i} is proportional to its value`);
    const fill = plan.requests.find(r => op(r) === "updateShapeProperties" && body(r).objectId === `e_${data.id}_chart_b${i}`)!;
    assert.equal(hex(body(fill).shapeProperties.shapeBackgroundFill.solidFill.color), colors["chart-1"]);
    assert.equal(texts(`e_${data.id}_chart_v${i}`), num(b));
    assert.equal(texts(`e_${data.id}_chart_l${i}`), `${b.label}[${b.source.slice(1)}]`);
  });
  assert.equal(texts(`e_${data.id}_chart`), `${data.chart.label} (${data.chart.unit})`);
  assert.ok(plan.ledger.find(e => e.element === `${data.id}.chart`)!.losses.includes("chart-drawn-as-shapes"));
  const workspace = { leaseAccessToken: async () => ({ accessToken: "synthetic-access" }) } as unknown as WorkspaceConnectionService;
  const receipt = await exportDeckToSlides({ workspace, slides: new GoogleSlidesHttp(fakeSlides().fetch) }, plan);
  assert.deepEqual(receipt.readback, { result: "PASSED", mismatches: [] });
  assert.deepEqual(SLIDE_TEMPLATES["data-focus"]!.exportClaims.find(c => c.target === "slides")!.synthetic,
    { result: "PASSED", ref: "tests/slides-export-templates.test.ts" });
});
