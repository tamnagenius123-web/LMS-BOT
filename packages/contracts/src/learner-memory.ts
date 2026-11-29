import {
  refKey, type Artifact, type ArtifactRef, type EvidenceRef, type Provenance,
} from "./artifacts.js";

// Learner-memory contracts (MY01): the Neural Wiki entry/revision/evidence,
// proposal/confirmation, snapshot and deletion contracts.
// Design source: LEARNER_MEMORY_ADDENDUM.md (LM-1) §§2–4, with
// ADDENDA_SUPPLEMENT.md taking precedence where they differ.
//
// The Neural Wiki is the canonical learner layer. USER.md and MEMORY.md
// are bounded projections generated from confirmed entries — projections,
// never sources. A memory body is a versioned artifact with kind
// "learner-entry" whose stable entryId equals its artifact ID (LM-1
// §3.1); ArtifactRef / EvidenceRef / Provenance are reused from
// artifacts.ts, not redefined. This module is contracts only: no
// storage, no broker, no Durable Object (MY02.1, MY03.1 build on it).
//
// Two separations are enforced by construction:
// - A confirmed state exists only with exact user evidence: the
//   confirmation binds the exact revision and content hash, and must
//   agree with the artifact's user-confirmed provenance. Silence, an
//   interrupted turn, or an agent's confidence is not confirmation.
// - Authority cannot be confused across tenants or across the
//   source/learner line: every reference is a typed ref carrying its
//   tenant, validators reject cross-tenant refs, and a learner entry
//   can never pose as a course source (its artifact kind is fixed).
// No field anywhere in this module carries a mastery percentage or a
// numeric relation strength: hypotheses stay labelled, dated and
// revisable instead of collapsing into a manufactured score (LM-1 §1).

export type LearnerEntryKind =
  | "profile_attribute" | "preference" | "goal" | "saved_note"
  | "concept_hypothesis" | "misconception_hypothesis" | "bridge"
  | "procedural_hint" | "tuning_overlay";

// Exact scope: global for this user, or one notebook / course / concept.
// Matching words never widen a scope (LM-1 §1).
export type LearnerScope =
  | { kind: "user" }
  | { kind: "notebook"; notebookId: string }
  | { kind: "course"; courseKey: string }
  | { kind: "concept"; courseKey: string; conceptId: string };

// What kind of claim this is about the learner — independent of the
// lifecycle and of the artifact provenance (LM-1 §3).
export type EpistemicState = "self_report" | "observed" | "inferred";

export type LearnerLifecycle =
  | "proposed" | "confirmed" | "active_derived" | "contested"
  | "superseded" | "archived" | "deleted";

export type LearnerSourceStatus = "current" | "source_changed" | "unavailable" | "not_applicable";

// The user's confirmation of one exact candidate revision. A decision
// about any other revision or hash is stale and fails (LM-1 §4.1).
export interface LearnerConfirmation {
  userId: string; revisionId: string; contentHash: string; confirmedAt: string;
}

export interface LearnerEntryData {
  entryKind: LearnerEntryKind;
  scope: LearnerScope;
  statement: string;
  epistemicState: EpistemicState;
  lifecycle: LearnerLifecycle;
  confirmation: LearnerConfirmation | null;
  validFrom: string | null;
  validUntil: string | null;
  evidenceWindow: { from: string; until: string } | null;
  supersedes: readonly ArtifactRef[];
  contradictedBy: readonly ArtifactRef[];
  alternatives: readonly ArtifactRef[];
  sourceStatus: LearnerSourceStatus;
}

export type LearnerEntry = Artifact<LearnerEntryData>;

export const LEARNER_LIFECYCLE_TRANSITIONS: Readonly<Record<LearnerLifecycle, readonly LearnerLifecycle[]>> = {
  proposed: ["confirmed", "archived", "deleted"],
  confirmed: ["contested", "superseded", "archived", "deleted"],
  active_derived: ["superseded", "archived", "deleted"],
  contested: ["confirmed", "superseded", "archived", "deleted"],
  superseded: ["archived", "deleted"],
  archived: ["deleted"],
  deleted: [],
};

