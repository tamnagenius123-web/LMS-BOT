import type { CompiledTokens } from "./slide-design.js";

// SK03 template contract (pattern set by SK03.8). A template is data: slot geometry on the 1280×720 canvas bound to
// canonical DESIGN.md roles only (memo §6.2). One module per template under slide-templates/, one registry line in
// slide-templates/index.ts. The renderer (slide-deck.ts) is shared; lintTemplate is the template's source/profile check.

export type Box = readonly [x: number, y: number, w: number, h: number];
export type TextStyle = "display" | "title" | "heading" | "subheading" | "body" | "caption" | "kicker";
/** Which DeckSpec field a text slot shows. `index` on a content slide is its ordinal ("01"). */
export type SlotContent = "kicker" | "index" | "title" | "subtitle" | "meta" | "desc" | "bullets" | "footer" | "sources";
export interface TextSlot { slot: SlotContent; box: Box; style: TextStyle; color: string; on: string }
export interface FillSlot { slot: string; box: Box; fill: string }
export type SlotDef = TextSlot | FillSlot;
export type SlideType = "cover" | "section" | "content" | "closing";
export interface ExportClaim { target: "slides" | "pptx"; status: "NOT_RUN"; condition: string }

export interface SlideTemplate {
  id: string;
  revision: string;
  mode: "paper";
  /** "columns": every edge sits on the 74px/24px column lattice (or the canvas edge). "draft": H1 geometry, not migrated. */
  grid: "columns" | "draft";
  maxBullets: number;
  maxClosingSources: number;
  background: Readonly<Record<SlideType, string>>;
  slides: Readonly<Record<SlideType, readonly SlotDef[]>>;
  /** Claims are conditional on their target's own readback (SK03.7); nothing is claimed lossless in advance. */
  exportClaims: readonly ExportClaim[];
  /** Recorded deviations from the TEMPLATES.md draft, each with its reason. */
  deviations: readonly string[];
}

export const isText = (s: SlotDef): s is TextSlot => "style" in s;
const REQUIRED: Readonly<Record<SlideType, readonly SlotContent[]>> = {
  cover: ["kicker", "title", "subtitle", "meta"], section: ["index", "title", "desc"],
  content: ["title", "bullets", "footer"], closing: ["title", "sources"],
};
const LARGE: readonly TextStyle[] = ["display", "title", "heading", "subheading"]; // ≥24px in DESIGN.md
const COLUMN_STARTS = Array.from({ length: 12 }, (_, i) => 64 + i * 98);
const COLUMN_ENDS = COLUMN_STARTS.map(x => x + 74);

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
  for (const type of Object.keys(REQUIRED) as SlideType[]) {
    const slots = t.slides[type], bg = t.background[type];
    role(`${type} background`, bg);
    for (const need of REQUIRED[type]) if (!slots.some(s => isText(s) && s.slot === need)) problems.push(`${type}: missing ${need} slot`);
    for (const s of slots) {
      const [x, y, w, h] = s.box, where = `${t.id}.${type}.${s.slot}`;
      if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1280 || y + h > 720) problems.push(`${where}: leaves the 1280×720 canvas`);
      const bleed = x === 0 && w === 1280;
      if (t.grid === "columns" && !bleed && (!COLUMN_STARTS.includes(x) || !COLUMN_ENDS.includes(x + w)))
        problems.push(`${where}: ${x}..${x + w} is off the 74px column grid`);
      if (!isText(s)) { role(where, s.fill); continue; }
      const fg = role(where, s.color), on = role(where, s.on);
      if (s.on !== bg && !slots.some(f => !isText(f) && f.fill === s.on)) problems.push(`${where}: sits on ${s.on}, which nothing paints`);
      if (fg && on && /^#[0-9A-Fa-f]{6}$/.test(fg) && /^#[0-9A-Fa-f]{6}$/.test(on)) {
        const min = LARGE.includes(s.style) ? 3 : 4.5, ratio = contrast(fg, on);
        if (ratio < min) problems.push(`${where}: ${s.color} on ${s.on} is ${ratio.toFixed(2)}:1, below ${min}:1`);
      }
    }
  }
  return problems;
}
