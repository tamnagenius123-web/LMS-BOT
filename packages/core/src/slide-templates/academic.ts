import type { SlideTemplate } from "../slide-template.js";

// academic (SK03.11 / memo C4): migrated from the TEMPLATES.md draft per memo §6.2. Formal cover, dense but gridded
// content, citations in every footer, a references closing with a hanging indent, and figures that are contain-fit and
// captioned from their source (slide-deck.ts derives "그림 n · <source>"). Canonical per-script sans throughout; no
// shadow; primary appears only as citation marks.
export const academic: SlideTemplate = {
  id: "academic", revision: "academic@c4.1", mode: "paper", grid: "columns", maxBullets: 7, maxClosingSources: 8,
  background: { cover: "canvas", section: "canvas", content: "canvas", closing: "canvas", figure: "canvas" },
  slides: {
    cover: [
      { slot: "kicker", box: [64, 96, 1152, 24], style: "kicker", color: "ink-muted", on: "canvas" },
      { slot: "title", box: [64, 220, 1152, 120], style: "title", color: "ink", on: "canvas" },
      { slot: "rule", box: [64, 364, 74, 2], fill: "ink" },
      { slot: "subtitle", box: [64, 390, 1054, 36], style: "subheading", color: "ink", on: "canvas" },
      { slot: "meta", box: [64, 600, 858, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    section: [
      { slot: "index", box: [64, 236, 172, 48], style: "heading", color: "ink-subtle", on: "canvas" },
      { slot: "title", box: [64, 300, 1054, 60], style: "title", color: "ink", on: "canvas" },
      { slot: "desc", box: [64, 380, 760, 36], style: "body", color: "ink-muted", on: "canvas" },
    ],
    content: [
      { slot: "title", box: [64, 72, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "rule", box: [64, 132, 1152, 1], fill: "hairline-strong" },
      { slot: "bullets", box: [64, 160, 1152, 420], style: "small", color: "ink", on: "canvas" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    figure: [
      { slot: "title", box: [64, 72, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "rule", box: [64, 132, 1152, 1], fill: "hairline-strong" },
      { slot: "image", box: [64, 160, 662, 420], fit: "contain" },
      { slot: "bullets", box: [750, 160, 466, 420], style: "small", color: "ink", on: "canvas" },
      { slot: "caption", box: [64, 588, 662, 24], style: "caption", color: "ink-muted", on: "canvas" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    closing: [
      { slot: "title", box: [64, 120, 1054, 60], style: "title", color: "ink", on: "canvas" },
      { slot: "sources", box: [64, 200, 1152, 400], style: "small", color: "ink", on: "canvas" },
    ],
  },
  exportClaims: [
    { target: "slides", status: "NOT_RUN", condition: "SK03.7 Slides readback; the current plan refuses academic, and the hanging indent must read back as a paragraph indent with every reference intact" },
    { target: "pptx", status: "NOT_RUN", condition: "SK03.2 export-only adapter; the target face may rewrap titles, so the two-line title limit is re-measured on readback rather than assumed" },
  ],
  deviations: [
    "accent #274156 (navy) / accentStrong / accentSoft → ink roles (cover rule ink, section index ink-subtle): it is a new accent outside the canonical pair, and primary is reserved for source links, actions and chart-data marks (memo §1.2 Colors, C4)",
    "serif-for-title (Batang fallback) → the canonical per-script sans: serif titles remain a named, unapproved creative-zone extension (SK03_PROFILE font.serif), so no slot can name a face",
    "textFaint (cover meta, figure caption) → ink-subtle and ink-muted: the draft's paper textFaint is 2.455:1 on its background (memo §1.3)",
    "content footnote → the citation footer: the deck's footnotes are its source citations, so the footer carries them on every content and figure slide and an empty footnote never renders",
    "image slide → figure slide: the contain-fit figure (64,160,662,420) beside cited bullets (750,160,466,420), captioned 그림 n · source from the image's own source; cropping is refused by the lint",
    "cover affiliation/author/meta centered → left-aligned kicker (affiliation), subtitle (author) and meta: the contract has no alignment field, and the column grid is left-anchored",
    "widths snapped to column spans: cover title 992→1152 (x 144→64), cover meta 992→858, section index 160→172, section title 1000→1054, figure image 672→662 and body 760/456→750/466, closing title 1000→1054",
    "cover title 130→120 (two title lines, 44×1.35×2=118.8), section desc (64,380,760,36) added for the required DeckSpec field, caption 20→24, closing references 380→400 (at most 8 per slide)",
    "two-column (prior work / this work) and data (table + chart) slides are not migrated: no table or second bullet column is admitted yet, so a deck cannot ask for one (scoped admission)",
    "closing thanks line dropped: the closing slide is the reference list, and every cited source must fit on it",
  ],
};