export function canTransitionLearnerLifecycle(from: LearnerLifecycle, to: LearnerLifecycle): boolean {
  return LEARNER_LIFECYCLE_TRANSITIONS[from].includes(to);
}

const tenantRefs = (entry: LearnerEntry): readonly ArtifactRef[] => [
  ...entry.inputRefs, ...entry.evidenceRefs,
  ...entry.data.supersedes, ...entry.data.contradictedBy, ...entry.data.alternatives,
];

export function assertLearnerEntry(entry: LearnerEntry): void {
  if (entry.kind !== "learner-entry") throw new Error("not a learner-entry artifact");
  const d = entry.data;
  for (const ref of tenantRefs(entry)) {
    if (ref.tenantId !== entry.tenantId) throw new Error("cross-tenant reference in learner entry");
  }
  if (entry.evidenceRefs.some(r => refKey(r) === refKey(entry))) {
    throw new Error("learner entry cites itself as evidence");
  }
  const scope = d.scope;
  if ((scope.kind === "notebook" && !scope.notebookId)
    || (scope.kind === "course" && !scope.courseKey)
    || (scope.kind === "concept" && (!scope.courseKey || !scope.conceptId))) {
    throw new Error("invalid learner scope");
  }
  if (d.validFrom !== null && d.validUntil !== null && d.validFrom > d.validUntil) {
    throw new Error("invalid validity window");
  }
  if (d.evidenceWindow !== null && d.evidenceWindow.from > d.evidenceWindow.until) {
    throw new Error("invalid evidence window");
  }
  if (d.epistemicState === "inferred") {
    if (entry.provenance.state !== "derived") throw new Error("inferred entry needs derived provenance");
    if (!entry.evidenceRefs.length) throw new Error("inferred entry requires evidenceRefs");
  }
  if (d.epistemicState === "observed" && entry.provenance.state !== "original") {
    throw new Error("observed entry needs original provenance");
  }
  switch (d.lifecycle) {
    case "confirmed": {
      const c = d.confirmation;
      if (!c) throw new Error("confirmed entry requires a confirmation record");
      if (c.revisionId !== entry.revisionId || c.contentHash !== entry.contentHash) {
        throw new Error("stale confirmation: not bound to this revision and hash");
      }
      if (entry.provenance.state !== "user-confirmed"
        || entry.provenance.userId !== c.userId || entry.provenance.confirmedAt !== c.confirmedAt) {
        throw new Error("confirmation provenance does not agree with the confirmation record");
      }
      break;
    }
    case "proposed":
      if (d.confirmation !== null) throw new Error("proposed entry must not carry a confirmation");
      break;
    case "active_derived":
      // Reserved for clearly labelled saved notes and the separately
      // authorized bounded tuning configuration — never a back door
      // for an unapproved personal trait (LM-1 §3).
      if (d.confirmation !== null || entry.provenance.state !== "derived"
        || (d.entryKind !== "saved_note" && d.entryKind !== "tuning_overlay")) {
        throw new Error("active_derived is reserved for derived saved notes and tuning overlays");
      }
      break;
    case "deleted":
      if (d.statement !== "") throw new Error("deleted entry must not retain content");
      break;
    default:
      break;
  }
}

// ---------- proposals and decisions ----------

// An episode motivates a proposal; it is history, not durable knowledge.
// Episodes keep their own session/turn revision keys (LM-1 §3.1).
export interface EpisodeRef { tenantId: string; sessionId: string; turnRevision: string }

export interface MemoryProposal {
  operationId: string;
  tenantId: string;
  candidate: LearnerEntry; // lifecycle "proposed", confirmation null
  reason: string;
  episodeRefs: readonly EpisodeRef[];
  expiresAt: string | null;
  createdAt: string;
}

// The four answers the user can give a proposal (LM-1 §4.1). No endpoint
// accepts an agent-supplied confirmation principal: decidedByUserId is
// the authenticated user the broker session belongs to.
export type ProposalDecisionKind = "keep" | "edit-and-keep" | "not-now" | "dont-remember";

export interface ProposalDecisionRecord {
  operationId: string;
  decision: ProposalDecisionKind;
  decidedByUserId: string;
  candidateRevisionId: string;
  candidateContentHash: string;
  decidedAt: string;
  editedCandidate?: LearnerEntry; // required for "edit-and-keep"
  suppressionKey?: string; // required for "dont-remember", forbidden otherwise
}

