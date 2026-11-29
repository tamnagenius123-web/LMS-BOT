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

// Approved publication and read progress (F5, unit U51): the F5 chain's
// second unit. Publication is the confirm-then-publish flow of F5-R8:
// the agent produces a draft (U49), the user confirms that exact
// revision, and only that revision may publish — there is no
// publish-on-generate and no other path to a published page. A draft
// publishes only when its stored state is a clean draft (integrity
// passed in U49) AND the render check U49 deferred runs here and
// passes: U49 recorded rendering as "not-verified" because the check
// belongs to the publication surface, so this unit performs it as a
// deterministic render-to-structure pass — every unit and body block
// of the draft present in the rendered structure, in draft order. It
// is a structural completeness check, honestly named; it is not a
// browser render and claims nothing about pixels (the dale-ui visual
// check of F5-R3 stays with the web surface).
//
// A publication is an artifact on its own chain per course/week,
// committed through the vault head protocol like every other unit.
// Re-publishing the same draft revision is a no-op returning the
// existing publication; publishing a newer draft revision supersedes
// the prior publication, whose revision stays readable on the chain
// and whose `supersedesRevision` successor names it.
//
// Read progress (F5-R9) is stored server-side (the design's resolution
// of the recorded storage conflict: server SQLite, DESIGN §4.1) as one
// mark per (tenant, user, publication revision, unit). Marks bind to
// the exact publication revision: a superseding publication starts
// with no marks, and the superseded revision's marks stay readable
// under its own revision — progress never silently carries over. The
// header fraction is computed from the stored marks against the
// published revision's unit structure: marked units / total units.

// The render check recorded on a publication: what the render-to-
// structure pass found. `units`/`blocks` are the counts present in the
// rendered structure, in draft order — the numbers the check verified.
export interface StudyRenderingCheck {
  status: "verified";
  method: "render-to-structure";
  units: number;
  blocks: number;
  note: string;
}

export interface StudyPagePublicationData {
  courseKey: string; weekKey: string;
  // The exact draft revision the approver confirmed and this
  // publication published. Publication content is that draft's data;
  // the publication names it rather than copying it.
  draft: ArtifactRef;
  // The named approver from the publish request — the confirmation
  // this publication stands on (F5-R8). Also the publication
  // artifact's user-confirmed provenance.
  approver: string;
  // The published revision's unit structure (stable unit IDs, in page
  // order): the denominator of the progress fraction and the set of
  // units a mark may name.
  units: readonly { unitId: string }[];
  rendering: StudyRenderingCheck;
  // The prior publication revision this one replaces, or null for the
  // first publication of the course/week.
  supersedesRevision: string | null;
}

export interface PublishStudyPageInput {
  tenantId: string; userId: string; runId: string;
  // The exact draft revision being confirmed. It must be the current
  // head of its draft chain: a confirmation of an older revision is
  // stale and publishes nothing (F5-R8).
  draft: ArtifactRef;
  approver: string;
}
export type PublishStudyPageOutput =
  | { status: "published"; publication: ArtifactRef; detail: StudyPagePublicationData }
  | { status: "already-published"; publication: ArtifactRef; detail: StudyPagePublicationData }
  | { status: "refused"; reason: string };

export interface ReadPublicationInput {
  tenantId: string; userId: string; publication: ArtifactRef;
}
export type ReadPublicationOutput =
  | { status: "found"; publication: ArtifactRef; detail: StudyPagePublicationData }
  | { status: "absent" };

// One unit's progress line: whether this user has marked the unit read
// on this publication revision, and when the mark was stored.
export interface StudyProgressUnit {
  unitId: string; read: boolean; markedAt: string | null;
}

// The progress readback for one (tenant, user, publication revision):
// per-unit state in page order plus the header counter, computed from
// the stored marks — fraction = markedUnits / totalUnits, where
// totalUnits is the published revision's unit count.
export interface StudyProgressData {
  publication: ArtifactRef;
  units: readonly StudyProgressUnit[];
  markedUnits: number; totalUnits: number; fraction: number;
}

export interface MarkStudyUnitReadInput {
  tenantId: string; userId: string; runId: string;
  publication: ArtifactRef; unitId: string;
}
export type MarkStudyUnitReadOutput =
  | { status: "marked"; progress: StudyProgressData }
  | { status: "refused"; reason: string };

export interface ReadStudyProgressInput {
  tenantId: string; userId: string; publication: ArtifactRef;
}
export type ReadStudyProgressOutput =
  | { status: "found"; progress: StudyProgressData }
  | { status: "absent" };
