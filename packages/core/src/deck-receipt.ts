import type { CompiledTokens } from "./slide-design.js";
import type { ProfilePin } from "./slide-profile.js";

// SK03.6 (memo H2): receipts for a rendered SK03 deck. The memo's evidence classes are distinct (memo §3.1): a
// synthetic regression, a source/profile lint, a target readback and a live demonstration are not substitutes for one
// another, so the delivery record holds exactly one entry per class and a missing class reads NOT_RUN, never PASSED.
// Results use DESIGN.md's delivery vocabulary. A live demonstration never auto-passes: without a named human review it
// is UNREVIEWED (DESIGN.md: deep layers do not auto-pass).

export const EVIDENCE_CLASSES = ["synthetic-regression", "source-profile-lint", "target-readback", "live-demonstration"] as const;
export type EvidenceClass = (typeof EVIDENCE_CLASSES)[number];
export type CheckResult = "PASSED" | "FAILED" | "NOT_RUN" | "UNCHECKED" | "UNREVIEWED";
export interface EvidenceEntry { evidenceClass: EvidenceClass; result: CheckResult; ref: string; reviewer?: string }

export interface SlotMetric { slot: string; inside: boolean; overflowX: number; overflowY: number; family?: string }
export interface SlideVisualReceipt {
  id: string; type: string; width: number; height: number; screenshotSha256: string; slots: readonly SlotMetric[];
}
export interface VisualReceipt {
  evidenceClass: "live-demonstration";
  template: string; templateRevision: string; profile: ProfilePin;
  viewport: { width: number; height: number; deviceScaleFactor: number };
  /** Families the deck's slots name first in their stacks; each must actually have loaded. */
  requiredFonts: readonly string[];
  /** Families with at least one face in document.fonts whose status is "loaded". */
  loadedWebFonts: readonly string[];
  slides: readonly SlideVisualReceipt[];
  review: { status: "UNREVIEWED" } | { status: "REVIEWED"; reviewer: string };
}

/** A receipt with no loaded web font, a required family not loaded, or any clipped or escaped slot is refused. */
export function checkVisualReceipt(r: VisualReceipt): { result: CheckResult; reasons: string[] } {
  const reasons: string[] = [];
  if (r.viewport.width !== 1280 || r.viewport.height !== 720 || r.viewport.deviceScaleFactor !== 1)
    reasons.push("receipts are taken at 1280×720 at deviceScaleFactor 1");
  if (!r.loadedWebFonts.length) reasons.push("no web font loaded: the deck rendered in a fallback face");
  for (const family of r.requiredFonts) if (!r.loadedWebFonts.includes(family)) reasons.push(`${family} was not loaded`);
  if (!r.slides.length) reasons.push("no slide was captured");
  for (const slide of r.slides) {
    if (!/^[0-9a-f]{64}$/.test(slide.screenshotSha256)) reasons.push(`${slide.id} has no screenshot hash`);
    if (slide.width !== 1280 || slide.height !== 720) reasons.push(`${slide.id} is not 1280×720`);
    for (const s of slide.slots) {
      if (!s.inside) reasons.push(`${slide.id}.${s.slot} leaves the canvas`);
      if (s.overflowX > 1 || s.overflowY > 1) reasons.push(`${slide.id}.${s.slot} clips its content (${s.overflowX}×${s.overflowY})`);
    }
  }
  if (reasons.length) return { result: "FAILED", reasons };
  return { result: r.review.status === "REVIEWED" ? "PASSED" : "UNREVIEWED", reasons };
}

/** One entry per evidence class, in memo order; absent classes are NOT_RUN. */
export function deckEvidenceRecord(entries: readonly EvidenceEntry[]): EvidenceEntry[] {
  const byClass = new Map<EvidenceClass, EvidenceEntry>();
  for (const entry of entries) {
    if (!(EVIDENCE_CLASSES as readonly string[]).includes(entry.evidenceClass)) throw new Error(`unknown evidence class ${entry.evidenceClass}`);
    if (byClass.has(entry.evidenceClass)) throw new Error("one entry per evidence class: classes do not stand in for one another");
    if (entry.evidenceClass === "live-demonstration" && entry.result === "PASSED" && !entry.reviewer)
      throw new Error("a live demonstration passes only with a named reviewer");
    byClass.set(entry.evidenceClass, entry);
  }
  return EVIDENCE_CLASSES.map(evidenceClass => byClass.get(evidenceClass) ?? { evidenceClass, result: "NOT_RUN", ref: "" });
}

/** Source/profile lint: role variables the rendered deck reads that the compiled profile does not define. */
export function lintDeckHtml(html: string, tokens: CompiledTokens): string[] {
  const defined = new Set(Object.keys(tokens.modes.paper.html));
  return [...new Set([...html.matchAll(/var\((--slide-[a-z0-9-]+)\)/g)].map(m => m[1]!))].filter(name => !defined.has(name)).sort();
}
