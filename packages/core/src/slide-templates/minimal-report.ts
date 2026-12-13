import type { SlideTemplate } from "../slide-template.js";

// minimal-report (SK03.5 / memo H1): the TEMPLATES.md composition, bound to canonical roles. Grid is the H1 draft
// geometry, not yet migrated to the 74px column lattice (that is not part of H1).
export const minimalReport: SlideTemplate = {
  id: "minimal-report", revision: "minimal-report@h1.2", mode: "paper", grid: "draft", maxBullets: 6, maxClosingSources: 8,
  background: { cover: "canvas", section: "canvas", content: "canvas", closing: "canvas" },
  slides: {
    cover: [
      { slot: "kicker", box: [64, 150, 700, 24], style: "kicker", color: "primary", on: "canvas" },
      { slot: "title", box: [64, 186, 900, 170], style: "display", color: "ink", on: "canvas" },
      { slot: "rule", box: [64, 372, 72, 3], fill: "primary" },
      { slot: "subtitle", box: [64, 396, 760, 64], style: "subheading", color: "ink-muted", on: "canvas" },
      { slot: "meta", box: [64, 620, 900, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    section: [
      { slot: "index", box: [64, 250, 200, 90], style: "display", color: "ink-subtle", on: "canvas" },
      { slot: "title", box: [64, 330, 1000, 60], style: "title", color: "ink", on: "canvas" },
      { slot: "desc", box: [64, 404, 800, 36], style: "body", color: "ink-muted", on: "canvas" },
    ],
    content: [
      { slot: "kicker", box: [64, 56, 600, 24], style: "kicker", color: "primary", on: "canvas" },
      { slot: "title", box: [64, 84, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "rule", box: [64, 148, 1152, 1], fill: "hairline" },
      { slot: "bullets", box: [64, 176, 1152, 440], style: "body", color: "ink", on: "canvas" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    closing: [
      { slot: "title", box: [64, 280, 1000, 60], style: "title", color: "ink", on: "canvas" },
      { slot: "sources", box: [64, 380, 1000, 288], style: "caption", color: "ink-muted", on: "canvas" },
    ],
  },
  exportClaims: [
    { target: "slides", status: "NOT_RUN", condition: "SK03.7 Slides readback; the draft's blanket 'loss ≈ none' is not claimed" },
    { target: "pptx", status: "NOT_RUN", condition: "SK03.2 export-only adapter; no readback has been run for this template" },
  ],
  deviations: [
    "kicker 20→24, section desc 32→36, footer 20→24: DESIGN.md Korean line heights (13px×1.7, 20px×1.7, 14px×1.7) do not fit the draft heights",
    "closing sources 160→288 with an 8px item gap and at most 8 sources per closing slide",
  ],
};