export function assertProposalDecision(proposal: MemoryProposal, record: ProposalDecisionRecord): void {
  assertLearnerEntry(proposal.candidate);
  if (proposal.candidate.data.lifecycle !== "proposed") {
    throw new Error("proposal candidate is not in the proposed lifecycle");
  }
  if (record.operationId !== proposal.operationId) throw new Error("decision operation id mismatch");
  if (record.candidateRevisionId !== proposal.candidate.revisionId
    || record.candidateContentHash !== proposal.candidate.contentHash) {
    throw new Error("stale decision: not bound to the candidate revision and hash");
  }
  if (record.decision === "dont-remember") {
    if (!record.suppressionKey) throw new Error("dont-remember requires a suppression key");
  } else if (record.suppressionKey !== undefined) {
    throw new Error("suppression key is only recorded for dont-remember");
  }
  if (record.decision === "edit-and-keep") {
    const edited = record.editedCandidate;
    if (!edited) throw new Error("edit-and-keep requires the edited candidate");
    assertLearnerEntry(edited);
    if (edited.artifactId !== proposal.candidate.artifactId || edited.tenantId !== proposal.tenantId) {
      throw new Error("edited candidate is not the same entry");
    }
  } else if (record.editedCandidate !== undefined) {
    throw new Error("edited candidate is only recorded for edit-and-keep");
  }
}

// Every mutation carries a stable operation ID and content hash: a
// retry with the same ID and content returns the committed result; the
// same ID with different content fails (LM-1 §3.1).
export function assertOperationReplay(
  first: { operationId: string; contentHash: string },
  replay: { operationId: string; contentHash: string },
): void {
  if (first.operationId !== replay.operationId) throw new Error("operation replay id mismatch");
  if (first.contentHash !== replay.contentHash) {
    throw new Error("operation replay has different content for the same operation id");
  }
}

// ---------- notebooks ----------

export interface NotebookRef { tenantId: string; notebookId: string }

// A notebook's explicit source set at one revision. Retrieval reads
// only these members at these exact revisions; a missing or removed
// source is never replaced by remembered prose (LM-1 §5).
export interface NotebookSourceSet {
  notebookId: string;
  tenantId: string;
  revisionId: string;
  sources: readonly ArtifactRef[];
}

export function assertNotebookSourceSet(set: NotebookSourceSet): void {
  const seen = new Set<string>();
  for (const source of set.sources) {
    if (source.tenantId !== set.tenantId) throw new Error("notebook source tenant mismatch");
    const key = refKey(source);
    if (seen.has(key)) throw new Error("duplicate source in notebook source set");
    seen.add(key);
  }
}

// ---------- relations ----------

// Learner relations carry evidence and provenance, never an automatic
// numeric strength or mastery score (LM-1 §3.1).
export type LearnerRelationKind =
  | "supports" | "challenges" | "confuses_with" | "uses_bridge"
  | "prefers_representation" | "supersedes";

export interface LearnerRelation {
  relationId: string;
  revisionId: string;
  tenantId: string;
  fromEntryId: string;
  toEntryId: string;
  kind: LearnerRelationKind;
  evidenceRefs: readonly EvidenceRef[];
  provenance: Provenance;
  validFrom: string | null;
  validUntil: string | null;
}

export function assertLearnerRelation(relation: LearnerRelation): void {
  if (relation.fromEntryId === relation.toEntryId) throw new Error("relation links an entry to itself");
  for (const ref of relation.evidenceRefs) {
    if (ref.tenantId !== relation.tenantId) throw new Error("relation evidence tenant mismatch");
  }
  if (relation.validFrom !== null && relation.validUntil !== null
    && relation.validFrom > relation.validUntil) {
    throw new Error("invalid relation validity window");
  }
}

// ---------- snapshots ----------

