import type { SlideTemplate } from "../slide-template.js";

// photo-cover (SK03.10 / memo C3): migrated from the TEMPLATES.md draft per memo §6.2. Full/half-bleed source imagery
// with a recorded focal crop. Media admission is strict (slide-deck.ts validate): every image cites a deck source, is
// hash-pinned, keeps its focal point and is never upscaled; a photo slot without an image is refused, never filled with a
// decorative fallback. Text over a photo sits only on the opaque photo band (lintTemplate). No shadow; primary appears
// only as citation marks.
export const photoCover: SlideTemplate = {
  id: "photo-cover", revision: "photo-cover@c3.1", mode: "paper", grid: "columns", maxBullets: 4, maxClosingSources: 8,
  background: { cover: "canvas", section: "canvas", content: "canvas", closing: "canvas" },
  slides: {
    cover: [
      { slot: "image", box: [0, 0, 1280, 720], fit: "cover" },
      { slot: "band", box: [0, 440, 1280, 280], fill: "photo-band" },
      { slot: "kicker", box: [64, 462, 760, 24], style: "kicker", color: "photo-ink", on: "photo-band" },
      { slot: "title", box: [64, 494, 1152, 96], style: "display", color: "photo-ink", on: "photo-band" },
      { slot: "subtitle", box: [64, 598, 1054, 36], style: "subheading", color: "photo-ink", on: "photo-band" },
      { slot: "meta", box: [64, 650, 858, 24], style: "caption", color: "photo-ink", on: "photo-band" },
    ],
    section: [
      { slot: "image", box: [0, 0, 530, 720], fit: "cover" },
      { slot: "index", box: [554, 250, 172, 24], style: "kicker", color: "ink-muted", on: "canvas" },
      { slot: "title", box: [554, 290, 662, 120], style: "title", color: "ink", on: "canvas" },
      { slot: "desc", box: [554, 430, 662, 72], style: "body", color: "ink-muted", on: "canvas" },
    ],
    content: [
      { slot: "title", box: [64, 84, 1152, 48], style: "heading", color: "ink", on: "canvas" },
      { slot: "bullets", box: [64, 176, 662, 440], style: "body", color: "ink", on: "canvas" },
      { slot: "image", box: [750, 176, 466, 440], fit: "cover" },
      { slot: "footer", box: [64, 672, 1152, 24], style: "caption", color: "ink-subtle", on: "canvas" },
    ],
    closing: [
      { slot: "title", box: [64, 260, 1054, 60], style: "title", color: "ink", on: "canvas" },
      { slot: "sources", box: [64, 360, 1054, 288], style: "caption", color: "ink-muted", on: "canvas" },
    ],
  },
  exportClaims: [
    { target: "slides", status: "NOT_RUN", condition: "SK03.7 Slides readback; the current plan refuses image slots by name, and an exported photo must read back with the same bytes, crop and band" },
    { target: "pptx", status: "NOT_RUN", condition: "SK03.2 export-only adapter; the focal crop may land a few pixels differently per target, so the recorded focal x/y travels with the image and the crop is re-measured on readback" },
  ],
  deviations: [
    "accent (section index, kicker) → ink roles: ink-muted on canvas, photo-ink on the photo band; primary is reserved for source links, actions and chart-data marks (memo §1.2 Colors, C3)",
    "cover scrim (a 0.44 rgba band) → the opaque photo-band role at (0,440,1280,280): a translucent scrim is not a contrast guarantee (memo C3), and the lint refuses text over a photo without an opaque band",
    "closing full-bleed photo under a full scrim → a canvas closing that lists every source, the photos' sources included: same contrast reason, and the sources must stay legible",
    "ken-burns motion is not rendered: the renderer is static, so the poster is the first frame, i.e. the recorded focal crop",
    "widths snapped to column spans: cover kicker 800→760, title 1100→1152, meta 900→858; section photo 512→530 (bleed to the column-5 end) and its text column 576→554 with title 640→662 and desc 600→662; content bullets 672→662 and photo 760/456→750/466",
    "cover subtitle (64,598,1054,36) added for the required DeckSpec field; cover kicker 20→24, title 110→96 (one display line) and meta y 636→650 so the band holds four lines at DESIGN.md Korean line heights",
    "section index 30→24 (kicker), title 110→120 (two Korean title lines, 44×1.35×2=118.8) and desc 60→72 (two body lines)",
    "maxBullets 6→4: the bullet column is 662px beside the photo",
    "two-column, image-only and data slides are not migrated: no second image slot or image-beside-chart composition is admitted yet, so a deck cannot ask for one (scoped admission)",
    "every cover, section and content slide requires a source-bound image: the template has no stock or decorative fallback (memo C3)",
  ],
};
