import type { ArtifactRef } from "./artifacts.js";
import type { MaterialAnchor } from "./material-anchors.js";
import type { TranscriptData, TranscriptSegment } from "./speech.js";

// Offline transcript-to-material 1:1 alignment (U47; DESIGN section 4
// MappingResult and section 8 Offline alignment; spec F4-R6..R8).
// "1:1" is read as one accepted primary anchor per transcript span, with
// alternatives, repeats (a span returning to an earlier page) and unresolved
// spans retained. This deterministic slice never force-matches: a span
// without a clearly best, sufficiently supported anchor stays unresolved and
// keeps its candidates. The four kinds of claim stay separate: lecturer
// speech (verbatim), material text (the anchor's), proposed STT corrections
// and suspected textbook typos. Nothing here rewrites the transcript or the
// material; suspected typos come from a separate reasoning stage (U48.2,
// TextbookTypoPort below) and are empty in this deterministic slice.

export const MAPPING_ALGORITHM = "bigram-containment/v1";
export const CANDIDATE_MIN = 0.3; // minimum share of the anchor's bigrams heard in the span
export const ACCEPT_MIN = 0.6;    // minimum support for a primary anchor
export const ACCEPT_MARGIN = 0.15; // the primary must lead the runner-up by this much

// U40's attributed recording: a recording never enters mapping without its
// course and meeting.
export interface AttributedRecording { recording: ArtifactRef; courseKey: string; meetingId: string }

// U46.2: the section (단원) an anchor sits under — the nearest heading block at or before it in the same material
// revision, citing that heading's own page. Null when the material has no heading before the anchor: a section is
// never invented. Runs stored before U46.2 carry no section field at all, which reads as null.
export interface MaterialSection { heading: string; page: number | null; anchorId: string }
export interface AnchorCandidate {
  anchorId: string; material: ArtifactRef; edition: string; page: number | null; blockIndex: number; score: number;
  section?: MaterialSection | null;
}
export interface CorrectionProposal { heard: string; suggested: string; anchorId: string }
// U48.2: a suspected textbook typo. The quote is exact text of the span's anchored material block (a quote that does not
// occur verbatim there is dropped, never shown); it cites that block and page. A proposal only: never applied.
export interface TextbookTypo { quote: string; suggested: string; anchorId: string; blockIndex: number; page: number | null }

export interface MappingResult {
  span: { segmentIndex: number; startSeconds: number; endSeconds: number };
  state: "mapped" | "unresolved";
  primary: AnchorCandidate | null;
  candidates: readonly AnchorCandidate[]; // every candidate above CANDIDATE_MIN, best first
  unresolvedReason: "no-defensible-anchor" | "ambiguous" | null;
  repeatOfSegment: number | null; // earlier span whose primary anchor this span returns to
  lecturerSpeech: string;          // verbatim transcript text of the span
  materialText: string | null;     // the primary anchor's own text
  sttCorrections: readonly CorrectionProposal[];
  textbookTypos: readonly TextbookTypo[];
}

// U48.2: whether the typo stage ran for this run. not-enabled: no stage is bound (production until a task type for it is
// admitted, ROUND5_DELTA section 1.3); no-student-key: the stage runs only on the student's own key and they have none;
// failed: the stage was asked and did not answer, or may have been sent without an outcome; budget-wait (U48.4): the
// paid counter refused before anything was sent (the daily cap or another paid call in flight), so a later run retries.
// Runs stored before U48.2 carry no field and read as not-enabled.
export type TypoReviewState = "checked" | "no-student-key" | "not-enabled" | "budget-wait" | "failed";
export interface TextbookTypoRequest {
  tenantId: string; userId: string; runId: string;
  spans: readonly { segmentIndex: number; lecturerSpeech: string; anchorId: string; materialText: string; page: number | null }[];
}
export type TextbookTypoReply =
  | { status: "proposed"; typos: readonly { segmentIndex: number; anchorId: string; quote: string; suggested: string }[] }
  | { status: "no-student-key" };
