import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { renderReportDeck, reportSlots, validateReportDeck, type ReportDeckSpec } from "../packages/core/src/slide-deck.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { lintTemplate, type SlideTemplate } from "../packages/core/src/slide-template.js";
import { SLIDE_TEMPLATES } from "../packages/core/src/slide-templates/index.js";
import { photoCover } from "../packages/core/src/slide-templates/photo-cover.js";
import { planSlidesExport } from "../packages/core/src/slides-export-plan.js";
import { courseDeck, photoDeck } from "./slide-deck-fixture.js";

// SK03.10 (memo C3): photo-cover is media-heavy, so image admission is strict. Every image is source-bound (no stock or
// decorative fallback), carries its recorded focal point, is never upscaled into its slot, and text never sits on a photo
// without an opaque band.
const tokens = compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);
const refusal = (deck: ReportDeckSpec, pattern: RegExp) => assert.throws(() => validateReportDeck(deck), pattern);
const withImage = (deck: ReportDeckSpec, key: string, patch: object): ReportDeckSpec =>
  ({ ...deck, images: deck.images!.map(i => i.key === key ? { ...i, ...patch } : i) });

test("photo-cover is registered and passes the source/profile lint on the column grid", () => {
  assert.equal(SLIDE_TEMPLATES["photo-cover"], photoCover);
  assert.deepEqual(lintTemplate(photoCover, tokens), []);
  assert.ok(photoCover.exportClaims.every(c => c.status === "NOT_RUN" && c.condition.trim()));
  assert.ok(photoCover.deviations.some(d => /accent .*→ ink/.test(d)), "the draft accent is recorded as moved to ink roles");
});

test("text over a photo needs an opaque band painted after the image; a canvas-backed text slot over the image is refused", () => {
  const cover = photoCover.slides.cover;
  const noBand: SlideTemplate = { ...photoCover, slides: { ...photoCover.slides,
    cover: cover.filter(s => s.slot !== "band").map(s => "style" in s ? { ...s, on: "canvas", color: "ink" } : s) } };
  assert.ok(lintTemplate(noBand, tokens).some(p => /over the image .* without an opaque band/.test(p)), lintTemplate(noBand, tokens).join("\n"));
  const bandFirst: SlideTemplate = { ...photoCover, slides: { ...photoCover.slides,
    cover: [...cover.filter(s => s.slot === "band"), ...cover.filter(s => s.slot !== "band")] } };
  assert.ok(lintTemplate(bandFirst, tokens).some(p => /without an opaque band/.test(p)), "a band painted under the photo does not count");
});

test("an image must be source-bound, hash-pinned, focal-recorded and at least its slot's size", async () => {
  const deck = await photoDeck();
  validateReportDeck(deck);
  refusal(withImage(deck, "cover", { source: "S99" }), /image cover cites unknown source S99/);
  refusal(withImage(deck, "cover", { sha256: "abc" }), /image cover needs a sha256/);
  refusal(withImage(deck, "cover", { focal: null }), /image cover needs a focal point/);
  refusal(withImage(deck, "cover", { focal: { x: 1.2, y: 0.5 } }), /image cover needs a focal point/);
  refusal(withImage(deck, "cover", { alt: " " }), /image cover needs alt text/);
  const manifest = JSON.parse(readFileSync("tests/fixtures/sk03/photo-cover/manifest.json", "utf8")) as { images: { file: string; width: number; height: number; sha256: string }[] };
  const small = manifest.images.find(i => i.file === "undersized-cover.png")!;
  refusal(withImage(deck, "cover", { src: "fixtures/sk03/photo-cover/undersized-cover.png", width: small.width, height: small.height, sha256: small.sha256 }),
    /image cover is 320×180, smaller than its 1280×720 slot/);
});

test("no decorative fallback: a photo slot without an image, an image without a slot, or an unknown key is refused", async () => {
  const deck = await photoDeck();
  refusal({ ...deck, slides: deck.slides.map(s => s.id === "cover" ? { ...s, image: undefined } : s) }, /cover needs a source image/);
  refusal({ ...deck, slides: deck.slides.map(s => s.id === "cover" ? { ...s, image: "nope" } : s) }, /unknown image nope/);
  const report = await courseDeck("minimal-report");
  refusal({ ...report, images: deck.images, slides: report.slides.map(s => s.id === "cover" ? { ...s, image: "cover" } : s) },
    /minimal-report has no image slot on cover/);
});

test("a photo-cover deck renders each image with its focal crop and lists every image source on the closing slide", async () => {
  const deck = await photoDeck();
  const html = renderReportDeck(deck, tokens);
  for (const image of deck.images!) {
    assert.match(html, new RegExp(`<img data-image="${image.key}" data-sha256="${image.sha256}" src="${image.src}" alt="[^"]+"`));
    assert.match(html, new RegExp(`object-position:${image.focal!.x * 100}% ${image.focal!.y * 100}%`));
  }
  const listed = deck.slides.flatMap(s => s.type === "closing" ? s.sources : []);
  for (const image of deck.images!) assert.ok(listed.includes(image.source), `${image.key}'s source is listed`);
  // Slide bodies use no scrim, no shadow and no primary (primary reaches the page only through the .cite class).
  assert.doesNotMatch(html.slice(html.indexOf("<body>")), /scrim|shadow|--slide-primary/);
  const cover = reportSlots(deck.slides[0]!, deck);
  assert.deepEqual(cover.map(s => s.kind), ["image", "rule", "text", "text", "text", "text"], "the band paints after the photo, text after the band");
});

test("the Slides plan refuses image slots by name instead of dropping them", async () => {
  const deck = await photoDeck();
  assert.throws(() => planSlidesExport(deck, tokens), /covers minimal-report only|no mapping for image slots/);
});
