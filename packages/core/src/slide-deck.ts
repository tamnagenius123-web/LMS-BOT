import type { EvidenceRef } from "../../contracts/src/artifacts.js";
import type { StudySummary } from "../../contracts/src/study-summary.js";
import type { CompiledTokens } from "./slide-design.js";
import { resolveDeckProfile, type ProfilePin } from "./slide-profile.js";
import { isImage, isText, type Box, type SlideTemplate, type SlotCard, type SlotLabel } from "./slide-template.js";
import { SLIDE_TEMPLATES } from "./slide-templates/index.js";

// SK03.5 (memo H1) and SK03.8+ (memo C*): a course-source DeckSpec rendered through a registered template
// (slide-templates/) with the profile compiled from DESIGN.md. Templates are data bound to canonical roles; this file
// is the one shared renderer, so a template migration never edits it.

/** Kept for SK03.5 callers: the minimal-report revision. */
export const MINIMAL_REPORT_REVISION = SLIDE_TEMPLATES["minimal-report"]!.revision;
export interface ReportSource { key: string; title: string; artifactId: string; revisionId: string; locator: string }
export interface ReportBullet { text: string; sources: readonly string[] }
/** A source-bound number (SK03.9): its value, unit and label come from the cited source, never from the template. */
export interface DataPoint { label: string; value: number; unit: string; source: string }
export interface DataChart { kind: "bar"; label: string; unit: string; bars: readonly DataPoint[] }
/** SK03.10: a raster the deck shows. It cites a deck source (no stock or decorative image), is pinned by its bytes' sha256,
 *  and records the focal point a `cover` crop keeps. Width/height are the file's pixel size; a slot never upscales it. */
export interface DeckImage {
  key: string; src: string; width: number; height: number; sha256: string;
  focal: { x: number; y: number } | null; source: string; alt: string;
}
/** `image` names a DeckImage; it is required exactly where the template's slide composition has an image slot. */
type Pictured = { image?: string };
export type ReportSlide =
  | { id: string; type: "cover"; kicker: string; title: string; subtitle: string; meta: string } & Pictured
  | { id: string; type: "section"; index: string; title: string; desc: string } & Pictured
  | { id: string; type: "content"; kicker: string; title: string; bullets: readonly ReportBullet[] } & Pictured
  | { id: string; type: "closing"; title: string; sources: readonly string[] } & Pictured
  | { id: string; type: "data"; title: string; stats: readonly DataPoint[]; chart: DataChart; takeaway: string }
  | { id: string; type: "figure"; title: string; bullets: readonly ReportBullet[] } & Pictured;
const MAX_STATS = 3, MIN_BARS = 2, MAX_BARS = 6;
export interface ReportDeckSpec {
  profile: ProfilePin;
  /** A key of SLIDE_TEMPLATES; the revision pins that template's exact geometry. */
  template: string;
  templateRevision: string;
  mode: "paper" | "ink";
  sources: readonly ReportSource[];
  slides: readonly ReportSlide[];
  images?: readonly DeckImage[];
}

function templateOf(id: string): SlideTemplate {
  const t = Object.hasOwn(SLIDE_TEMPLATES, id) ? SLIDE_TEMPLATES[id] : undefined;
  if (!t) throw new Error(`unknown SK03 template ${id}`);
  return t;
}
const locatorOf = (ref: EvidenceRef): string => {
  const a = ref.anchor;
  if (a.kind === "page") return `p. ${a.page}`;
  if (a.kind === "time") {
    const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    return `${mmss(a.startSeconds)}–${mmss(a.endSeconds)}`;
  }
  return a.kind === "span" ? `chars ${a.start}–${a.end}` : "whole source";
};

/** One citation registry per deck: each distinct cited anchor becomes a numbered source, in first-cited order. */
export function sourceRegistry(sourceTitles: Readonly<Record<string, string>>) {
  const sources: ReportSource[] = [], keyOf = new Map<string, string>();
  const cite = (ref: EvidenceRef): string => {
    const id = JSON.stringify([ref.artifactId, ref.revisionId, ref.anchor]);
    let key = keyOf.get(id);
    if (!key) {
      const title = Object.hasOwn(sourceTitles, ref.artifactId) ? sourceTitles[ref.artifactId] : undefined;
      if (!title) throw new Error(`no title for cited source ${ref.artifactId}`);
      key = `S${sources.length + 1}`;
      keyOf.set(id, key);
      sources.push({ key, title, artifactId: ref.artifactId, revisionId: ref.revisionId, locator: locatorOf(ref) });
    }
    return key;
  };
  return { sources, cite };
}

