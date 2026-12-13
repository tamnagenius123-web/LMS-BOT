import type { ArtifactRef } from "../../../../packages/contracts/src/artifacts.js";
import type {
  AnchorCandidate, CorrectionProposal, MappingResult, MappingRunData, MaterialSection, TextbookTypo, TypoReviewState,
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
// U48.2: a suspected textbook typo, quoting its block verbatim, with where that block is.
export interface TypoView { quote: string; suggested: string; anchorId: string; where: string }
export interface ReviewSpan {
  segmentIndex: number; startSeconds: number; endSeconds: number; time: string;
  state: "mapped" | "unresolved";
  // Why the span has no primary anchor, in the student's words; null when mapped.
  unresolved: string | null;
  speech: string;                        // verbatim transcript text
  sttCorrections: readonly ProposalView[]; // proposals about the speech, never applied
  textbookTypos: readonly TypoView[];      // proposals about the material, never applied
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
  typoNote: string | null; // U48.2: why no typo was looked for; null when the stage ran
}

// U48.2: one line per reason the typo stage did not run. The no-key line says what to connect; the not-enabled line never
// mentions a key, so a student who has one is never told to connect it.
export const TYPO_REVIEW_NOTES: Record<Exclude<TypoReviewState, "checked">, string> = {
  "no-student-key": "교재 오타 의심은 내 키로만 찾아요. 설정의 AI 모델 연결에서 내 게이트웨이 키를 연결하면 다음 매핑부터 보여 드려요.",
  "not-enabled": "교재 오타 검사는 아직 켜지지 않았어요. 지금은 전사 교정 제안만 보여 드려요.",
  // U48.4: the daily cap (or another paid call in flight) refused before anything was sent.
  "budget-wait": "오늘 쓸 수 있는 사용량이 다 차서 교재 오타 검사를 미뤘어요. 보낸 요청은 없고, 다음 매핑에서 다시 찾아요.",
  failed: "이번 매핑에서는 교재 오타 검사를 하지 못했어요. 다음 매핑에서 다시 찾아요.",
};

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
const typoView = (t: TextbookTypo): TypoView => ({ quote: t.quote, suggested: t.suggested, anchorId: t.anchorId,
  where: `${t.page !== null ? `교재 p.${t.page}` : "교재"} · ${t.blockIndex + 1}번째 단락` });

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
      textbookTypos: r.textbookTypos.map(typoView),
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
    typoNote: (run.typoReview ?? "not-enabled") === "checked" ? null : TYPO_REVIEW_NOTES[(run.typoReview ?? "not-enabled") as Exclude<TypoReviewState, "checked">],
  };
}
