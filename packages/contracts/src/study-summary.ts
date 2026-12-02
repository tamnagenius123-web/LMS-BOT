import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { ModelResult } from "./model.js";

// Study-grade summary (SK04) of a parsed document (SK08.2) or a stitched
// lecture transcript (U38). Every point carries at least one anchor back to
// its ground — the original document page through the parse block's source
// leaf, or the transcript time span — so grounds stay traceable to the
// original (domain invariant). Coverage states what the source did not
// include (a partial transcript's missing ranges), so a reader never takes
// a summary of part of a lecture for the whole of it.

export interface SummaryPoint { text: string; anchors: readonly EvidenceRef[] }

export interface StudySummary {
  source: ArtifactRef; // the parse or transcript artifact summarized
  sourceKind: "document" | "transcript" | "student-text";
  language: string;
  points: readonly SummaryPoint[];
  coverage: { complete: boolean; missing: readonly string[] };
  receipts: readonly ModelResult["receipt"][];
}