/** Content slides for one titled group of bullets, split at the template's bullet limit. */
export function contentSlides(idPrefix: string, kicker: string, title: string, bullets: readonly ReportBullet[], maxBullets: number): ReportSlide[] {
  const parts = Math.ceil(bullets.length / maxBullets);
  return Array.from({ length: parts }, (_, i): ReportSlide => ({ id: `${idPrefix}-${i + 1}`, type: "content", kicker,
    title: parts > 1 ? `${title} (${i + 1}/${parts})` : title, bullets: bullets.slice(i * maxBullets, (i + 1) * maxBullets) }));
}

/** Closing slides that list every source key, split at the template's closing limit. */
export function closingSlides(sources: readonly ReportSource[], maxClosingSources: number): ReportSlide[] {
  const pages = Math.ceil(sources.length / maxClosingSources);
  return Array.from({ length: pages }, (_, i): ReportSlide => ({ id: `closing-${i + 1}`,
    type: "closing", title: pages > 1 ? `출처 (${i + 1}/${pages})` : "출처",
    sources: sources.slice(i * maxClosingSources, (i + 1) * maxClosingSources).map(s => s.key) }));
}

/** The registered template a deck names; throws for an unknown id. */
export const reportTemplate = (id: string): SlideTemplate => templateOf(id);

/** Outline an SK04 study summary into a minimal-report deck; every bullet keeps its source anchors as citations. */
export function deckFromSummary(summary: StudySummary, input: {
  profile: ProfilePin; course: string; title: string; subtitle: string; meta: string; sourceTitles: Readonly<Record<string, string>>;
  template?: string;
}): ReportDeckSpec {
  const template = templateOf(input.template ?? "minimal-report");
  if (!summary.points.length) throw new Error("a deck needs at least one summary point");
  const { sources, cite } = sourceRegistry(input.sourceTitles);
  const bullets = summary.points.map(point => {
    if (!point.anchors.length) throw new Error("an uncited summary point cannot become a slide bullet");
    return { text: point.text, sources: [...new Set(point.anchors.map(cite))] };
  });
  const content = contentSlides("content", input.course, input.title, bullets, template.maxBullets);
  // The coverage statement travels with the deck so a partial source is never presented as the whole.
  const desc = summary.coverage.complete ? "원문 전체를 근거로 정리했습니다."
    : `원문 일부만 근거로 정리했습니다. 빠진 구간: ${summary.coverage.missing.join(", ")}`;
  return { profile: input.profile, template: template.id, templateRevision: template.revision, mode: template.mode, sources,
    slides: [
      { id: "cover", type: "cover", kicker: input.course, title: input.title, subtitle: input.subtitle, meta: input.meta },
      { id: "section-1", type: "section", index: "01", title: "핵심 정리", desc },
      ...content,
      ...closingSlides(sources, template.maxClosingSources),
    ] };
}

