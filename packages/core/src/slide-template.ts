import type { CompiledTokens } from "./slide-design.js";

// SK03 template contract (pattern set by SK03.8). A template is data: slot geometry on the 1280×720 canvas bound to
// canonical DESIGN.md roles only (memo §6.2). One module per template under slide-templates/, one registry line in
// slide-templates/index.ts. The renderer (slide-deck.ts) is shared; lintTemplate is the template's source/profile check.

export type Box = readonly [x: number, y: number, w: number, h: number];
export type TextStyle = "display" | "title" | "heading" | "subheading" | "body" | "small" | "caption" | "kicker" | "stat";
/** Which DeckSpec field a text slot shows. `index` on a content slide is its ordinal ("01"). */
export type SlotContent = "kicker" | "index" | "title" | "subtitle" | "meta" | "desc" | "bullets" | "footer" | "sources"
  | "stats" | "chart" | "takeaway" | "caption";
/** A second text pair inside the slot (a stat's label, a chart's category and value labels). */
export interface SlotLabel { style: TextStyle; color: string }
/** Each item of the slot sits on its own card: a surface fill with a role radius and no shadow (memo §1.2 Elevation). */
/** `border` (SK03.12): an optional 1px role outline, the no-shadow way to separate cards on a light surface. */
export interface SlotCard { fill: string; radius: string; border?: string }
export interface TextSlot {
  slot: SlotContent; box: Box; style: TextStyle; color: string; on: string;
  label?: SlotLabel; card?: SlotCard;
  /** Data-mark fill (chart bars): a scoped chart role, held to the 3:1 graphical-object contrast against `on`. */
  mark?: string;
}
export interface FillSlot { slot: string; box: Box; fill: string }
/** SK03.10: a source-bound raster (DeckSpec images). `cover` crops at the image's recorded focal point; `contain` never crops. */
export interface ImageSlot { slot: "image"; box: Box; fit: "cover" | "contain" }
export type SlotDef = TextSlot | FillSlot | ImageSlot;
export type CoreSlideType = "cover" | "section" | "content" | "closing";
/** `data` slides (source-bound stats and a chart) and `figure` slides (SK03.11: a contained, source-bound figure beside
 *  cited bullets) are admitted only by templates that define them. */
export type SlideType = CoreSlideType | "data" | "figure";
/** `status` is the target's own readback (live); `synthetic` is the plan's regression result, a separate evidence class. */
export interface ExportClaim {
  target: "slides" | "pptx"; status: "NOT_RUN"; condition: string;
  synthetic?: { result: "PASSED"; ref: string };
}

export interface SlideTemplate {
  id: string;
  revision: string;
  /** "ink" overlays DESIGN.md's roles-dark (SK03.13); a deck's mode must equal its template's. */
  mode: "paper" | "ink";
  /** "columns": every edge sits on the 74px/24px column lattice (or the canvas edge). "draft": H1 geometry, not migrated. */
  grid: "columns" | "draft";
  maxBullets: number;
  maxClosingSources: number;
  background: Readonly<Record<CoreSlideType, string>> & { readonly data?: string; readonly figure?: string };
  slides: Readonly<Record<CoreSlideType, readonly SlotDef[]>> & { readonly data?: readonly SlotDef[]; readonly figure?: readonly SlotDef[] };
  /** Claims are conditional on their target's own readback (SK03.7); nothing is claimed lossless in advance. */
  exportClaims: readonly ExportClaim[];
  /** SK03.13: the role of citation marks (caption-size source links), default primary; linted at 4.5:1 wherever they sit. */
  citation?: string;
  /** Recorded deviations from the TEMPLATES.md draft, each with its reason. */
  deviations: readonly string[];
}

export const isText = (s: SlotDef): s is TextSlot => "style" in s;
export const isImage = (s: SlotDef): s is ImageSlot => "fit" in s;
const overlaps = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const contains = (outer: Box, inner: Box) => inner[0] >= outer[0] && inner[1] >= outer[1]
  && inner[0] + inner[2] <= outer[0] + outer[2] && inner[1] + inner[3] <= outer[1] + outer[3];
const REQUIRED: Readonly<Record<SlideType, readonly SlotContent[]>> = {
  cover: ["kicker", "title", "subtitle", "meta"], section: ["index", "title", "desc"],
  content: ["title", "bullets", "footer"], closing: ["title", "sources"], data: ["title", "stats", "chart", "takeaway", "footer"],
  figure: ["title", "bullets", "caption", "footer"],
};
const LARGE: readonly TextStyle[] = ["display", "title", "heading", "subheading", "stat"]; // ≥24px in DESIGN.md
const COLUMN_STARTS = Array.from({ length: 12 }, (_, i) => 64 + i * 98);
const COLUMN_ENDS = COLUMN_STARTS.map(x => x + 74);
// The canvas edges count as lattice edges, so a full-height photo may bleed from 0 to a column end (SK03.10).
const LEFT_EDGES = [0, ...COLUMN_STARTS], RIGHT_EDGES = [...COLUMN_ENDS, 1280];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
}

