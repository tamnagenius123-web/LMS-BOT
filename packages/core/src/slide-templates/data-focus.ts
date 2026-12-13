import type { SlideTemplate } from "../slide-template.js";

// data-focus (SK03.9 / memo C2): migrated from the TEMPLATES.md draft per memo §6.2. Stats and a chart lead and prose
// interprets. Every number is source-bound (DataPoint.source); grouping uses the neutral surface ladder with the card
// radius and no shadow; the chart uses a scoped chart role with direct labels, so color is never the only distinction.
// Every edge sits on the 74px column lattice; primary appears only as citation marks and the chart-data mark.
export const dataFocus: SlideTemplate = {
  id: "data-focus", revision: "data-focus@c2.1", mode: "paper", grid: "columns", maxBullets: 4, maxClosingSources: 8,
  background: { cover: "canvas", section: "canvas", content: "canvas", closing: "canvas", data: "canvas" },
  slides: {
    cover: [
      { slot: "kicker", box: [64, 170, 760, 24], style: "kicker", color: "ink-muted", on: "canvas" },
      { slot: "title", box: [64, 206, 1054, 120], style: "title", color: "ink", on: "canvas" },
      { slot: "subtitle", box: [64, 350, 760, 40], style: "subheading", color: "ink-muted", on: "canvas" },
      { slot: "meta", box: [64, 620, 858, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    section: [
      { slot: "index", box: [64, 236, 172, 48], style: "heading", color: "ink-subtle", on: "canvas" },
      { slot: "title", box: [64, 300, 1054, 60], style: "title", color: "ink", on: "canvas" },
      { slot: "rule", box: [64, 380, 74, 3], fill: "ink" },
      { slot: "desc", box: [64, 404, 760, 36], style: "body", color: "ink-muted", on: "canvas" },
    ],
    content: [
      { slot: "title", box: [64, 84, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "bullets", box: [64, 176, 1152, 440], style: "body", color: "ink", on: "canvas" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    data: [
      { slot: "title", box: [64, 84, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "stats", box: [64, 160, 1152, 112], style: "stat", color: "ink", on: "surface-1",
        label: { style: "caption", color: "ink-muted" }, card: { fill: "surface-1", radius: "radius-card" } },
      { slot: "chart", box: [64, 296, 1152, 252], style: "small", color: "chart-label", on: "canvas",
        label: { style: "caption", color: "ink-muted" }, mark: "chart-1" },
      { slot: "takeaway", box: [64, 572, 1152, 52], style: "subheading", color: "ink-strong", on: "canvas" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    closing: [
      { slot: "title", box: [64, 260, 1054, 60], style: "title", color: "ink", on: "canvas" },
      { slot: "sources", box: [64, 360, 1054, 288], style: "caption", color: "ink-muted", on: "canvas" },
    ],
  },
  exportClaims: [
    { target: "slides", status: "NOT_RUN", condition: "SK03.7 Slides readback; the current plan refuses data-focus, and a chart must read back as the same values, labels, order and unit",
      synthetic: { result: "PASSED", ref: "tests/slides-export-templates.test.ts" } },
    { target: "pptx", status: "NOT_RUN", condition: "SK03.2 export-only adapter; a native chart is expected to keep data, kind and palette, with axis fonts and gridlines differing by target" },
  ],
  deviations: [
    "accent / accentStrong → ink hierarchy (kicker ink-muted, takeaway ink-strong, section rule ink): primary is reserved for source links, actions and chart-data marks (memo §1.2 Colors, C2)",
    "shadow sm on stat cards → none: grouping comes from the surface-1 card with the radius-card role (memo §1.2 Elevation: no shadow dependence)",
    "chart palette → the scoped chart-1 role on a single series, with each bar's category and value printed as text (color is never the only distinction)",
    "data slide: stats row (64,160,1152,112) added above a shortened chart (64,296,1152,252), so the stats a deck cites sit beside the chart they summarize; takeaway kept and required",
    "cover statRow and content statRow → moved to the data slide: summary content carries no source-bound numbers, and the template does not invent them",
    "two-column (chart + table) and image slides are not migrated: no table or media slot is admitted yet, so a deck cannot ask for one (scoped admission)",
    "widths snapped to column spans: kicker 700→760, cover title 1000→1054, meta 900→858, section rule 72→74, closing 1000→1054; cover subtitle (64,350,760,40), section index (64,236,172,48) and section desc (64,404,760,36) added for the required DeckSpec fields",
    "kicker 20→24, footer 20→24 and closing sources 180→288 (at most 8 per slide): DESIGN.md Korean line heights, and every cited source is listed",
    "numerals use the stat type role with tabular digits instead of a separate mono face: the stat role is the profile's numeric style",
    "chart-grow and count-up motion are not rendered: the renderer is static, so the final values are always what is shown",
  ],
};
