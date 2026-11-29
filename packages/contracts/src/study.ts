import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { TaskKind } from "./model.js";

// Study-page draft generation (F5, unit U49): the F5 chain's first unit.
// A course/week scoped evidence pack (contracts/artifacts.ts EvidencePack:
// collected items, transcripts, and their derived links, all revision-
// pinned) is refined into one StudyPageDraft. Generation is model work, so
// every paid call traverses the single paid broker of B02.6 — the
// providers ModelPort, whose adapter admits each call under the shared
// per-user daily counter before dispatch (F5-R12, defined once in
// F3-R15) — at the DESIGN §7.2 routes: high effort for the outline and
// the final assembly, medium for the bounded unit writers (contracts/
// model.ts ROUTES: study-outline / study-unit / study-final).
//
// The draft is source-faithful or it is failed — never quietly both:
// - Every unit follows the study-page-builder order (F5-R2): header →
//   intro cue → body stream → summary → read check, carries a stable ID,
//   and every body block carries a source locator and an evidence ref
//   into the pack.
// - Professor quotations and professor interpretation stay verbatim:
//   the builder re-reads the cited source text and compares, it does
//   not trust the model's claim of a quote (F5-R6). Generated
//   interpretation is a distinct block kind from the first block on.
// - Markers obey F5-R4's type/count rules, and the two professor-list
//   markers (yellow core sentence, red-wavy emphasis) exist only when
//   the pack itself carries the professor's list — absent list, absent
//   markers; markers are never invented (F5-R5).
// - Integrity is reconciled in code after assembly (F5-R7): content
//   chunks, self-test items, and checkpoints are counted expected vs
//   actual, and every violation is recorded on the draft. The desktop/
//   mobile rendering check belongs to the web surface (U51), so here it
//   is recorded as not verified — a limitation, never a verification.
// Any integrity violation leaves the artifact in state "failed" with the
// violations on it; a clean draft is state "draft" and nothing more.
// There is deliberately no publish field, confirmation, or state beyond
// draft/failed anywhere in this unit: publication is U51, bound to the
// user's confirmation of an exact revision (F5-R8).

// The pack member (kind "ProfessorList", an original supplied with the
// course materials) that carries the professor's own core-sentence and
// emphasis lists. It is evidence for markers, not a content chunk: it is
// excluded from unit assignment and from the chunk counts.
export interface ProfessorListData {
  coreSentences: readonly string[];
  emphasizedPhrases: readonly string[];
}

// F5-R4's marker vocabulary, one marker = one meaning across the page:
// - "core-sentence": yellow highlighter, the professor's core sentences
//   (≤3 per unit, only from the pack's ProfessorList).
// - "memorization": pink highlighter, memorization vocabulary (≤3 per
//   cited chunk/member).
// - "evidence": blue highlighter, evidence and examples (≤3 per unit).
// - "emphasis": red wavy underline, a professor-emphasized phrase (only
//   where the pack's ProfessorList records the emphasis).
// - "keyword": red circle, the unit's representative keyword (≤1/unit).
// - "exam-point": red star, an exam point (≤2 per unit).
export type StudyMarkerKind =
  | "core-sentence" | "memorization" | "evidence"
  | "emphasis" | "keyword" | "exam-point";

export interface StudyMarker {
  kind: StudyMarkerKind; text: string; evidence: EvidenceRef;
}

// One block of a unit's body stream. The kind is the F5-R6 label, worn
// from the start: a "quote" is the professor's words verbatim, a
// "professor-interpretation" is the professor's reading (also verbatim
// from the source), a "generated-interpretation" is the model's reading
// and is never dressed as the professor's, and a "body" block is plain
// exposition. Every block carries its source locator in the body and
// the evidence ref it traces to (F5-R1, F5-R2).
export interface StudyBodyBlock {
  kind: "quote" | "professor-interpretation" | "generated-interpretation" | "body";
  text: string; locator: string; evidence: EvidenceRef;
}

export interface StudySelfTestItem {
  question: string; answer: string; evidence: EvidenceRef;
}

export interface StudyCheckpoint {
  text: string; evidence: EvidenceRef;
}

// One study unit, fields in the F5-R2 order. `sourceRefs` are the pack
// content members the outline assigned to this unit; every evidence ref
// inside the unit must name one of them at its exact revision.
export interface StudyUnit {
  unitId: string; header: string; cue: string;
  body: readonly StudyBodyBlock[];
  summary: string;
  readCheck: { prompt: string };
  selfTest: readonly StudySelfTestItem[];
  checkpoints: readonly StudyCheckpoint[];
  markers: readonly StudyMarker[];
  sourceRefs: readonly ArtifactRef[];
}

// F5-R7's reconciliation, recorded on the draft itself: what the pack
// and the outline said the page must contain vs what the assembled
// units actually contain. `violations` names every failed rule —
// marker type/count, verbatim mismatch, untraceable or unassigned
// evidence, count mismatch. `rendering` is honestly "not-verified" in
// this unit (see the header comment).
export interface StudyIntegrity {
  chunks: { expected: number; actual: number };
  selfTest: { expected: number; actual: number };
  checkpoints: { expected: number; actual: number };
  violations: readonly string[];
  rendering: { status: "not-verified"; note: string };
}

// The per-call record of the generation: which broker tasks ran, at
// which routed effort, and what the broker settled for each (F5-R12).
export interface StudyGenerationRecord {
  model: string;
  calls: readonly { task: TaskKind; effort: string; accountedUSD: number }[];
  accountedUSD: number;
}

export interface StudyPageDraftData {
  courseKey: string; weekKey: string;
  title: string; overview: string;
  units: readonly StudyUnit[];
  // The pack's exact member revisions this draft was built from — the
  // source map (F5-R1). The draft artifact's inputRefs carry the same
  // refs; a claim on the page traces unit → evidence ref → this map.
  sourceMap: readonly ArtifactRef[];
  integrity: StudyIntegrity;
  generation: StudyGenerationRecord;
}

export interface BuildStudyPageInput {
  tenantId: string; userId: string; runId: string;
  courseKey: string; weekKey: string;
  // The scoped pack, named by exact revisions. An empty list is a
  // refused build, not an empty page: no evidence, no draft (F5-R1).
  members: readonly ArtifactRef[];
}
// `waiting_budget` mirrors F3-R15: the shared daily counter refused a
// generation call, so the run waits and no draft is stored — a later
// run over the same pack generates then. A `failed` output always
// carries the stored failed draft: its integrity violations say why.
export type BuildStudyPageOutput =
  | { status: "draft"; draft: ArtifactRef; detail: StudyPageDraftData }
  | { status: "failed"; draft: ArtifactRef; detail: StudyPageDraftData }
  | { status: "waiting_budget"; reason: string }
  | { status: "refused"; reason: string };