// The reasoning stage. Its binding (the student's own key, model routing and the paid counter) lands with the task type.
export interface TextbookTypoPort { propose(request: TextbookTypoRequest): Promise<TextbookTypoReply> }

// Keeps only proposals whose quote occurs verbatim in the block of that span's own primary anchor.
export function acceptTextbookTypos(results: readonly MappingResult[], reply: Extract<TextbookTypoReply, { status: "proposed" }>,
  anchors: ReadonlyMap<string, { blockIndex: number; page: number | null; text: string }>): MappingResult[] {
  return results.map(result => {
    const primary = result.state === "mapped" ? result.primary : null, block = primary ? anchors.get(primary.anchorId) : undefined;
    if (!primary || !block) return result;
    const typos = reply.typos.filter(t => t.segmentIndex === result.span.segmentIndex && t.anchorId === primary.anchorId
      && typeof t.quote === "string" && t.quote.trim().length > 0 && block.text.includes(t.quote)
      && typeof t.suggested === "string" && t.suggested.trim().length > 0 && t.suggested !== t.quote);
    const seen = new Set<string>();
    return { ...result, textbookTypos: typos.filter(t => !seen.has(t.quote + "\u0000" + t.suggested) && !!seen.add(t.quote + "\u0000" + t.suggested))
      .map(t => ({ quote: t.quote, suggested: t.suggested, anchorId: primary.anchorId, blockIndex: block.blockIndex, page: block.page })) };
  });
}

// U48.1: one mapping attempt per attributed recording revision, recorded
// whether or not it produced a mapping. no-material means the course had no
// collected material anchors at the time (never an empty MappingRunData);
// failed carries the contract's refusal. Attempts are revisions of one
// artifact per recording, so a later material set adds a revision and never
// rewrites the earlier attempt or its mapping.
export type MappingAttemptStatus = "mapped" | "no-material" | "failed";
export interface MappingAttemptData {
  recording: AttributedRecording;
  transcript: ArtifactRef;
  materials: readonly ArtifactRef[]; // the course's anchored material revisions read, by refKey
  status: MappingAttemptStatus;
  mapping: ArtifactRef | null;       // the MappingResult, when mapped
  reason: string | null;             // the refusal, when failed
}

export interface MappingRunData {
  algorithm: typeof MAPPING_ALGORITHM;
  transcript: ArtifactRef;
  recording: AttributedRecording;
  materials: readonly ArtifactRef[];
  results: readonly MappingResult[];
  typoReview?: TypoReviewState; // U48.2; absent on runs stored before it (read as not-enabled)
}

const normalize = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
function bigrams(text: string): Set<string> {
  const s = normalize(text), out = new Set<string>();
  for (let i = 0; i + 1 < s.length; i++) out.add(s.slice(i, i + 2));
  return out;
}
const words = (text: string): string[] => text.normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2);

function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) === 1;
}

// What mapping reads of a transcript: its course and its timed segment texts.
// A stitched F3 Transcript satisfies it, and so does a student upload's
// RecordingTranscript seen under its attribution (U48.1).
export type MappingTranscript = Pick<TranscriptData, "courseKey"> & {
  segments: readonly Pick<TranscriptSegment, "index" | "text" | "startSeconds" | "endSeconds">[];
};

export function assertAttributed(recording: AttributedRecording, transcript: MappingTranscript): void {
  if (!recording?.recording?.artifactId || !recording.courseKey?.trim() || !recording.meetingId?.trim()) {
    throw new Error("a recording enters mapping only with its course and meeting selected");
  }
  if (transcript.courseKey !== recording.courseKey) throw new Error("transcript and recording belong to different courses");
}

