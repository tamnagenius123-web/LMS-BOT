import type { SlideTemplate } from "../slide-template.js";

// card-grid (SK03.12 / memo C5): migrated from the TEMPLATES.md draft per memo §6.2. The card composition is kept —
// each cited point is its own card, three in a row, 2×2 or 3×2 by count — on the neutral surface ladder with the group
// radius and a hairline border instead of a shadow. Canonical roles only; every edge on the 74px column lattice.
export const cardGrid: SlideTemplate = {
  id: "card-grid", revision: "card-grid@c5.1", mode: "paper", grid: "columns", maxBullets: 6, maxClosingSources: 8,
  background: { cover: "canvas-alt", section: "canvas-alt", content: "canvas", closing: "canvas-alt" },
  slides: {
    cover: [
      { slot: "kicker", box: [64, 150, 760, 24], style: "kicker", color: "ink-muted", on: "canvas-alt" },
      { slot: "title", box: [64, 186, 956, 160], style: "display", color: "ink", on: "canvas-alt" },
      { slot: "subtitle", box: [64, 370, 760, 60], style: "subheading", color: "ink-muted", on: "canvas-alt" },
      { slot: "meta", box: [64, 640, 858, 24], style: "caption", color: "ink-muted", on: "canvas-alt" },
    ],
    section: [
      { slot: "index", box: [64, 256, 172, 24], style: "kicker", color: "ink-muted", on: "canvas-alt" },
      { slot: "title", box: [64, 296, 1054, 60], style: "title", color: "ink", on: "canvas-alt" },
      { slot: "desc", box: [64, 380, 760, 36], style: "body", color: "ink-muted", on: "canvas-alt" },
    ],
    content: [
      { slot: "title", box: [64, 84, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "bullets", box: [64, 176, 1152, 472], style: "body", color: "ink", on: "surface-1",
        card: { fill: "surface-1", radius: "radius-group", border: "hairline" } },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    closing: [
      { slot: "title", box: [64, 270, 1054, 60], style: "title", color: "ink", on: "canvas-alt" },
      { slot: "sources", box: [64, 360, 1054, 288], style: "caption", color: "ink-muted", on: "canvas-alt" },
    ],
  },
  exportClaims: [
    { target: "slides", status: "NOT_RUN", condition: "SK03.7 Slides readback; card radius and the 1px hairline border must read back as a rounded rectangle with an outline before anything is claimed",
      synthetic: { result: "PASSED", ref: "tests/slides-export-templates.test.ts" } },
    { target: "pptx", status: "NOT_RUN", condition: "SK03.2 export-only adapter; the draft already expected roundRect adj approximation of the card radius, which is a loss to record, not to assume" },
  ],
  deviations: [
    "accent teal #0E7C86 with accent2 blue #2456D6 → neutral ladder: the teal/blue UI pair is not a sanctioned chromatic pair (memo C5)",
    "accentSoft tinted backgrounds (cover, section, closing) → canvas-alt: no chromatic decorative fill (DESIGN.md Colors)",
    "kicker and section index in accent → ink-muted: primary is reserved for links, source citations and chart marks",
    "shadow sm on cards → surface-1 fill + hairline border: no shadow dependence (memo §6.2)",
    "radius lg (16px) → radius-group role (canonical 0/6/8/12px values)",
    "card-group h3 heading + bodySm text → one body-style card per cited point: the DeckSpec point has no separate heading; bodySm is not a registered style",
    "bullets slot height 440 → 472 (176..648): 3×2 cards of 368×224 hold a cited Korean point; the footer stays at 672",
    "cover teamCard (팀원·역할 카드) removed: the DeckSpec has no team field and no slot coordinates are invented",
    "widths snapped to column spans: kicker 700→760, title 950→956, meta 900→858, section index 200→172, titles 1000→1054",
    "kicker, section index and footer heights 20/30→24: DESIGN.md Korean line heights; section desc added (64,380,760,36) for the coverage statement",
    "closing meta (팀 이름·연락처·출처) → sources slot (1054×288, at most 8 per slide): every cited source is listed",
    "two-column, image and data layouts not migrated: the DeckSpec has no such slide types, so media/chart admission is not exercised here",
    "stagger-list motion and fade transition are not rendered: the renderer is static, the final state shows every card",
  ],
};
