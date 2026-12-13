import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderReportDeck, reportSlots, validateReportDeck } from "../packages/core/src/slide-deck.js";
import { planSlidesExport } from "../packages/core/src/slides-export-plan.js";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { contrast, lintTemplate, type SlideTemplate } from "../packages/core/src/slide-template.js";
import { SLIDE_TEMPLATES } from "../packages/core/src/slide-templates/index.js";
import { courseDeck, dataDeck } from "./slide-deck-fixture.js";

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
  const roles = Object.values(bold.slides).flat().map(s => "fill" in s ? s.fill : "color" in s ? s.color : "image");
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

test("one slot model feeds every target: bold-title slots come from its template, and the Slides plan places them from the same boxes", async () => {
  const deck = await courseDeck("bold-title");
  const cover = reportSlots(deck.slides[0]!, deck);
  assert.deepEqual(cover.map(s => s.name), bold.slides.cover.map(s => s.slot));
  assert.deepEqual(cover[1]!.box, [64, 200, 1152, 220]);
  // SK03.15: the Slides plan places the cover title from the same slot box (1280×720 px → 9144000×5143500 EMU).
  const shape = planSlidesExport(deck, tokens).requests.map(r => (r as { createShape?: { objectId: string; elementProperties: any } }).createShape)
    .find(c => c?.objectId === "e_cover_title")!;
  assert.deepEqual([shape.elementProperties.transform.translateX, shape.elementProperties.transform.translateY,
    shape.elementProperties.size.width.magnitude, shape.elementProperties.size.height.magnitude],
  [64, 200, 1152, 220].map(px => Math.round(px * 7143.75)));
});

// SK03.9 (memo C2): data-focus admits source-bound stats and a chart; nothing else does.
const data = SLIDE_TEMPLATES["data-focus"]!;
const withData = (patch: object, i: number): SlideTemplate =>
  ({ ...data, slides: { ...data.slides, data: data.slides.data!.map((s, j) => j === i ? { ...s, ...patch } : s) } });

test("data-focus lints clean, and the lint refuses an unscoped data mark, a weak mark, a weak label and a missing card radius", () => {
  assert.equal(data.revision, "data-focus@c2.1");
  assert.deepEqual(lintTemplate(data, tokens), []);
  assert.match(lintTemplate(withData({ mark: "primary" }, 2), tokens).join("\n"), /data mark primary is not a scoped chart role/);
  assert.match(lintTemplate(withData({ mark: "chart-3", on: "inverse" }, 2), tokens).join("\n"), /mark chart-3 on inverse is .*below 3:1/);
  assert.match(lintTemplate(withData({ label: { style: "caption", color: "hairline" } }, 1), tokens).join("\n"), /label hairline on surface-1 is .*below 4\.5:1/);
  assert.match(lintTemplate(withData({ card: { fill: "surface-1", radius: "radius-pill" } }, 1), tokens).join("\n"), /role radius-pill is not in the compiled profile/);
  assert.match(lintTemplate(withData({ mark: "chart-2" }, 0), tokens).join("\n"), /a chart slot and only a chart slot carries a data mark/);
  const roles = Object.values(data.slides).flat().map(s => "fill" in s ? s.fill : "color" in s ? s.color : "image");
  assert.ok(!roles.includes("primary"), "primary stays a source-link and data-mark role");
});

test("a data slide renders source-bound stat cards and a direct-labelled bar chart from zero, with no shadow", async () => {
  const deck = await dataDeck();
  validateReportDeck(deck);
  const html = renderReportDeck(deck, tokens);
  const slide = html.split('data-type="data"')[1]!.split("</section>")[0]!;
  const points = [...slide.matchAll(/data-point data-source="(S\d+)" data-value="([\d.]+)"/g)].map(m => `${m[1]}:${m[2]}`);
  assert.deepEqual(points, ["S8:4", "S8:50000", "S8:63", "S8:1.3", "S8:6.1", "S8:12.4", "S8:63"]);
  assert.match(slide, /50,000 개/);
  assert.match(slide, /background:var\(--slide-surface-1\);border-radius:var\(--slide-radius-card\)/);
  assert.match(slide, /width:100\.00%;background:var\(--slide-chart-1\)/, "the largest bar spans the track");
  assert.match(slide, /width:2\.06%;/, "bars scale from zero");
  assert.match(slide, /role="img" aria-label="정점 수별 평균 탐색 시간 \(ms\)"/);
  assert.match(slide, /data-slot="footer"[^>]*>출처 · 8주차 실습 측정표: \[8\] p\. 2</);
  assert.doesNotMatch(html.split("</style>")[1]!, /box-shadow|opacity/, "no slide element depends on shadow or opacity");
  assert.match(html.split('data-type="closing"')[1]!, /data-source="S8"/, "the closing lists the data source");
});

