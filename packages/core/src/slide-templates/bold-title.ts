import type { SlideTemplate } from "../slide-template.js";

// bold-title (SK03.8 / memo C1): migrated from the TEMPLATES.md draft per memo §6.2. Neutral inverse cover, large
// hierarchy and index numerals kept; canonical roles only (the draft's vermilion family is not a registered role);
// every text pair is opaque and contrast-checked (lintTemplate); every edge on the 74px column lattice; no shadow.
export const boldTitle: SlideTemplate = {
  id: "bold-title", revision: "bold-title@c1.1", mode: "paper", grid: "columns", maxBullets: 5, maxClosingSources: 8,
  background: { cover: "inverse", section: "canvas", content: "canvas", closing: "inverse" },
  slides: {
    cover: [
      { slot: "kicker", box: [64, 72, 760, 24], style: "kicker", color: "on-inverse", on: "inverse" },
      { slot: "title", box: [64, 200, 1152, 220], style: "display", color: "on-inverse", on: "inverse" },
      { slot: "subtitle", box: [64, 460, 760, 40], style: "subheading", color: "on-inverse", on: "inverse" },
      { slot: "meta", box: [64, 620, 858, 24], style: "caption", color: "on-inverse", on: "inverse" },
    ],
    section: [
      { slot: "index", box: [64, 180, 270, 150], style: "display", color: "ink", on: "canvas" },
      { slot: "title", box: [64, 340, 1054, 70], style: "title", color: "ink", on: "canvas" },
      { slot: "rule", box: [64, 430, 1152, 3], fill: "ink" },
      { slot: "desc", box: [64, 452, 760, 36], style: "body", color: "ink-muted", on: "canvas" },
    ],
    content: [
      { slot: "index", box: [64, 56, 74, 24], style: "kicker", color: "ink-muted", on: "canvas" },
      { slot: "title", box: [64, 84, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "bullets", box: [64, 176, 1152, 440], style: "body", color: "ink", on: "canvas" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    closing: [
      { slot: "title", box: [64, 280, 1054, 70], style: "title", color: "on-inverse", on: "inverse" },
      { slot: "sources", box: [64, 380, 1054, 288], style: "caption", color: "on-inverse", on: "inverse" },
    ],
  },
  exportClaims: [
    { target: "slides", status: "NOT_RUN", condition: "SK03.7 Slides readback; no text opacity is used, so no alpha approximation is expected, but none is claimed until read back",
      synthetic: { result: "PASSED", ref: "tests/slides-export-templates.test.ts" } },
    { target: "pptx", status: "NOT_RUN", condition: "SK03.2 export-only adapter; no readback has been run for this template" },
  ],
  deviations: [
    "accent #E4572E (vermilion family) → ink hierarchy: index numerals use ink/ink-muted, because primary is reserved for source links, actions and chart marks; content emphasis in primary is an owner decision not taken (memo §1.2 Colors, C1)",
    "subtitle and meta at opacity 0.72/0.6 → opaque on-inverse: opacity text pairs are untested and approximate on export",
    "cover kicker accent → on-inverse: primary on inverse measures below 4.5:1 for 13px text",
    "widths snapped to column spans: kicker 800→760, subtitle 800→760, meta 900→858, section index 300→270, titles 1100→1054, content index 80→74",
    "kicker 20→24 and footer 20→24: DESIGN.md Korean line heights",
    "section desc added (64,452,760,36): the deck's coverage statement must stay visible",
    "full-bleed block shape → inverse slide background (same pixels, no shape to export)",
    "closing meta → sources slot (1054×288, at most 8 per slide): every cited source is listed",
    "push transition and fade-up motion are not rendered: the H1 renderer is static, so nothing depends on motion",
  ],
};
