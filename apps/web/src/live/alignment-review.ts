import type { ArtifactRef } from "../../../../packages/contracts/src/artifacts.js";
import type {
  AnchorCandidate, CorrectionProposal, MappingResult, MappingRunData, MaterialSection,
} from "../../../../packages/contracts/src/offline-mapping.js";

// U48 (F4-R13): review view-data over U47's MappingRunData. Per span the four
// kinds of claim stay separate and verbatim: the lecturer's speech as heard,
// proposed STT corrections, suspected textbook typos, and the material text.
// A proposal is displayed beside the text it concerns and is never applied
// to it. The primary anchor, its alternatives and unresolved spans stay
// inspectable. Contract types come from offline-mapping.ts; nothing here
// redefines them.

export interface AnchorView {
  anchorId: string; material: ArtifactRef; edition: string; page: number | null; blockIndex: number;
  score: number; locator: string;
  section: MaterialSection | null; // U46.2: the material's own heading over the anchor; null when it has none
}
export interface ProposalView { heard: string; suggested: string; anchorId: string }
export interface ReviewSpan {
  segmentIndex: number; startSeconds: number; endSeconds: number; time: string;
  state: "mapped" | "unresolved";
  // Why the span has no primary anchor, in the student's words; null when mapped.
  unresolved: string | null;
  speech: string;                        // verbatim transcript text
  sttCorrections: readonly ProposalView[]; // proposals about the speech, never applied
  textbookTypos: readonly ProposalView[];  // proposals about the material, never applied
  material: string | null;                 // verbatim anchor text, null when unresolved
  primary: AnchorView | null;
  alternatives: readonly AnchorView[];     // every other candidate, best first
  repeatOfSegment: number | null;
  locator: string;                         // the span's textbook location for notes/study
}
export interface AlignmentReview {
  transcript: ArtifactRef; recording: ArtifactRef; courseKey: string; meetingId: string;
  algorithm: string; spans: readonly ReviewSpan[];
  counts: { mapped: number; unresolved: number; sttCorrections: number; textbookTypos: number };
}

export const UNRESOLVED_LOCATOR = "교재 위치 미해결";
const unresolvedWords: Record<NonNullable<MappingResult["unresolvedReason"]>, string> = {
  "no-defensible-anchor": "맞는 자료 구간을 찾지 못했어요.",
  ambiguous: "후보가 비슷해서 하나로 정하지 않았어요.",
};

// U46.2: the section (단원) an anchor sits under, as the material's own heading with that heading's page. Null when the
// material has no heading there: nothing is said about a section then.
export function sectionWords(section: { heading: string; page: number | null } | null | undefined): string | null {
  if (!section) return null;
  return `단원 「${section.heading}」${section.page !== null ? ` p.${section.page}` : ""}`;
}

// The textbook location of one anchor, as notes and study pages cite it.
export function textbookLocator(anchor: Pick<AnchorCandidate, "edition" | "page" | "blockIndex" | "section"> | null): string {
  if (!anchor) return UNRESOLVED_LOCATOR;
  const edition = anchor.edition.trim(), section = sectionWords(anchor.section);
  const where = anchor.page !== null ? `교재 p.${anchor.page} · ${edition}` : `교재 ${edition} · ${anchor.blockIndex + 1}번째 단락`;
  return section ? `${where} · ${section}` : where;
}

const clock = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole / 60) % 60, s = whole % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
};
const anchorView = (c: AnchorCandidate): AnchorView => ({ anchorId: c.anchorId, material: { ...c.material }, edition: c.edition,
  page: c.page, blockIndex: c.blockIndex, score: c.score, locator: textbookLocator(c), section: c.section ?? null });
const proposal = (p: CorrectionProposal): ProposalView => ({ heard: p.heard, suggested: p.suggested, anchorId: p.anchorId });

export function alignmentReview(run: MappingRunData): AlignmentReview {
  const spans = run.results.map((r): ReviewSpan => {
    const primary = r.state === "mapped" && r.primary ? anchorView(r.primary) : null;
    return {
      segmentIndex: r.span.segmentIndex, startSeconds: r.span.startSeconds, endSeconds: r.span.endSeconds,
      time: `${clock(r.span.startSeconds)}–${clock(r.span.endSeconds)}`,
      state: primary ? "mapped" : "unresolved",
      unresolved: primary ? null : unresolvedWords[r.unresolvedReason ?? "no-defensible-anchor"],
      speech: r.lecturerSpeech,
      sttCorrections: r.sttCorrections.map(proposal),
      textbookTypos: r.textbookTypos.map(proposal),
      material: primary ? r.materialText : null,
      primary,
      alternatives: r.candidates.filter(c => c.anchorId !== primary?.anchorId).map(anchorView),
      repeatOfSegment: primary ? r.repeatOfSegment : null,
      locator: textbookLocator(primary),
    };
  });
  return {
    transcript: { ...run.transcript }, recording: { ...run.recording.recording }, courseKey: run.recording.courseKey,
    meetingId: run.recording.meetingId, algorithm: run.algorithm, spans,
    counts: { mapped: spans.filter(s => s.state === "mapped").length, unresolved: spans.filter(s => s.state === "unresolved").length,
      sttCorrections: spans.reduce((n, s) => n + s.sttCorrections.length, 0),
      textbookTypos: spans.reduce((n, s) => n + s.textbookTypos.length, 0) },
  };
}