// For every anchor, the nearest heading at or before it within its own material revision, in reading order.
function sectionsOf(anchors: readonly MaterialAnchor[]): Map<string, MaterialSection | null> {
  const byMaterial = new Map<string, MaterialAnchor[]>();
  for (const anchor of anchors) {
    const key = JSON.stringify([anchor.material.tenantId, anchor.material.artifactId, anchor.material.revisionId]);
    byMaterial.set(key, [...(byMaterial.get(key) ?? []), anchor]);
  }
  const out = new Map<string, MaterialSection | null>();
  for (const list of byMaterial.values()) {
    let current: MaterialSection | null = null;
    for (const anchor of [...list].sort((a, b) => a.block.index - b.block.index)) {
      if (anchor.block.kind === "heading") current = { heading: anchor.block.text.trim(), page: anchor.page, anchorId: anchor.anchorId };
      out.set(anchor.anchorId, current);
    }
  }
  return out;
}

export function mapTranscriptToAnchors(
  transcript: ArtifactRef, data: MappingTranscript, recording: AttributedRecording, anchors: readonly MaterialAnchor[],
): MappingRunData {
  assertAttributed(recording, data);
  const materials = new Map<string, ArtifactRef>();
  const sections = sectionsOf(anchors);
  const prepared = [...anchors]
    .sort((a, b) => a.anchorId < b.anchorId ? -1 : a.anchorId > b.anchorId ? 1 : 0)
    .map(anchor => {
      if (anchor.material.tenantId !== transcript.tenantId) throw new Error("anchor belongs to another tenant");
      materials.set(JSON.stringify(anchor.material), anchor.material);
      return { anchor, grams: bigrams(anchor.block.text) };
    });
  const firstPrimary = new Map<string, number>();
  const results = data.segments.map((segment): MappingResult => {
    const heard = bigrams(segment.text);
    const candidates = prepared.flatMap(({ anchor, grams }) => {
      if (grams.size === 0) return [];
      let hit = 0;
      for (const g of grams) if (heard.has(g)) hit++;
      const score = Math.round((hit / grams.size) * 1000) / 1000;
      return score >= CANDIDATE_MIN ? [{ anchorId: anchor.anchorId, material: anchor.material, edition: anchor.edition,
        page: anchor.page, blockIndex: anchor.block.index, score, section: sections.get(anchor.anchorId) ?? null }] : [];
    }).sort((a, b) => b.score - a.score || (a.anchorId < b.anchorId ? -1 : 1));
    const [best, runnerUp] = candidates;
    const base = { span: { segmentIndex: segment.index, startSeconds: segment.startSeconds, endSeconds: segment.endSeconds },
      candidates, lecturerSpeech: segment.text, textbookTypos: [] };
    if (!best || best.score < ACCEPT_MIN) {
      return { ...base, state: "unresolved", primary: null, unresolvedReason: "no-defensible-anchor", repeatOfSegment: null, materialText: null, sttCorrections: [] };
    }
    if (runnerUp && best.score - runnerUp.score < ACCEPT_MARGIN) {
      return { ...base, state: "unresolved", primary: null, unresolvedReason: "ambiguous", repeatOfSegment: null, materialText: null, sttCorrections: [] };
    }
    const anchor = prepared.find(p => p.anchor.anchorId === best.anchorId)!.anchor;
    const repeatOfSegment = firstPrimary.get(best.anchorId) ?? null;
    if (repeatOfSegment === null) firstPrimary.set(best.anchorId, segment.index);
    const materialWords = words(anchor.block.text);
    const sttCorrections = words(segment.text).flatMap(word => {
      if (materialWords.includes(word)) return [];
      const match = materialWords.find(m => oneEditApart(word, m));
      return match ? [{ heard: word, suggested: match, anchorId: anchor.anchorId }] : [];
    });
    return { ...base, state: "mapped", primary: best, unresolvedReason: null, repeatOfSegment, materialText: anchor.block.text, sttCorrections };
  });
  return { algorithm: MAPPING_ALGORITHM, transcript, recording, materials: [...materials.values()], results };
}
