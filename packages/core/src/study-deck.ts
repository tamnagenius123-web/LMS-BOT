import type { StudyPageDraftData, StudyUnit } from "../../contracts/src/study.js";
import {
  closingSlides, contentSlides, reportTemplate, sourceRegistry, type ReportBullet, type ReportDeckSpec, type ReportSlide,
} from "./slide-deck.js";
import type { ProfilePin } from "./slide-profile.js";

// SK03.14 — a deterministic outline of a student's study page into an SK03 report deck. No model call: every bullet is
// text the page already holds together with its evidence ref, and keeps that ref as its citation. A unit's checkpoints
// come first, then its body blocks in page order. Model-written interpretation ("generated-interpretation") is left
// out, because a slide bullet carries no F5-R6 label and must not read as the source's own words; the unit summary,
// cue and self-test carry no single evidence ref of their own and are left out too. A unit with no cited text gets no
// slide, and a page with none at all is refused rather than filled with invented bullets.
export class NoCitedStudyText extends Error {
  constructor() { super("the study page has no evidence-backed text to outline"); }
}

function unitBullets(unit: StudyUnit, cite: (ref: StudyUnit["checkpoints"][number]["evidence"]) => string): ReportBullet[] {
  const seen = new Set<string>(), bullets: ReportBullet[] = [];
  const add = (text: string, evidence: StudyUnit["checkpoints"][number]["evidence"]) => {
    const trimmed = text.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    bullets.push({ text: trimmed, sources: [cite(evidence)] });
  };
  for (const checkpoint of unit.checkpoints) add(checkpoint.text, checkpoint.evidence);
  for (const block of unit.body) if (block.kind !== "generated-interpretation") add(block.text, block.evidence);
  return bullets;
}

export function deckFromStudyPage(page: StudyPageDraftData, input: {
  profile: ProfilePin; course: string; sourceTitles: Readonly<Record<string, string>>; template?: string;
}): ReportDeckSpec {
  const template = reportTemplate(input.template ?? "minimal-report");
  const { sources, cite } = sourceRegistry(input.sourceTitles);
  const content: ReportSlide[] = page.units.flatMap((unit, index) =>
    contentSlides(`unit-${index + 1}`, input.course, unit.header, unitBullets(unit, cite), template.maxBullets));
  if (!content.length) throw new NoCitedStudyText();
  return { profile: input.profile, template: template.id, templateRevision: template.revision, mode: template.mode, sources,
    slides: [
      { id: "cover", type: "cover", kicker: input.course, title: page.title, subtitle: page.weekKey, meta: page.courseKey },
      ...content,
      ...closingSlides(sources, template.maxClosingSources),
    ] };
}
