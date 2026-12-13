import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import type { TaskKind } from "./model.js";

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
  grounding?: StudyGrounding;
}

// RAG-06's source check over model-written body text ("generated-interpretation" and "body" blocks). A
// removed block is not on the page; `block` is its index in the writer's output. A member the writer
// cited only through removed text is listed as missing coverage instead of silently disappearing.
// `unchecked` counts blocks whose anchor has no readable source text (a page anchor).
export interface StudyGrounding {
  checked: number;
  unchecked: number;
  removed: readonly { unitId: string; block: number; reason: string }[];
  missing: readonly { member: ArtifactRef; note: string }[];
}

// The per-call record of the generation: which broker tasks ran, at
// which routed effort, and what the broker settled for each (F5-R12).
export interface StudyGenerationRecord {
  model: string;
  calls: readonly { task: TaskKind; effort: string; accountedUSD: number; settled?: import("./model.js").SettledCallCost }[];
  accountedUSD: number;
}

export interface StudyPageDraftData {
  // Present on drafts generated with a versioned house format and validated input pack.
  houseFormatRevision?: string;
  buildCacheKey?: string;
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
  /** Server-issued committed collection receipt for an automatically assembled evidence pack. */
  collectionSnapshot?: ArtifactRef;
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
