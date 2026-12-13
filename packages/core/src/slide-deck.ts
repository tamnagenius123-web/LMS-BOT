import type { EvidenceRef } from "../../contracts/src/artifacts.js";
import type { StudySummary } from "../../contracts/src/study-summary.js";
import type { CompiledTokens } from "./slide-design.js";
import { resolveDeckProfile, type ProfilePin } from "./slide-profile.js";
import { isText, type SlideTemplate, type SlotDef } from "./slide-template.js";
import { SLIDE_TEMPLATES } from "./slide-templates/index.js";

// SK03.5 (memo H1) and SK03.8+ (memo C*): a course-source DeckSpec rendered through a registered template
// (slide-templates/) with the profile compiled from DESIGN.md. Templates are data bound to canonical roles; this file
// is the one shared renderer, so a template migration never edits it.

/** Kept for SK03.5 callers: the minimal-report revision. */
export const MINIMAL_REPORT_REVISION = SLIDE_TEMPLATES["minimal-report"]!.revision;
export interface ReportSource { key: string; title: string; artifactId: string; revisionId: string; locator: string }
export interface ReportBullet { text: string; sources: readonly string[] }
export type ReportSlide =
  | { id: string; type: "cover"; kicker: string; title: string; subtitle: string; meta: string }
  | { id: string; type: "section"; index: string; title: string; desc: string }
  | { id: string; type: "content"; kicker: string; title: string; bullets: readonly ReportBullet[] }
  | { id: string; type: "closing"; title: string; sources: readonly string[] };