/** Source/profile lint for a template: roles exist, slots fit the canvas (and grid), required slots exist, text pairs pass. */
export function lintTemplate(t: SlideTemplate, tokens: CompiledTokens): string[] {
  const vars = tokens.modes[t.mode].html, problems: string[] = [];
  const role = (where: string, r: string) => {
    const v = vars[`--slide-${r}`];
    if (v === undefined) problems.push(`${where}: role ${r} is not in the compiled profile`);
    return v;
  };
  const pair = (where: string, fgRole: string, onRole: string, min: number, what: string) => {
    const fg = role(where, fgRole), on = role(where, onRole);
    if (fg && on && /^#[0-9A-Fa-f]{6}$/.test(fg) && /^#[0-9A-Fa-f]{6}$/.test(on) && contrast(fg, on) < min)
      problems.push(`${where}: ${what}${fgRole} on ${onRole} is ${contrast(fg, on).toFixed(2)}:1, below ${min}:1`);
  };
  for (const type of Object.keys(REQUIRED) as SlideType[]) {
    const slots = t.slides[type], bg = t.background[type];
    if ((type === "data" || type === "figure") && slots === undefined && bg === undefined) continue; // not admitted by this template
    if (slots === undefined || bg === undefined) { problems.push(`${type}: slots and background must be declared together`); continue; }
    role(`${type} background`, bg);
    for (const need of REQUIRED[type]) if (!slots.some(s => isText(s) && s.slot === need)) problems.push(`${type}: missing ${need} slot`);
    if (type === "figure" && !slots.some(s => isImage(s) && s.fit === "contain")) problems.push(`${t.id}.figure: the figure image must be contain-fit (figures are never cropped)`);
    for (const s of slots) {
      const [x, y, w, h] = s.box, where = `${t.id}.${type}.${s.slot}`;
      if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1280 || y + h > 720) problems.push(`${where}: leaves the 1280×720 canvas`);
      if (t.grid === "columns" && (!LEFT_EDGES.includes(x) || !RIGHT_EDGES.includes(x + w)))
        problems.push(`${where}: ${x}..${x + w} is off the 74px column grid`);
      if (isImage(s)) continue;
      if (!isText(s)) { role(where, s.fill); continue; }
      // Text over a photo sits on an opaque band painted after the photo that holds the whole text box (no scrim: a
      // translucent overlay is not a contrast guarantee, memo C3).
      for (const image of slots.filter(isImage).filter(i => overlaps(i.box, s.box))) {
        const after = slots.slice(slots.indexOf(image) + 1);
        if (!after.some(f => !isText(f) && !isImage(f) && f.fill === s.on && contains(f.box, s.box)))
          problems.push(`${where}: text over the image ${image.slot} without an opaque band`);
      }
      if (s.on !== bg && s.card?.fill !== s.on && !slots.some(f => !isText(f) && !isImage(f) && f.fill === s.on))
        problems.push(`${where}: sits on ${s.on}, which nothing paints`);
      if (s.card) {
        role(where, s.card.radius);
        if (s.card.border !== undefined) role(where, s.card.border);
        if (s.slot !== "stats" && s.slot !== "bullets") problems.push(`${where}: only stats and bullets slots lay items out on cards`);
        // Card bullets (SK03.12): text sits on the card; span-4 and span-6 cards need the full 1152px content width.
        if (s.slot === "bullets" && s.on !== s.card.fill) problems.push(`${where}: card text sits on ${s.card.fill}, not ${s.on}`);
        if (s.slot === "bullets" && t.grid === "columns" && (x !== 64 || w !== 1152)) problems.push(`${where}: card bullets span the full 1152px content width`);
      }
      pair(where, s.color, s.on, LARGE.includes(s.style) ? 3 : 4.5, "");
      if (s.label) pair(where, s.label.color, s.on, LARGE.includes(s.label.style) ? 3 : 4.5, "label ");
      // Citation marks render inside bullets, stat labels and chart bar labels (every cite() call site), on the
      // effective surface: the card fill when items sit on cards, otherwise the slot's own surface.
      if (s.slot === "bullets" || s.slot === "stats" || s.slot === "chart") pair(where, t.citation ?? "primary", s.card?.fill ?? s.on, 4.5, "citation ");
      if (s.mark !== undefined) {
        if (!/^chart-\d$/.test(s.mark)) problems.push(`${where}: data mark ${s.mark} is not a scoped chart role`);
        pair(where, s.mark, s.on, 3, "mark ");
      }
      if ((s.slot === "chart") !== (s.mark !== undefined)) problems.push(`${where}: a chart slot and only a chart slot carries a data mark`);
    }
  }
  return problems;
}