// A snapshot freezes the learner context a run actually used: SOUL /
// USER / MEMORY hashes, the selected wiki revisions, the notebook
// source-set revision, the overlay and the context limits (LM-1 §3).
// Updates create a new snapshot; they never mutate a saved one.
export interface LearnerSnapshot {
  snapshotId: string;
  tenantId: string;
  soulHash: string;
  userProjectionHash: string;
  memoryProjectionHash: string;
  entryRevisions: readonly ArtifactRef[];
  notebookSourceSet: { notebookId: string; revisionId: string } | null;
  overlay: { overlayId: string; revisionId: string } | null;
  contextLimits: { maxEntries: number; maxRelations: number };
  createdAt: string;
}

export function assertLearnerSnapshot(snapshot: LearnerSnapshot): void {
  for (const ref of snapshot.entryRevisions) {
    if (ref.tenantId !== snapshot.tenantId) throw new Error("snapshot entry tenant mismatch");
  }
}

// ---------- deletion ----------

// The deletion record is deliberately non-content: identifiers needed
// to suppress resurrection and reconcile the operation, nothing the
// user asked to forget (LM-1 §4.3). Deleting a memory never deletes an
// independently uploaded source; erasing the underlying episodes is a
// separate explicit action, recorded by includeEpisodes.
export interface LearnerDeletionRecord {
  operationId: string;
  tenantId: string;
  entryId: string;
  recordedAt: string;
  status: "pending" | "complete";
  includeEpisodes: boolean;
}

export const deletionRecordPath = (operationId: string): string =>
  `memory/deletions/${operationId}.json`;

// Frozen snapshots preserve reproducibility, but they cannot resurrect
// deleted material: before replay/resume, a snapshot pinning a deleted
// entry is refused — pending deletions included, because a crash
// leaves deletion pending with retrieval refused (LM-1 §§3, 4.3).
export function assertSnapshotUsable(
  snapshot: LearnerSnapshot, deletions: readonly LearnerDeletionRecord[],
): void {
  const deleted = new Set(
    deletions.filter(d => d.tenantId === snapshot.tenantId).map(d => d.entryId),
  );
  for (const ref of snapshot.entryRevisions) {
    if (deleted.has(ref.artifactId)) throw new Error("snapshot pins a deleted entry");
  }
}

// ---------- projections ----------

// Rendered-body caps in Unicode code points (LM-1 §4.3). Overflow
// proposes a compaction; it never truncates mid-fact or silently
// discards a confirmed entry (that enforcement is MY05.1's; the bounds
// themselves are contract).
export const USER_PROJECTION_MAX_CODE_POINTS = 1375;
export const MEMORY_PROJECTION_MAX_CODE_POINTS = 2200;

// Demo-scale wiki and capture bounds (LM-1 §4.3).
export const MAX_ACTIVE_WIKI_ENTRIES = 500;
export const MAX_ACTIVE_WIKI_RELATIONS = 2000;
export const MAX_PENDING_PROPOSALS = 20;

export type ProjectionKind = "user" | "memory";

export interface LearnerProjection {
  kind: ProjectionKind;
  tenantId: string;
  bodyCodePoints: number;
  entryRevisions: readonly ArtifactRef[];
  contentHash: string;
  generatedAt: string;
}

export const codePointLength = (text: string): number => [...text].length;

export function projectionCap(kind: ProjectionKind): number {
  return kind === "user" ? USER_PROJECTION_MAX_CODE_POINTS : MEMORY_PROJECTION_MAX_CODE_POINTS;
}

// A projection is a view over confirmed entries of one tenant. A
// proposed, contested or other-tenant entry can never leak into the
// always-injected USER.md / MEMORY.md context.
export function assertLearnerProjection(
  projection: LearnerProjection, sourceEntries: readonly LearnerEntry[],
): void {
  if (projection.bodyCodePoints > projectionCap(projection.kind)) {
    throw new Error(`projection exceeds the ${projection.kind} cap of ${projectionCap(projection.kind)} code points`);
  }
  const byRef = new Map(sourceEntries.map(e => [refKey(e), e]));
  for (const ref of projection.entryRevisions) {
    if (ref.tenantId !== projection.tenantId) throw new Error("projection entry tenant mismatch");
    const source = byRef.get(refKey(ref));
    if (!source || source.data.lifecycle !== "confirmed") {
      throw new Error("projection is generated from confirmed entries only");
    }
  }
}