export function validateReportDeck(deck: ReportDeckSpec): void {
  resolveDeckProfile(deck);
  const template = templateOf(deck.template);
  if (deck.templateRevision !== template.revision || deck.mode !== template.mode)
    throw new Error(`deck pins ${deck.templateRevision} (${deck.mode}); the registered template is ${template.revision} (${template.mode})`);
  const MAX_BULLETS = template.maxBullets, MAX_CLOSING_SOURCES = template.maxClosingSources;
  if (new Set(deck.slides.map(s => s.id)).size !== deck.slides.length) throw new Error("slide ids must be unique");
  const keys = new Set(deck.sources.map(s => s.key));
  if (keys.size !== deck.sources.length) throw new Error("source keys must be unique");
  const cited = new Set<string>(), images = deck.images ?? [];
  if (new Set(images.map(i => i.key)).size !== images.length) throw new Error("image keys must be unique");
  for (const slide of deck.slides) {
    // Scoped admission first: a slide type the template does not define is refused before anything it carries is checked.
    if (slide.type === "figure" && !template.slides.figure) throw new Error(`template ${template.id} does not admit figure slides`);
    // Media admission (SK03.10): a slot is filled only by a source-bound image at or above its size, never by a fallback.
    const slot = (template.slides[slide.type] ?? []).find(isImage), key = "image" in slide ? slide.image : undefined;
    if (key !== undefined && !slot) throw new Error(`${template.id} has no image slot on ${slide.type}`);
    if (slot && key === undefined) throw new Error(`${slide.id} needs a source image: ${template.id} has no decorative fallback`);
    if (slot && key !== undefined) {
      const image = images.find(i => i.key === key);
      if (!image) throw new Error(`unknown image ${key}`);
      const [, , w, h] = slot.box, where = `image ${image.key}`;
      if (!keys.has(image.source)) throw new Error(`${where} cites unknown source ${image.source}`);
      if (!/^[0-9a-f]{64}$/.test(image.sha256)) throw new Error(`${where} needs a sha256 of its bytes`);
      if (!image.src.trim() || !image.alt.trim()) throw new Error(`${where} needs alt text and a src`);
      const f = image.focal;
      if (slot.fit === "cover" && (!f || !(f.x >= 0 && f.x <= 1 && f.y >= 0 && f.y <= 1)))
        throw new Error(`${where} needs a focal point in [0,1] for a cover crop`);
      // cover scales by max(w/W, h/H) and contain by min(w/W, h/H); either way the scale must stay ≤ 1.
      const fits = slot.fit === "cover" ? image.width >= w && image.height >= h : image.width >= w || image.height >= h;
      if (!fits) throw new Error(`${where} is ${image.width}×${image.height}, smaller than its ${w}×${h} slot`);
      cited.add(image.source);
    }
    if (slide.type === "content" || slide.type === "figure") {
      if (!slide.bullets.length || slide.bullets.length > MAX_BULLETS) throw new Error(`a content slide holds 1..${MAX_BULLETS} bullets`);
      for (const b of slide.bullets) {
        if (!b.sources.length) throw new Error("every content bullet cites a source");
        for (const k of b.sources) { if (!keys.has(k)) throw new Error(`unknown source ${k}`); cited.add(k); }
      }
    }
    if (slide.type === "data") {
      // Scoped admission: stats and charts render only where the template defines a data slide.
      if (!template.slides.data) throw new Error(`template ${template.id} does not admit data slides`);
      if (!slide.stats.length || slide.stats.length > MAX_STATS) throw new Error(`a data slide holds 1..${MAX_STATS} stats`);
      const { bars } = slide.chart;
      if (slide.chart.kind !== "bar" || bars.length < MIN_BARS || bars.length > MAX_BARS)
        throw new Error(`a data slide charts ${MIN_BARS}..${MAX_BARS} bars`);
      if (!slide.takeaway.trim() || !slide.chart.label.trim()) throw new Error("a data slide states its chart label and a one-line takeaway");
      if (bars.some(b => b.unit !== slide.chart.unit || b.value < 0)) throw new Error("chart bars share the chart unit and start from zero");
      for (const p of [...slide.stats, ...bars]) {
        if (!Number.isFinite(p.value) || !p.label.trim() || !p.unit.trim()) throw new Error("every data point has a finite value, a unit and a label");
        if (!keys.has(p.source)) throw new Error(`unknown source ${p.source}`);
        cited.add(p.source);
      }
    }
  }
  const listed = deck.slides.flatMap(s => s.type === "closing" ? s.sources : []);
  if (deck.slides.some(s => s.type === "closing" && (!s.sources.length || s.sources.length > MAX_CLOSING_SOURCES)))
    throw new Error(`a closing slide lists 1..${MAX_CLOSING_SOURCES} sources`);
  if (!listed.length || [...cited].some(k => !listed.includes(k)))
    throw new Error("the closing slides list every cited source");
}

// ---------- slots and render ----------
export type { Box } from "./slide-template.js";
const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const script = (text: string) => /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/.test(text) ? "ko" : "latin";
const pos = ([x, y, w, h]: Box) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;

/** One placed slot of a slide: the single geometry and content source for every target (the HTML renderer below and
 *  the Google Slides plan in slides-export-plan.ts), resolved from the deck's registered template. Order is paint order. */
