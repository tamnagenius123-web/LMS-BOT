import type { CompiledTokens } from "./slide-design.js";
import { reportSlots, validateReportDeck, type Box, type ReportDeckSpec, type ReportSlot } from "./slide-deck.js";
import { SLIDE_TEMPLATES } from "./slide-templates/index.js";

// SK03.7 (memo E1) and SK03.15: a validated DeckSpec planned as Google Slides batchUpdate requests. Every deck
// element (page, slot, bullet, citation, listed source) becomes Slides requests, a named recorded loss, or both: the
// ledger lists each element, and assertNoSilentDrop refuses a plan that leaves one out. Geometry comes from the same
// reportSlots() the HTML renderer uses. Pure: no network; the Slides adapter sends the requests.

/** A Google Slides API batchUpdate request (presentations.batchUpdate `requests[]` item). */
export type SlidesRequest = Record<string, unknown>;

export type SlidesLossCode =
  /** DESIGN.md letter-spacing has no Slides text property. */
  | "tracking-dropped"
  /** The SK03 profile compiles no Slides font faces yet (tokens.$meta.unspecified): Slides uses its default family. */
  | "font-face-unspecified"
  /** CSS word-break: keep-all (Korean line breaking by word) has no Slides equivalent. */
  | "korean-line-break-differs"
  /** The HTML slot clips at its box (overflow: hidden); a Slides text box does not clip. */
  | "text-clipping-not-enforced"
  /** The HTML "–" bullet marker is drawn as text, not as a Slides bullet glyph. */
  | "bullet-marker-as-text"
  /** SK03.15b: a Slides ROUND_RECTANGLE keeps its own corner radius; the card's radius role cannot be set. */
  | "card-radius-approximated"
  /** SK03.15b: HTML card rows grow with their text; Slides cards are fixed boxes at the base row height. */
  | "card-height-fixed"
  /** SK03.15c: the bar chart is drawn as shapes and text, not a linked Sheets chart; its values are not editable as data. */
  | "chart-drawn-as-shapes";
export interface SlidesLoss { code: SlidesLossCode; element: string; detail: string }
export interface SlidesLedgerEntry { element: string; requests: number; losses: SlidesLossCode[] }
export interface SlidesExportPlan {
  title: string;
  /** Page size in EMU (16:9, 10in × 5.625in), matching the 1280×720 px canvas. */
  pageSize: { widthEmu: number; heightEmu: number };
  requests: SlidesRequest[];
  losses: SlidesLoss[];
  ledger: SlidesLedgerEntry[];
  /** Slides target values the profile leaves unspecified (tokens.$meta.unspecified), and how this plan handled each. */
  profileGaps: { path: string; handling: string }[];
}

const PAGE = { widthEmu: 9_144_000, heightEmu: 5_143_500 };
const EMU_PER_PX = PAGE.widthEmu / 1280; // 7143.75
const PT_PER_PX = 720 / 1280; // the 10in page is 720pt wide
const emu = (px: number) => ({ magnitude: Math.round(px * EMU_PER_PX), unit: "EMU" });
const script = (text: string) => /[ᄀ-ᇿ㄰-㆏가-힣]/.test(text) ? "ko" : "latin";

function rgb(hex: string) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`not a #RRGGBB color: ${hex}`);
  return { rgbColor: { red: parseInt(m[1]!, 16) / 255, green: parseInt(m[2]!, 16) / 255, blue: parseInt(m[3]!, 16) / 255 } };
}

/** Every element of a deck, in paint order: the set the ledger must cover. */
export function deckElements(deck: ReportDeckSpec): string[] {
  return deck.slides.flatMap(slide => [slide.id, ...reportSlots(slide, deck).flatMap(slot => {
    const id = `${slide.id}.${slot.name}`;
    if (slot.kind === "bullets") return [id, ...slot.bullets.flatMap((b, i) => [`${id}[${i}]`, ...b.sources.map(k => `${id}[${i}].cite.${k}`)])];
    if (slot.kind === "sources") return [id, ...slot.sources.map(src => `${id}.${src.key}`)];
    if (slot.kind === "stats") return [id, ...slot.stats.map((_, i) => `${id}[${i}]`)];
    if (slot.kind === "chart") return [id, ...slot.chart.bars.map((_, i) => `${id}[${i}]`)];
    return [id];
  })]);
}

