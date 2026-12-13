import type { SlideTemplate } from "../slide-template.js";

// dark-keynote (SK03.13 / memo C6): migrated from the TEMPLATES.md draft per memo §6.2. The ink-mode composition is
// kept — text held in the lower-left safe zone of a poster-first cover, large hierarchy on the dark canvas — on
// DESIGN.md's roles-dark remap with no shadow and no 3D: the first live deck must read completely as a static poster.
export const darkKeynote: SlideTemplate = {
  id: "dark-keynote", revision: "dark-keynote@c6.1", mode: "ink", grid: "columns", maxBullets: 6, maxClosingSources: 8,
  citation: "ink-strong",
  background: { cover: "canvas", section: "canvas", content: "canvas", closing: "canvas" },
  slides: {
    cover: [
      { slot: "kicker", box: [64, 380, 760, 24], style: "kicker", color: "ink-muted", on: "canvas" },
      { slot: "title", box: [64, 412, 1054, 130], style: "display", color: "ink-strong", on: "canvas" },
      { slot: "subtitle", box: [64, 556, 760, 40], style: "subheading", color: "ink-muted", on: "canvas" },
      { slot: "meta", box: [64, 620, 858, 24], style: "caption", color: "ink-muted", on: "canvas" },
    ],
    section: [
      { slot: "index", box: [64, 256, 172, 24], style: "kicker", color: "ink-muted", on: "canvas" },
      { slot: "title", box: [64, 296, 1054, 60], style: "title", color: "ink-strong", on: "canvas" },
      { slot: "rule", box: [64, 380, 74, 3], fill: "hairline-strong" },
      { slot: "desc", box: [64, 404, 760, 36], style: "body", color: "ink-muted", on: "canvas" },
    ],
    content: [
      { slot: "kicker", box: [64, 56, 564, 24], style: "kicker", color: "ink-muted", on: "canvas" },
      { slot: "title", box: [64, 84, 1152, 48], style: "heading", color: "ink-strong", on: "canvas" },
      { slot: "bullets", box: [64, 176, 1152, 440], style: "body", color: "ink", on: "canvas" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-muted", on: "canvas" },
    ],
    closing: [
      { slot: "title", box: [64, 290, 1054, 70], style: "title", color: "ink-strong", on: "canvas" },
      { slot: "sources", box: [64, 384, 1054, 288], style: "caption", color: "ink-muted", on: "canvas" },
    ],
  },
  exportClaims: [
    { target: "slides", status: "NOT_RUN", condition: "SK03.7 Slides readback of the ink page background and every ink text role (the SK03.15 plan maps them; no live readback has run)",
      synthetic: { result: "PASSED", ref: "tests/slides-export-templates.test.ts" } },
    { target: "pptx", status: "NOT_RUN", condition: "SK03.2 export-only adapter; the draft's claim that dark surfaces export without loss is not assumed — font and tracking losses still apply and must be read back" },
  ],
  deviations: [
    "accent default-ink (#6E9BFF family) removed: it substitutes a new primary (memo C6); kickers and the section index use ink-muted, emphasis uses ink-strong",
    "source citations use ink-strong, not primary: primary #4F46E5 on the ink canvas is 3.09:1, below 4.5:1 for caption-size marks (roles-dark does not override primary; an owner-level override is flagged, not taken here)",
    "section rule accent → hairline-strong: no primary used for decoration",
    "cover hero3d (scene-orbit) and scrim removed: the first live deck needs no 3D and no source poster is admitted, so the cover is the plain ink canvas; the text keeps the draft's lower-left safe zone (y 380..644)",
    "cover subtitle added (64,556,760,40): the DeckSpec subtitle must stay visible; kicker 430→380 and title 462→412 (130px high) to make room above meta at 620",
    "two-column (object3d), image (ken-burns) and data (chart + data3d) layouts not migrated: no 3D or source poster is admitted, and dark-keynote defines no data slide, so scoped admission refuses one",
    "widths snapped to column spans: kicker 800→760 and 600→564, title 1100→1054 and 1050→1054, meta 900→858, section index 200→172, rule 72→74",
    "kicker, section index and footer heights 20/30→24: DESIGN.md Korean line heights; section desc added (64,404,760,36) for the coverage statement",
    "closing meta → sources slot (1054×288, at most 8 per slide): every cited source is listed",
    "fade-up motion and fade transition are not rendered: the renderer is static, so nothing depends on motion",
  ],
};