export type ReportSlot =
  | { kind: "text"; name: string; box: Box; type: string; color: string; text: string }
  | { kind: "rule"; name: string; box: Box; color: string }
  | { kind: "bullets"; name: string; box: Box; type: string; color: string; bullets: readonly ReportBullet[]; card?: SlotCard }
  | { kind: "sources"; name: string; box: Box; type: string; color: string; sources: readonly ReportSource[] }
  | { kind: "stats"; name: string; box: Box; type: string; color: string; label: SlotLabel; card: SlotCard; stats: readonly DataPoint[] }
  | { kind: "chart"; name: string; box: Box; type: string; color: string; label: SlotLabel; mark: string; chart: DataChart }
  | { kind: "image"; name: string; box: Box; fit: "cover" | "contain"; image: DeckImage };

export function reportSlots(slide: ReportSlide, deck: ReportDeckSpec): ReportSlot[] {
  const template = templateOf(deck.template), defs = template.slides[slide.type];
  // A slide type without a composition is refused, never skipped (no target may silently drop a slide).
  if (!defs) throw new Error(`${template.id} has no composition for slide type ${slide.type}`);
  const source = (k: string) => deck.sources.find(s => s.key === k)!;
  return defs.map((def): ReportSlot => {
    if (isImage(def)) {
      const key = "image" in slide ? slide.image : undefined, image = deck.images?.find(i => i.key === key);
      if (!image) throw new Error(`${template.id}.${slide.type}.image has no deck image`);
      return { kind: "image", name: def.slot, box: def.box, fit: def.fit, image };
    }
    if (!isText(def)) return { kind: "rule", name: def.slot, box: def.box, color: def.fill };
    const base = { name: def.slot, box: def.box, type: def.style, color: def.color };
    if (def.slot === "caption" && slide.type === "figure") {
      // The caption is derived from the image's source, never free text: "그림 n · <source title> <locator>".
      const image = deck.images?.find(i => i.key === slide.image), src = image && source(image.source);
      if (!src) throw new Error(`${slide.id} has no source-bound figure to caption`);
      const n = deck.slides.slice(0, deck.slides.indexOf(slide) + 1).filter(x => x.type === "figure").length;
      return { kind: "text", ...base, text: `그림 ${n} · ${src.title} ${src.locator}` };
    }
    if (def.slot === "bullets" && (slide.type === "content" || slide.type === "figure"))
      return { kind: "bullets", ...base, bullets: slide.bullets, ...def.card ? { card: def.card } : {} };
    if (def.slot === "sources" && slide.type === "closing") return { kind: "sources", ...base, sources: slide.sources.map(source) };
    if (def.slot === "index" && slide.type === "content") {
      const n = String(deck.slides.slice(0, deck.slides.indexOf(slide) + 1).filter(x => x.type === "content").length).padStart(2, "0");
      return { kind: "text", ...base, text: n };
    }
    if (def.slot === "stats" && slide.type === "data")
      return { kind: "stats", ...base, label: def.label ?? { style: def.style, color: def.color }, card: def.card ?? { fill: def.on, radius: "radius-none" }, stats: slide.stats };
    if (def.slot === "chart" && slide.type === "data" && def.mark !== undefined)
      return { kind: "chart", ...base, label: def.label ?? { style: def.style, color: def.color }, mark: def.mark, chart: slide.chart };
    if (def.slot === "footer" && (slide.type === "content" || slide.type === "data" || slide.type === "figure")) {
      // Grouped by source so the footer stays one line: "출처 · title: [1] p. 1, [2] p. 2".
      const byTitle = new Map<string, string[]>();
      const keys = slide.type !== "data" ? slide.bullets.flatMap(b => b.sources) : [...slide.stats, ...slide.chart.bars].map(p => p.source);
      for (const k of new Set(keys))
        byTitle.set(source(k).title, [...byTitle.get(source(k).title) ?? [], `[${k.slice(1)}] ${source(k).locator}`]);
      return { kind: "text", ...base, text: "출처 · " + [...byTitle].map(([title, refs]) => `${title}: ${refs.join(", ")}`).join(" · ") };
    }
    const value = (slide as Record<string, unknown>)[def.slot];
    if (typeof value !== "string") throw new Error(`${template.id}.${slide.type}.${def.slot} has no DeckSpec field`);
    return { kind: "text", ...base, text: value };
  });
}

const role = (style: string, color: string, plain: string) =>
  `font:var(--slide-${style}-${script(plain)}-font);letter-spacing:var(--slide-${style}-${script(plain)}-tracking);color:var(--slide-${color});`;
const num = (p: DataPoint) => `${p.value.toLocaleString("en-US")} ${p.unit}`;