export function planSlidesExport(deck: ReportDeckSpec, tokens: CompiledTokens): SlidesExportPlan {
  validateReportDeck(deck);
  // SK03.15: any registered template, in its own mode; slot kinds without a mapping are refused by name below.
  const template = SLIDE_TEMPLATES[deck.template]!, citation = template.citation ?? "primary";
  if (tokens.$meta.profile.contractVersion !== deck.profile.contractVersion || tokens.$meta.profile.sha256 !== deck.profile.sha256)
    throw new Error("compiled tokens come from a different profile than the deck pins");
  const mode = tokens.modes[deck.mode];
  const color = (role: string) => {
    const hex = mode.slides.colors[role];
    if (!hex) throw new Error(`the profile compiles no Slides color for role ${role}`);
    return rgb(hex);
  };
  const font = (type: string, text: string) => {
    const s = script(text), shorthand = mode.html[`--slide-${type}-${s}-font`];
    const m = shorthand ? /^(\d+) ([\d.]+)px\/([\d.]+) (.+)$/.exec(shorthand) : null;
    if (!m) throw new Error(`the profile compiles no ${type} type for ${s} text`);
    return { script: s, weight: Number(m[1]), sizePx: Number(m[2]), lineHeight: Number(m[3]),
      family: m[4]!.split(",")[0]!.trim(), tracking: mode.html[`--slide-${type}-${s}-tracking`] ?? "0" };
  };
  const requests: SlidesRequest[] = [], losses: SlidesLoss[] = [], ledger: SlidesLedgerEntry[] = [];
  const record = (element: string, from: number, codes: [SlidesLossCode, string][]) => {
    for (const [code, detail] of codes) losses.push({ code, element, detail });
    ledger.push({ element, requests: requests.length - from, losses: codes.map(([c]) => c) });
  };
  const box = (objectId: string, pageObjectId: string, shapeType: string, [x, y, w, h]: Box) => requests.push({ createShape: {
    objectId, shapeType, elementProperties: { pageObjectId, size: { width: emu(w), height: emu(h) },
      transform: { scaleX: 1, scaleY: 1, translateX: Math.round(x * EMU_PER_PX), translateY: Math.round(y * EMU_PER_PX), unit: "EMU" } } } });
  // Typography on a whole text box, and the losses that styling cannot carry.
  const typeset = (objectId: string, type: string, role: string, text: string): [SlidesLossCode, string][] => {
    const f = font(type, text);
    requests.push({ updateTextStyle: { objectId, textRange: { type: "ALL" }, fields: "fontSize,bold,foregroundColor",
      style: { fontSize: { magnitude: Math.round(f.sizePx * PT_PER_PX * 10) / 10, unit: "PT" }, bold: f.weight >= 600,
        foregroundColor: { opaqueColor: color(role) } } } });
    requests.push({ updateParagraphStyle: { objectId, textRange: { type: "ALL" }, fields: "lineSpacing",
      style: { lineSpacing: Math.round(f.lineHeight * 100) } } });
    const codes: [SlidesLossCode, string][] = [["font-face-unspecified", `${f.family} (${type}/${f.script}) is not compiled for Slides`],
      ["text-clipping-not-enforced", "the Slides text box does not clip overflowing text"]];
    if (!/^(0|0px|0em|normal)$/.test(f.tracking)) codes.push(["tracking-dropped", `letter-spacing ${f.tracking}`]);
    if (f.script === "ko") codes.push(["korean-line-break-differs", "keep-all word breaking is not available"]);
    return codes;
  };

  // A text box holding `text` then one "[n]" marker per cited key, typeset as a whole, the markers then superscript in the
  // citation role. Its requests (from `from`) and losses are recorded on `element`; citation styles get their own ledger
  // entries only where the deck lists them as elements (`citeElements`).
  const citedBox = (page: string, element: string, objectId: string, b: Box, text: string, keys: readonly string[],
    type: string, role: string, opts: { from: number; losses: [SlidesLossCode, string][]; citeElements: boolean; align?: string }) => {
    box(objectId, page, "TEXT_BOX", b);
    requests.push({ insertText: { objectId, insertionIndex: 0, text } });
    let full = text;
    const marks = keys.map(key => {
      const marker = `[${key.slice(1)}]`, at = full.length;
      requests.push({ insertText: { objectId, insertionIndex: at, text: marker } });
      full += marker;
      return { key, at, end: full.length };
    });
    const codes = [...opts.losses, ...typeset(objectId, type, role, full)];
    if (opts.align) requests.push({ updateParagraphStyle: { objectId, textRange: { type: "ALL" }, fields: "alignment", style: { alignment: opts.align } } });
    if (opts.citeElements) record(element, opts.from, codes);
    for (const m of marks) {
      const at = requests.length;
      requests.push({ updateTextStyle: { objectId, fields: "baselineOffset,foregroundColor",
        textRange: { type: "FIXED_RANGE", startIndex: m.at, endIndex: m.end },
        style: { baselineOffset: "SUPERSCRIPT", foregroundColor: { opaqueColor: color(citation) } } } });
      if (opts.citeElements) record(`${element}.cite.${m.key}`, at, []);
    }
    if (!opts.citeElements) record(element, opts.from, codes);
  };
  const shape = (objectId: string, page: string, kind: string, b: Box, fill: string, border?: string) => {
    box(objectId, page, kind, b);
    requests.push({ updateShapeProperties: { objectId,
      fields: border ? "shapeBackgroundFill.solidFill.color,outline.outlineFill.solidFill.color,outline.weight" : "shapeBackgroundFill.solidFill.color,outline.propertyState",
      shapeProperties: { shapeBackgroundFill: { solidFill: { color: color(fill) } }, outline: border
        ? { outlineFill: { solidFill: { color: color(border) } }, weight: { magnitude: 0.75, unit: "PT" } } : { propertyState: "NOT_RENDERED" } } } });
  };
  const radiusLoss = (radius: string): [SlidesLossCode, string] => ["card-radius-approximated", `the ${radius} role is not settable; Slides keeps its default corner`];

  for (const slide of deck.slides) {
    const page = `p_${slide.id}`, from = requests.length;
    requests.push({ createSlide: { objectId: page, slideLayoutReference: { predefinedLayout: "BLANK" } } });
    requests.push({ updatePageProperties: { objectId: page, fields: "pageBackgroundFill.solidFill.color",
      pageProperties: { pageBackgroundFill: { solidFill: { color: color(template.background[slide.type] ?? "canvas") } } } } });
    record(slide.id, from, []);
    for (const slot of reportSlots(slide, deck) as ReportSlot[]) {
      const id = `${slide.id}.${slot.name}`, objectId = `e_${slide.id}_${slot.name}`, start = requests.length;
      if (slot.kind === "rule") {
        box(objectId, page, "RECTANGLE", slot.box);
        requests.push({ updateShapeProperties: { objectId, fields: "shapeBackgroundFill.solidFill.color,outline.propertyState",
          shapeProperties: { shapeBackgroundFill: { solidFill: { color: color(slot.color) } }, outline: { propertyState: "NOT_RENDERED" } } } });
        record(id, start, []);
        continue;
      }
      // Named refusals: these slot kinds have no Slides mapping yet, and a plan must never drop them silently.
      if (slot.kind === "stats") {
        // SK03.15c: DATA_CSS stat cards — three equal columns with 24px gutters, value above its cited label.
        const [x0, y0, w0, h0] = slot.box, w = (w0 - 2 * 24) / 3;
        record(id, start, [["card-height-fixed", "stat cards keep the slot height; HTML centers their content vertically"]]);
        slot.stats.forEach((p, i) => {
          const before = requests.length, x = x0 + i * (w + 24);
          shape(`${objectId}_c${i}`, page, "ROUND_RECTANGLE", [x, y0, w, h0], slot.card.fill);
          citedBox(page, `${id}[${i}]`, `${objectId}_v${i}`, [x + 24, y0 + 4, w - 48, 76], `${p.value.toLocaleString("en-US")} ${p.unit}`, [],
            slot.type, slot.color, { from: before, losses: [radiusLoss(slot.card.radius)], citeElements: false });
          citedBox(page, `${id}[${i}]`, `${objectId}_l${i}`, [x + 24, y0 + 84, w - 48, 24], p.label, [p.source],
            slot.label.style, slot.label.color, { from: requests.length, losses: [], citeElements: false });
          ledger.splice(ledger.length - 2, 2, { element: `${id}[${i}]`, requests: requests.length - before,
            losses: ledger.slice(-2).flatMap(e => e.losses) });
        });
        continue;
      }
      if (slot.kind === "chart") {
        // SK03.15c: the chart label, then one row per bar (DATA_CSS grid 270px | track | 172px), vertically centered.
        const [x0, y0, w0, h0] = slot.box, { chart } = slot, max = Math.max(...chart.bars.map(b => b.value)) || 1;
        const rowH = 30, labelH = 24, gap = 8, total = labelH + chart.bars.length * (rowH + gap);
        const top = y0 + Math.max(0, (h0 - total) / 2), track = w0 - 270 - 172 - 2 * 24;
        citedBox(page, id, objectId, [x0, top, w0, labelH], `${chart.label} (${chart.unit})`, [], slot.label.style, slot.label.color,
          { from: start, losses: [["chart-drawn-as-shapes", "bars are drawn as shapes with their values as text, not a linked Sheets chart"]], citeElements: false });
        chart.bars.forEach((b, i) => {
          const before = requests.length, y = top + labelH + gap + i * (rowH + gap), width = track * b.value / max;
          citedBox(page, `${id}[${i}]`, `${objectId}_l${i}`, [x0, y, 270, rowH], b.label, [b.source], slot.type, slot.color,
            { from: before, losses: [], citeElements: false });
          if (width > 0) shape(`${objectId}_b${i}`, page, "RECTANGLE", [x0 + 270 + 24, y + (rowH - 20) / 2, width, 20], slot.mark);
          citedBox(page, `${id}[${i}]`, `${objectId}_v${i}`, [x0 + w0 - 172, y, 172, rowH], `${b.value.toLocaleString("en-US")} ${b.unit}`, [],
            slot.type, slot.color, { from: requests.length, losses: [], citeElements: false, align: "END" });
          ledger.splice(ledger.length - 2, 2, { element: `${id}[${i}]`, requests: requests.length - before,
            losses: ledger.slice(-2).flatMap(e => e.losses) });
        });
        continue;
      }
      if (slot.kind === "image") throw new Error("the Slides plan has no mapping for image slots");
      if (slot.kind === "bullets" && slot.card) {
        // SK03.15b: the CARD_CSS lattice — 3 across (2×2 for four), 24px gutters, base rows half the slot less a gutter,
        // 24px card padding — as one filled, outlined card per cited point with an inset text box.
        const card = slot.card, [x0, y0, w0, h0] = slot.box, gutter = 24, columns = slot.bullets.length === 4 ? 2 : 3;
        const w = (w0 - (columns - 1) * gutter) / columns, h = (h0 - gutter) / 2;
        record(id, start, [["card-height-fixed", "HTML card rows grow with their text; Slides cards keep the base row height"]]);
        slot.bullets.forEach((b, i) => {
          const before = requests.length, x = x0 + (i % columns) * (w + gutter), y = y0 + Math.floor(i / columns) * (h + gutter);
          shape(`${objectId}_c${i}`, page, "ROUND_RECTANGLE", [x, y, w, h], card.fill, card.border);
          citedBox(page, `${id}[${i}]`, `${objectId}_t${i}`, [x + gutter, y + gutter, w - 2 * gutter, h - 2 * gutter], b.text, b.sources,
            slot.type, slot.color, { from: before, losses: [radiusLoss(card.radius)], citeElements: true });
        });
        continue;
      }
      box(objectId, page, "TEXT_BOX", slot.box);
      if (slot.kind === "text") {
        requests.push({ insertText: { objectId, insertionIndex: 0, text: slot.text } });
        record(id, start, typeset(objectId, slot.type, slot.color, slot.text));
        continue;
      }
      // Lists: one inserted paragraph per item, then the list's typography, then each citation key as a superscript
      // marker in the primary color (styled after the whole-box typography so it is not overwritten).
      const lines = slot.kind === "bullets"
        ? slot.bullets.map((b, i) => ({ item: `${id}[${i}]`, text: `– ${b.text}`, cites: b.sources }))
        : slot.sources.map(src => ({ item: `${id}.${src.key}`, text: `[${src.key.slice(1)}] ${src.title} · ${src.locator} · ${src.artifactId}@${src.revisionId}`, cites: [] as readonly string[] }));
      let full = "";
      const cites: { element: string; start: number; end: number }[] = [];
      lines.forEach((line, i) => {
        const before = requests.length, piece = (i ? "\n" : "") + line.text;
        requests.push({ insertText: { objectId, insertionIndex: full.length, text: piece } });
        full += piece;
        for (const key of line.cites) {
          const marker = `[${key.slice(1)}]`;
          requests.push({ insertText: { objectId, insertionIndex: full.length, text: marker } });
          cites.push({ element: `${line.item}.cite.${key}`, start: full.length, end: full.length + marker.length });
          full += marker;
        }
        record(line.item, before, slot.kind === "bullets" ? [["bullet-marker-as-text", "the '–' marker is inserted as text"]] : []);
      });
      const typeFrom = requests.length, codes = typeset(objectId, slot.type, slot.color, full);
      ledger.push({ element: id, requests: (start === typeFrom ? 0 : 1) + (requests.length - typeFrom), losses: codes.map(([c]) => c) });
      for (const [code, detail] of codes) losses.push({ code, element: id, detail });
      for (const cite of cites) {
        const before = requests.length;
        requests.push({ updateTextStyle: { objectId, fields: "baselineOffset,foregroundColor",
          textRange: { type: "FIXED_RANGE", startIndex: cite.start, endIndex: cite.end },
          style: { baselineOffset: "SUPERSCRIPT", foregroundColor: { opaqueColor: color(citation) } } } });
        record(cite.element, before, []);
      }
    }
  }
  const cover = deck.slides.find(s => s.type === "cover");
  const handling: Record<string, string> = {
    "targets.slides.geometry": "positions and sizes scaled from the 1280×720 HTML canvas (7143.75 EMU/px; type at 0.5625 pt/px)",
    "font.targets.slides.face": "no font family is set; Slides uses its default (recorded per text element as font-face-unspecified)",
  };
  const profileGaps = tokens.$meta.unspecified.filter(path => path.includes("slides"))
    .map(path => ({ path, handling: handling[path] ?? "not used by this plan" }));
  return { title: cover?.type === "cover" ? cover.title : "LMS-BOT deck", pageSize: PAGE, requests, losses, ledger, profileGaps };
}

/** Refuses a plan whose ledger misses a deck element or covers one with neither a request nor a recorded loss. */
export function assertNoSilentDrop(deck: ReportDeckSpec, plan: SlidesExportPlan): void {
  const covered = new Map(plan.ledger.map(e => [e.element, e]));
  for (const element of deckElements(deck)) {
    const entry = covered.get(element);
    if (!entry) throw new Error(`deck element ${element} has no Slides mapping and no recorded loss`);
    if (entry.requests === 0 && entry.losses.length === 0) throw new Error(`deck element ${element} maps to nothing`);
  }
  for (const loss of plan.losses) if (!covered.has(loss.element)) throw new Error(`loss for unknown element ${loss.element}`);
}
