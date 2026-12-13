import type { EvidenceRef } from "../../contracts/src/artifacts.js";
import type { StudySummary } from "../../contracts/src/study-summary.js";
import type { CompiledTokens } from "./slide-design.js";
import { resolveDeckProfile, type ProfilePin } from "./slide-profile.js";

// SK03.5 (memo H1): one real course-source DeckSpec rendered through the minimal-report template with the profile
// compiled from DESIGN.md. One template only; the remaining catalog is SK03.8–SK03.13. Slot geometry is the
// minimal-report composition from docs/design/sk03-design/TEMPLATES.md on the 1280×720 canvas, bound to canonical
// DESIGN.md roles (memo §6.2): components reference roles only, per-script type, no shadow.

export const MINIMAL_REPORT_REVISION = "minimal-report@h1.2";
// Recorded geometry deviations from the TEMPLATES.md draft, measured in Chromium (tests/slide-deck-chromium.mjs): the
// draft heights predate per-script type, and DESIGN.md's Korean line heights do not fit them. Heights move to the next
// 4px step that holds one line; origins are unchanged. kicker 20→24 (13px×1.7=22.1), section desc 32→36 (20px×1.7=34),
// footer 20→24 (14px×1.7=23.8), closing sources 160→288 with an 8px item gap and at most 8 sources per closing slide.
const MAX_CLOSING_SOURCES = 8;
export interface ReportSource { key: string; title: string; artifactId: string; revisionId: string; locator: string }
export interface ReportBullet { text: string; sources: readonly string[] }
export type ReportSlide =
  | { id: string; type: "cover"; kicker: string; title: string; subtitle: string; meta: string }
  | { id: string; type: "section"; index: string; title: string; desc: string }
  | { id: string; type: "content"; kicker: string; title: string; bullets: readonly ReportBullet[] }
  | { id: string; type: "closing"; title: string; sources: readonly string[] };
export interface ReportDeckSpec {
  profile: ProfilePin;
  template: "minimal-report";
  templateRevision: string;
  mode: "paper";
  sources: readonly ReportSource[];
  slides: readonly ReportSlide[];
}