function renderSlide(slide: ReportSlide, deck: ReportDeckSpec): string {
  const cite = (k: string) => `<sup class="cite" data-cite="${esc(k)}">[${esc(k.slice(1))}]</sup>`;
  const point = (p: DataPoint, inner: string, style = "") =>
    `<div class="point" data-point data-source="${esc(p.source)}" data-value="${p.value}"${style && ` style="${style}"`}>${inner}</div>`;
  const text = (s: Exclude<ReportSlot, { kind: "rule" | "image" }>, inner: string, plain: string) => `<div class="slot" data-slot="${s.name}" style="${pos(s.box)}`
    + `font:var(--slide-${s.type}-${script(plain)}-font);letter-spacing:var(--slide-${s.type}-${script(plain)}-tracking);color:var(--slide-${s.color});">${inner}</div>`;
  const slots = reportSlots(slide, deck).map(s => {
    switch (s.kind) {
      case "rule": return `<div class="slot" data-slot="${s.name}" style="${pos(s.box)}background:var(--slide-${s.color})"></div>`;
      case "image": {
        // Inline styles only, so a deck without images renders byte-identically to before SK03.10.
        const at = s.image.focal ? `${s.image.focal.x * 100}% ${s.image.focal.y * 100}%` : "50% 50%";
        return `<div class="slot" data-slot="${s.name}" style="${pos(s.box)}"><img data-image="${esc(s.image.key)}" data-sha256="${s.image.sha256}"`
          + ` src="${esc(s.image.src)}" alt="${esc(s.image.alt)}" style="display:block;width:100%;height:100%;object-fit:${s.fit};object-position:${at}"></div>`;
      }
      case "text": return text(s, esc(s.text), s.text);
      case "bullets": if (s.card) {
        // SK03.12 card bullets: one bordered card per cited point, three across (2×2 for four); see CARD_CSS.
        const card = s.card;
        return text(s, `<ol class="cards" data-columns="${s.bullets.length === 4 ? 2 : 3}">${s.bullets.map(b => `<li data-sources="${esc(b.sources.join(" "))}" `
          + `style="background:var(--slide-${card.fill});border-radius:var(--slide-${card.radius})${card.border ? `;border:1px solid var(--slide-${card.border})` : ""}">`
          + `${esc(b.text)}${b.sources.map(cite).join("")}</li>`).join("")}</ol>`, s.bullets.map(b => b.text).join(""));
      } else return text(s, `<ul>${s.bullets.map(b =>
        `<li data-sources="${esc(b.sources.join(" "))}">${esc(b.text)}${b.sources.map(cite).join("")}</li>`).join("")}</ul>`, s.bullets.map(b => b.text).join(""));
      case "sources": return text(s, `<ol class="sources">${s.sources.map(src => `<li data-source="${esc(src.key)}">[${esc(src.key.slice(1))}] `
        + `${esc(src.title)} · ${esc(src.locator)} · ${esc(src.artifactId)}@${esc(src.revisionId)}</li>`).join("")}</ol>`, s.sources.map(src => src.title).join(""));
      case "stats": return text(s, `<div class="stats">${s.stats.map(p => point(p, `<span class="value">${esc(num(p))}</span>`
        + `<span class="label" style="${role(s.label.style, s.label.color, p.label)}">${esc(p.label)}${cite(p.source)}</span>`,
        `background:var(--slide-${s.card.fill});border-radius:var(--slide-${s.card.radius})`)).join("")}</div>`, "0");
      case "chart": {
        // One series: the bar color carries no meaning on its own; every bar has its category and value as text.
        const { chart } = s, max = Math.max(...chart.bars.map(b => b.value)) || 1;
        return text(s, `<div class="chart" role="img" aria-label="${esc(`${chart.label} (${chart.unit})`)}">`
          + `<div class="chart-label" style="${role(s.label.style, s.label.color, chart.label)}">${esc(chart.label)} (${esc(chart.unit)})</div>`
          + chart.bars.map(b => point(b, `<span class="bar-label">${esc(b.label)}${cite(b.source)}</span><span class="track">`
            + `<span class="bar" style="width:${(b.value / max * 100).toFixed(2)}%;background:var(--slide-${s.mark})"></span></span>`
            + `<span class="bar-value">${esc(num(b))}</span>`)).join("") + "</div>", chart.bars.map(b => b.label).join(""));
      }
    }
  }).join("");
  const bg = templateOf(deck.template).background[slide.type];
  return `<section class="slide" data-slide="${esc(slide.id)}" data-type="${slide.type}"${bg === "canvas" ? "" : ` style="background:var(--slide-${bg})"`}>${slots}</section>`;
}