test("data slides are admitted only by templates that define them, and every number must be source-bound", async () => {
  const deck = await dataDeck();
  const slide = deck.slides.find(s => s.type === "data")!;
  const swap = (patch: object) => ({ ...deck, slides: deck.slides.map(s => s === slide ? { ...s, ...patch } as typeof s : s) });
  assert.throws(() => validateReportDeck({ ...deck, template: "bold-title", templateRevision: bold.revision }), /bold-title does not admit data slides/);
  assert.throws(() => validateReportDeck(swap({ stats: [{ label: "x", value: 1, unit: "개", source: "S99" }] })), /unknown source S99/);
  assert.throws(() => validateReportDeck(swap({ stats: [{ label: "x", value: Number.NaN, unit: "개", source: "S8" }] })), /finite value, a unit and a label/);
  assert.throws(() => validateReportDeck(swap({ stats: [{ label: "x", value: 1, unit: "", source: "S8" }] })), /finite value, a unit and a label/);
  assert.throws(() => validateReportDeck(swap({ takeaway: " " })), /one-line takeaway/);
  if (slide.type !== "data") throw new Error("fixture");
  assert.throws(() => validateReportDeck(swap({ chart: { ...slide.chart, bars: slide.chart.bars.slice(0, 1) } })), /2\.\.6 bars/);
  assert.throws(() => validateReportDeck(swap({ chart: { ...slide.chart, bars: [...slide.chart.bars, { ...slide.chart.bars[0]!, unit: "s" }] } })), /share the chart unit/);
  const closing = deck.slides.at(-1)!;
  assert.throws(() => validateReportDeck({ ...deck, slides: deck.slides.map(s => s === closing && s.type === "closing"
    ? { ...s, sources: s.sources.filter(k => k !== "S8") } : s) }), /closing slides list every cited source/);
});

// SK03.12 (memo C5): card-grid lays each cited point out as its own bordered card on the neutral surface ladder.
const grid = SLIDE_TEMPLATES["card-grid"]!;
const withContent = (t: SlideTemplate, i: number, patch: object): SlideTemplate =>
  ({ ...t, slides: { ...t.slides, content: t.slides.content.map((s, j) => j === i ? { ...s, ...patch } : s) } });

test("card-grid lints clean, keeps primary off its slots, and its lint refuses misplaced, off-width, mis-surfaced or low-contrast cards", () => {
  assert.equal(grid.id, "card-grid"); assert.equal(grid.revision, "card-grid@c5.1"); assert.equal(grid.grid, "columns");
  assert.deepEqual(lintTemplate(grid, tokens), []);
  const roles = Object.values(grid.slides).flat().flatMap(s => "fill" in s ? [s.fill] : "fit" in s ? [] : [s.color, s.on, ...s.card ? Object.values(s.card) : []]);
  assert.ok(!roles.includes("primary"), roles.join(","));
  const card = { fill: "surface-1", radius: "radius-group", border: "hairline" };
  assert.match(lintTemplate(withContent(grid, 0, { card, on: "surface-1" }), tokens).join("\n"), /only stats and bullets slots lay items out on cards/);
  assert.match(lintTemplate(withContent(grid, 1, { box: [64, 176, 760, 472] }), tokens).join("\n"), /card bullets span the full 1152px content width/);
  assert.match(lintTemplate(withContent(grid, 1, { on: "canvas" }), tokens).join("\n"), /card text sits on surface-1, not canvas/);
  assert.match(lintTemplate(withContent(grid, 1, { color: "surface-2" }), tokens).join("\n"), /surface-2 on surface-1 is .*below 4.5:1/);
  assert.match(lintTemplate(withContent(grid, 1, { card: { ...card, border: "teal" } }), tokens).join("\n"), /role teal is not in the compiled profile/);
});