const MAX_BULLETS = 6;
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
}): ReportDeckSpec {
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
  return { profile: input.profile, template: "minimal-report", templateRevision: MINIMAL_REPORT_REVISION, mode: "paper", sources,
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
  if (deck.template !== "minimal-report" || deck.mode !== "paper") throw new Error("only the minimal-report paper template renders in H1");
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
export type Box = [x: number, y: number, w: number, h: number];
const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const script = (text: string) => /[ᄀ-ᇿ㄰-㆏가-힣]/.test(text) ? "ko" : "latin";
function slot(name: string, [x, y, w, h]: Box, role: { type: string; color: string } | null, inner: string, plain: string): string {
  const type = role ? `font:var(--slide-${role.type}-${script(plain)}-font);letter-spacing:var(--slide-${role.type}-${script(plain)}-tracking);color:var(--slide-${role.color});` : "";
  return `<div class="slot" data-slot="${name}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${type}">${inner}</div>`;
}
const text = (name: string, box: Box, type: string, color: string, value: string) => slot(name, box, { type, color }, esc(value), value);
const rule = (name: string, box: Box, role: string) => `<div class="slot" data-slot="${name}" style="left:${box[0]}px;top:${box[1]}px;width:${box[2]}px;height:${box[3]}px;background:var(--slide-${role})"></div>`;

/** One placed slot of a minimal-report slide: the single geometry and content source for every target (the HTML
 *  renderer below, and the Google Slides plan in slides-export-plan.ts). Order is paint order. */
export type ReportSlot =
  | { kind: "text"; name: string; box: Box; type: string; color: string; text: string }
  | { kind: "rule"; name: string; box: Box; color: string }
  | { kind: "bullets"; name: string; box: Box; type: "body"; color: "ink"; bullets: readonly ReportBullet[] }
  | { kind: "sources"; name: string; box: Box; type: "caption"; color: "ink-muted"; sources: readonly ReportSource[] };

export function reportSlots(slide: ReportSlide, deck: ReportDeckSpec): ReportSlot[] {
  const source = (k: string) => deck.sources.find(s => s.key === k)!;
  const t = (name: string, box: Box, type: string, color: string, text: string): ReportSlot => ({ kind: "text", name, box, type, color, text });
  switch (slide.type) {
    case "cover":
      return [t("kicker", [64, 150, 700, 24], "kicker", "primary", slide.kicker), t("title", [64, 186, 900, 170], "display", "ink", slide.title),
        { kind: "rule", name: "rule", box: [64, 372, 72, 3], color: "primary" }, t("subtitle", [64, 396, 760, 64], "subheading", "ink-muted", slide.subtitle),
        t("meta", [64, 620, 900, 24], "caption", "ink-subtle", slide.meta)];
    case "section":
      return [t("index", [64, 250, 200, 90], "display", "ink-subtle", slide.index), t("title", [64, 330, 1000, 60], "title", "ink", slide.title),
        t("desc", [64, 404, 800, 36], "body", "ink-muted", slide.desc)];
    case "content": {
      const used = [...new Set(slide.bullets.flatMap(b => b.sources))];
      // Grouped by source so the footer stays one line: "출처 · title: [1] p. 1, [2] p. 2".
      const byTitle = new Map<string, string[]>();
      for (const k of used) byTitle.set(source(k).title, [...byTitle.get(source(k).title) ?? [], `[${k.slice(1)}] ${source(k).locator}`]);
      const footer = "출처 · " + [...byTitle].map(([title, refs]) => `${title}: ${refs.join(", ")}`).join(" · ");
      return [t("kicker", [64, 56, 600, 24], "kicker", "primary", slide.kicker), t("title", [64, 84, 1152, 48], "heading", "ink", slide.title),
        { kind: "rule", name: "rule", box: [64, 148, 1152, 1], color: "hairline" },
        { kind: "bullets", name: "bullets", box: [64, 176, 1152, 440], type: "body", color: "ink", bullets: slide.bullets },
        t("footer", [64, 672, 1152, 24], "caption", "ink-subtle", footer)];
    }
    case "closing":
      return [t("title", [64, 280, 1000, 60], "title", "ink", slide.title),
        { kind: "sources", name: "sources", box: [64, 380, 1000, 288], type: "caption", color: "ink-muted", sources: slide.sources.map(source) }];
    default:
      // A slide type without a composition is refused, never skipped (no target may silently drop a slide).
      throw new Error(`minimal-report has no composition for slide type ${(slide as { type: string }).type}`);
  }
}

function renderSlide(slide: ReportSlide, deck: ReportDeckSpec): string {
  const cite = (k: string) => `<sup class="cite" data-cite="${esc(k)}">[${esc(k.slice(1))}]</sup>`;
  const slots = reportSlots(slide, deck).map(s => {
    switch (s.kind) {
      case "text": return text(s.name, s.box, s.type, s.color, s.text);
      case "rule": return rule(s.name, s.box, s.color);
      case "bullets": return slot(s.name, s.box, { type: s.type, color: s.color },
        `<ul>${s.bullets.map(b => `<li data-sources="${esc(b.sources.join(" "))}">${esc(b.text)}${b.sources.map(cite).join("")}</li>`).join("")}</ul>`,
        s.bullets.map(b => b.text).join(""));
      case "sources": return slot(s.name, s.box, { type: s.type, color: s.color },
        `<ol class="sources">${s.sources.map(src => `<li data-source="${esc(src.key)}">[${esc(src.key.slice(1))}] ${esc(src.title)} · ${esc(src.locator)} · ${esc(src.artifactId)}@${esc(src.revisionId)}</li>`).join("")}</ol>`,
        s.sources.map(src => src.title).join(""));
    }
  }).join("");
  return `<section class="slide" data-slide="${esc(slide.id)}" data-type="${slide.type}">${slots}</section>`;
}

/** Renders a validated minimal-report deck with tokens compiled from the profile the deck pins. */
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
    + `.cite{font:var(--slide-caption-latin-font);color:var(--slide-primary);margin-left:4px}`;
  return `<!doctype html><html lang="ko" data-template="${deck.template}" data-template-revision="${esc(deck.templateRevision)}"`
    + ` data-profile="${esc(deck.profile.contractVersion)}@${deck.profile.sha256}"><head><meta charset="utf-8"><title>${esc(cover?.title ?? "deck")}</title>`
    + `<style>${css}</style></head><body>${deck.slides.map(s => renderSlide(s, deck)).join("")}</body></html>`;
}