export interface ReportDeckSpec {
  profile: ProfilePin;
  /** A key of SLIDE_TEMPLATES; the revision pins that template's exact geometry. */
  template: string;
  templateRevision: string;
  mode: "paper";
  sources: readonly ReportSource[];
  slides: readonly ReportSlide[];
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

/** Outline an SK04 study summary into a minimal-report deck; every bullet keeps its source anchors as citations. */
export function deckFromSummary(summary: StudySummary, input: {
  profile: ProfilePin; course: string; title: string; subtitle: string; meta: string; sourceTitles: Readonly<Record<string, string>>;
  template?: string;
}): ReportDeckSpec {
  const template = templateOf(input.template ?? "minimal-report");
  const MAX_BULLETS = template.maxBullets, MAX_CLOSING_SOURCES = template.maxClosingSources;
  if (!summary.points.length) throw new Error("a deck needs at least one summary point");
  const sources: ReportSource[] = [], keyOf = new Map<string, string>();
  const cite = (ref: EvidenceRef) => {
    const id = JSON.stringify([ref.artifactId, ref.revisionId, ref.anchor]);
    let key = keyOf.get(id);
    if (!key) {
      const title = input.sourceTitles[ref.artifactId];
      if (!title) throw new Error(`no title for cited source ${ref.artifactId}`);
      key = `S${sources.length + 1}`;
      keyOf.set(id, key);
      sources.push({ key, title, artifactId: ref.artifactId, revisionId: ref.revisionId, locator: locatorOf(ref) });
    }
    return key;
  };
  const bullets = summary.points.map(point => {
    if (!point.anchors.length) throw new Error("an uncited summary point cannot become a slide bullet");
    return { text: point.text, sources: [...new Set(point.anchors.map(cite))] };
  });
  const content: ReportSlide[] = [];
  for (let i = 0; i < bullets.length; i += MAX_BULLETS) {
    const part = content.length + 1, parts = Math.ceil(bullets.length / MAX_BULLETS);
    content.push({ id: `content-${part}`, type: "content", kicker: input.course,
      title: parts > 1 ? `${input.title} (${part}/${parts})` : input.title, bullets: bullets.slice(i, i + MAX_BULLETS) });
  }
  // The coverage statement travels with the deck so a partial source is never presented as the whole.
  const desc = summary.coverage.complete ? "원문 전체를 근거로 정리했습니다."
    : `원문 일부만 근거로 정리했습니다. 빠진 구간: ${summary.coverage.missing.join(", ")}`;
  const closingPages = Math.ceil(sources.length / MAX_CLOSING_SOURCES);
  return { profile: input.profile, template: template.id, templateRevision: template.revision, mode: template.mode, sources,
    slides: [
      { id: "cover", type: "cover", kicker: input.course, title: input.title, subtitle: input.subtitle, meta: input.meta },
      { id: "section-1", type: "section", index: "01", title: "핵심 정리", desc },
      ...content,
      ...Array.from({ length: closingPages }, (_, i): ReportSlide => ({ id: `closing-${i + 1}`,
        type: "closing", title: closingPages > 1 ? `출처 (${i + 1}/${closingPages})` : "출처",
        sources: sources.slice(i * MAX_CLOSING_SOURCES, (i + 1) * MAX_CLOSING_SOURCES).map(s => s.key) })),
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
  const cited = new Set<string>();
  for (const slide of deck.slides) {
    if (slide.type === "content") {
      if (!slide.bullets.length || slide.bullets.length > MAX_BULLETS) throw new Error(`a content slide holds 1..${MAX_BULLETS} bullets`);
      for (const b of slide.bullets) {
        if (!b.sources.length) throw new Error("every content bullet cites a source");
        for (const k of b.sources) { if (!keys.has(k)) throw new Error(`unknown source ${k}`); cited.add(k); }
      }
    }
  }
  const listed = deck.slides.flatMap(s => s.type === "closing" ? s.sources : []);
  if (deck.slides.some(s => s.type === "closing" && (!s.sources.length || s.sources.length > MAX_CLOSING_SOURCES)))
    throw new Error(`a closing slide lists 1..${MAX_CLOSING_SOURCES} sources`);
  if (!listed.length || [...cited].some(k => !listed.includes(k)))
    throw new Error("the closing slides list every cited source");
}

// ---------- render ----------
const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const script = (text: string) => /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/.test(text) ? "ko" : "latin";
const pos = ([x, y, w, h]: SlotDef["box"]) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;

function renderSlide(slide: ReportSlide, deck: ReportDeckSpec, template: SlideTemplate, ordinal: number): string {
  const source = (k: string) => deck.sources.find(s => s.key === k)!;
  const cite = (k: string) => `<sup class="cite" data-cite="${esc(k)}">[${esc(k.slice(1))}]</sup>`;
  // Each slot shows one DeckSpec field: [inner HTML, plain text used to pick the script's type role].
  const field = (name: string): [string, string] | null => {
    if (name === "index" && slide.type === "content") { const n = String(ordinal).padStart(2, "0"); return [n, n]; }
    if (name === "bullets" && slide.type === "content") return [`<ul>${slide.bullets.map(b =>
      `<li data-sources="${esc(b.sources.join(" "))}">${esc(b.text)}${b.sources.map(cite).join("")}</li>`).join("")}</ul>`, slide.bullets.map(b => b.text).join("")];
    if (name === "footer" && slide.type === "content") {
      // Grouped by source so the footer stays one line: "출처 · title: [1] p. 1, [2] p. 2".
      const byTitle = new Map<string, string[]>();
      for (const k of new Set(slide.bullets.flatMap(b => b.sources)))
        byTitle.set(source(k).title, [...byTitle.get(source(k).title) ?? [], `[${k.slice(1)}] ${source(k).locator}`]);
      const footer = "출처 · " + [...byTitle].map(([title, refs]) => `${title}: ${refs.join(", ")}`).join(" · ");
      return [esc(footer), footer];
    }
    if (name === "sources" && slide.type === "closing") return [`<ol class="sources">${slide.sources.map(k => source(k)).map(s =>
      `<li data-source="${esc(s.key)}">[${esc(s.key.slice(1))}] ${esc(s.title)} · ${esc(s.locator)} · ${esc(s.artifactId)}@${esc(s.revisionId)}</li>`).join("")}</ol>`,
      slide.sources.map(k => source(k).title).join("")];
    const value = (slide as Record<string, unknown>)[name];
    return typeof value === "string" ? [esc(value), value] : null;
  };
  const slots = template.slides[slide.type].map(def => {
    if (!isText(def)) return `<div class="slot" data-slot="${def.slot}" style="${pos(def.box)}background:var(--slide-${def.fill})"></div>`;
    const shown = field(def.slot);
    if (!shown) throw new Error(`${template.id}.${slide.type}.${def.slot} has no DeckSpec field`);
    const sc = script(shown[1]);
    return `<div class="slot" data-slot="${def.slot}" style="${pos(def.box)}font:var(--slide-${def.style}-${sc}-font);`
      + `letter-spacing:var(--slide-${def.style}-${sc}-tracking);color:var(--slide-${def.color});">${shown[0]}</div>`;
  }).join("");
  const bg = template.background[slide.type];
  return `<section class="slide" data-slide="${esc(slide.id)}" data-type="${slide.type}"${bg === "canvas" ? "" : ` style="background:var(--slide-${bg})"`}>${slots}</section>`;
}

/** Renders a validated deck through its registered template with tokens compiled from the profile the deck pins. */
/** `fontFaceCss` (slide-fonts.ts) declares the stack faces from local files; without it the browser falls back. */
export function renderReportDeck(deck: ReportDeckSpec, tokens: CompiledTokens, fontFaceCss = ""): string {
  validateReportDeck(deck);
  if (tokens.$meta.profile.contractVersion !== deck.profile.contractVersion || tokens.$meta.profile.sha256 !== deck.profile.sha256)
    throw new Error("compiled tokens come from a different profile than the deck pins");
  const template = templateOf(deck.template);
  const cover = deck.slides.find((s): s is Extract<ReportSlide, { type: "cover" }> => s.type === "cover");
  const vars = Object.entries(tokens.modes[deck.mode].html).map(([k, v]) => `${k}:${v}`).join(";");
  const css = `${fontFaceCss}:root{${vars}}*{box-sizing:border-box;margin:0;padding:0}body{background:var(--slide-canvas-alt)}`
    + `.slide{position:relative;width:var(--slide-width);height:var(--slide-height);background:var(--slide-canvas);overflow:hidden;margin:0 auto 24px}`
    + `.slot{position:absolute;overflow:hidden;word-break:keep-all;overflow-wrap:anywhere}`
    + `ul,ol{list-style:none;display:flex;flex-direction:column;gap:var(--slide-gap)}li{padding-left:20px;text-indent:-20px}`
    + `.sources{gap:var(--slide-gap-small)}ul li::before{content:"–";display:inline-block;width:20px;text-indent:0;color:var(--slide-ink-subtle)}`
    + `.cite{font:var(--slide-caption-latin-font);color:var(--slide-primary);margin-left:4px}`;
  return `<!doctype html><html lang="ko" data-template="${deck.template}" data-template-revision="${esc(deck.templateRevision)}"`
    + ` data-profile="${esc(deck.profile.contractVersion)}@${deck.profile.sha256}"><head><meta charset="utf-8"><title>${esc(cover?.title ?? "deck")}</title>`
    + `<style>${css}</style></head><body>${deck.slides.map(s => renderSlide(s, deck, template,
      deck.slides.slice(0, deck.slides.indexOf(s) + 1).filter(x => x.type === "content").length)).join("")}</body></html>`;
}