/** Renders a validated deck through its registered template with tokens compiled from the profile the deck pins. */
/** `fontFaceCss` (slide-fonts.ts) declares the stack faces from local files; without it the browser falls back. */
export function renderReportDeck(deck: ReportDeckSpec, tokens: CompiledTokens, fontFaceCss = ""): string {
  validateReportDeck(deck);
  if (tokens.$meta.profile.contractVersion !== deck.profile.contractVersion || tokens.$meta.profile.sha256 !== deck.profile.sha256)
    throw new Error("compiled tokens come from a different profile than the deck pins");
  const cover = deck.slides.find((s): s is Extract<ReportSlide, { type: "cover" }> => s.type === "cover");
  const vars = Object.entries(tokens.modes[deck.mode].html).map(([k, v]) => `${k}:${v}`).join(";");
  const css = `${fontFaceCss}:root{${vars}}*{box-sizing:border-box;margin:0;padding:0}body{background:var(--slide-canvas-alt)}`
    + `.slide{position:relative;width:var(--slide-width);height:var(--slide-height);background:var(--slide-canvas);overflow:hidden;margin:0 auto 24px}`
    + `.slot{position:absolute;overflow:hidden;word-break:keep-all;overflow-wrap:anywhere}`
    + `ul,ol{list-style:none;display:flex;flex-direction:column;gap:var(--slide-gap)}li{padding-left:20px;text-indent:-20px}`
    + `.sources{gap:var(--slide-gap-small)}ul li::before{content:"–";display:inline-block;width:20px;text-indent:0;color:var(--slide-ink-subtle)}`
    + `.cite{font:var(--slide-caption-latin-font);color:var(--slide-${templateOf(deck.template).citation ?? "primary"});margin-left:4px}`
    + (deck.slides.some(s => s.type === "data") ? DATA_CSS : "")
    + (templateOf(deck.template).slides.content.some(d => isText(d) && d.slot === "bullets" && d.card) ? CARD_CSS : "");
  return `<!doctype html><html lang="ko" data-template="${deck.template}" data-template-revision="${esc(deck.templateRevision)}"`
    + ` data-profile="${esc(deck.profile.contractVersion)}@${deck.profile.sha256}"><head><meta charset="utf-8"><title>${esc(cover?.title ?? "deck")}</title>`
    + `<style>${css}</style></head><body>${deck.slides.map(s => renderSlide(s, deck)).join("")}</body></html>`;
}
// SK03.12 card bullets: half-height rows that still grow, so an overlong card overflows the slot and is measured
// (a card never hides its own overflow). Emitted only for templates that use card bullets.
const CARD_CSS = `.cards{display:grid;gap:var(--slide-gutter);height:100%;align-content:start;grid-auto-rows:minmax(calc((100% - var(--slide-gutter)) / 2),auto)}`
    + `.cards[data-columns="2"]{grid-template-columns:repeat(2,1fr)}.cards[data-columns="3"]{grid-template-columns:repeat(3,1fr)}`
    + `.cards li{padding:var(--slide-gutter);text-indent:0}`;
// SK03.9 data slides: equal stat cards on the column grid (no shadow), tabular digits, direct-labelled bars from zero.
const DATA_CSS = `.stats{display:grid;grid-template-columns:repeat(${MAX_STATS},1fr);gap:var(--slide-gutter);height:100%}`
    + `.stats .point{display:flex;flex-direction:column;justify-content:center;gap:var(--slide-gap-small);padding:0 var(--slide-gutter)}`
    + `.value,.bar-value{font-variant-numeric:tabular-nums}.label .cite,.bar-label .cite{margin-left:2px}`
    + `.chart{display:flex;flex-direction:column;justify-content:center;gap:var(--slide-gap-small);height:100%}`
    + `.chart .point{display:grid;grid-template-columns:270px 1fr 172px;gap:var(--slide-gutter);align-items:center}`
    + `.track{height:20px;border-left:1px solid var(--slide-hairline)}.bar{display:block;height:100%}.bar-value{text-align:right}`;
