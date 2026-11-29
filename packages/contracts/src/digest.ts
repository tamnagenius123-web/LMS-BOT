import type { ArtifactRef } from "./artifacts.js";

// Notice and date candidate extraction (F4, unit U43): the deterministic
// half of the notice pipeline. SPEC §5 draws the boundary this unit sits
// on: extraction of date expressions from a fetched body is code
// (deterministic), while classification, summarization, and semantic
// judgment are model work. This unit is the code half only — it scans a
// collected notice body (RawItem) or a stitched transcript (Transcript)
// with fixed rules and emits the date/period expressions it finds as
// candidates, each carrying the exact source span it came from. Event
// kind classification and summaries are a later unit's model work and
// are deliberately absent here; the calendar apply (U44) consumes these
// candidates.
//
// Honesty rules, from F4-R1/R3/R9:
// - The body is the evidence, never the title: only the body text (or
//   the transcript text) is scanned, and every candidate's span must
//   slice back to the candidate's own text in that source.
// - An expression the rules cannot anchor to a calendar date stays a
//   candidate with status "unresolved" and a reason — it is never
//   promoted to a fabricated appointment. "다음 시간" (next class) and a
//   bare weekday have no calendar anchor; a stated weekday that
//   contradicts the resolved date voids the resolution instead of
//   picking a side.
// - Relative expressions resolve only against a recorded reference
//   instant taken from the source artifact itself (when it occurred,
//   when the item was modified, or when it was observed — the basis is
//   stored with the digest). Without one they stay unresolved.

// One date/period expression found in the source text. `date` is the
// resolved calendar date (Asia/Seoul) as YYYY-MM-DD; a period carries
// `endDate` as well. `time` is a directly attached time expression in
// 24-hour HH:mm form. All three are null while the candidate is
// unresolved, and `reason` then says why. `basis` records how a resolved
// value was derived: "absolute" (fully stated in the text), "inferred"
// (the year was filled in from the reference instant), or "relative"
// (a relative expression resolved against the reference instant).
export interface DateCandidate {
  text: string;
  span: { start: number; end: number };
  status: "resolved" | "unresolved";
  basis: "absolute" | "inferred" | "relative" | null;
  date: string | null;
  endDate: string | null;
  time: string | null;
  weekday: string | null;
  reason: string | null;
  // Transcript sources only: the index of the transcript segment whose
  // text contains this candidate's span, so the candidate also anchors
  // to a playback range. Null for notice sources and unmappable spans.
  segmentIndex: number | null;
}

export interface NoticeDateDigestData {
  source: ArtifactRef;
  sourceKind: "notice" | "transcript";
  itemId: string; courseKey: string;
  // The instant relative expressions were resolved against, and which
  // recorded time of the source it came from. Both null only when the
  // source carried no usable time at all.
  referenceInstant: string | null;
  referenceBasis: "source-occurred-at" | "item-modified-at" | "observed-at" | null;
  candidates: readonly DateCandidate[];
}

export interface ExtractDateCandidatesInput {
  tenantId: string; userId: string; runId: string; source: ArtifactRef;
}
export type ExtractDateCandidatesOutput =
  | { status: "extracted"; digest: ArtifactRef; detail: NoticeDateDigestData }
  | { status: "refused"; reason: string };