test("a card-grid deck renders one bordered, rounded, shadowless card per cited point: 3 across, 2×2 for four", async () => {
  const deck = await courseDeck("card-grid");
  validateReportDeck(deck);
  assert.deepEqual(deck.slides.filter(s => s.type === "content").map(s => s.type === "content" && s.bullets.length), [6, 1]);
  const html = renderReportDeck(deck, tokens);
  const first = html.split('data-slide="content-1"')[1]!.split("</section>")[0]!;
  assert.match(first, /<ol class="cards" data-columns="3">/);
  const cards = first.match(/<li data-sources="[^"]*" style="[^"]*">/g)!;
  assert.equal(cards.length, 6);
  for (const c of cards) assert.match(c, /background:var\(--slide-surface-1\);border-radius:var\(--slide-radius-group\);border:1px solid var\(--slide-hairline\)/);
  assert.match(first, /class="cite" data-cite="S1"/);
  assert.match(html.split('data-type="cover"')[1]!, /^ style="background:var\(--slide-canvas-alt\)"/);
  assert.doesNotMatch(html, /box-shadow|#0E7C86|#2456D6|#DFF2F3/i);
  const four = { ...deck, slides: deck.slides.map(s => s.id === "content-1" && s.type === "content" ? { ...s, bullets: s.bullets.slice(0, 4) } : s) };
  assert.match(renderReportDeck(four, tokens), /<ol class="cards" data-columns="2">/);
  const bold = renderReportDeck(await courseDeck("bold-title"), tokens);
  assert.match(bold, /data-slot="bullets"[^>]*><ul>/); assert.doesNotMatch(bold, /\.cards\{/, "card CSS only where cards are used");
});

test("a deck's mode must equal its template's mode", async () => {
  const deck = await courseDeck("card-grid");
  assert.throws(() => validateReportDeck({ ...deck, mode: "ink" }), /registered template is card-grid@c5.1 \(paper\)/);
});

// SK03.13 (memo C6): dark-keynote renders in ink mode; citation marks move off primary, which fails on the ink canvas.
const dark = SLIDE_TEMPLATES["dark-keynote"]!;

test("dark-keynote is an ink template that lints clean, and the citation pair is checked wherever marks sit", () => {
  assert.equal(dark.mode, "ink"); assert.equal(dark.revision, "dark-keynote@c6.1"); assert.equal(dark.grid, "columns");
  assert.deepEqual(lintTemplate(dark, tokens), []);
  const roles = Object.values(dark.slides).flat().map(s => "fill" in s ? s.fill : "color" in s ? s.color : "image");
  assert.ok(!roles.includes("primary"), roles.join(","));
  // Placement check: primary citation marks on the ink canvas are refused (3.09:1), and the same check guards paper templates.
  assert.match(lintTemplate({ ...dark, citation: undefined }, tokens).join("\n"), /citation primary on canvas is 3\.09:1, below 4\.5:1/);
  assert.match(lintTemplate({ ...grid, citation: "surface-2" }, tokens).join("\n"), /card-grid\.content\.bullets: citation surface-2 on surface-1/);
  // The effective surface is the card fill: data-focus stat labels carry citations on their surface-1 cards.
  assert.match(lintTemplate({ ...SLIDE_TEMPLATES["data-focus"]!, citation: "surface-2" }, tokens).join("\n"),
    /data-focus\.data\.stats: citation surface-2 on surface-1/);
  for (const t of Object.values(SLIDE_TEMPLATES)) assert.deepEqual(lintTemplate(t, tokens), [], t.id);
});

test("a dark-keynote deck renders with the ink role map, ink-strong citations and no 3D, poster or shadow", async () => {
  const deck = await courseDeck("dark-keynote");
  assert.equal(deck.mode, "ink"); validateReportDeck(deck);
  assert.throws(() => validateReportDeck({ ...deck, mode: "paper" }), /registered template is dark-keynote@c6\.1 \(ink\)/);
  const html = renderReportDeck(deck, tokens);
  assert.match(html, /--slide-canvas:#0B0D10/i, "the ink overlay supplies the canvas");
  assert.match(html, /\.cite\{[^}]*color:var\(--slide-ink-strong\)/);
  assert.match(html, /class="cite" data-cite="S1"/);
  assert.doesNotMatch(html, /box-shadow|#6E9BFF|three|webgl|<canvas|<img/i);
  // Paper templates keep primary citations, byte for byte.
  assert.match(renderReportDeck(await courseDeck("card-grid"), tokens), /\.cite\{[^}]*color:var\(--slide-primary\)/);
});
