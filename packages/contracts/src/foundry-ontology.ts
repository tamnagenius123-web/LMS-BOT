// Foundry ontology contracts (FO01): the connected graph's object and
// link types, grouped by state ownership, with the validation rules every
// surface (UI, voice, Python, browser, MCP) applies identically.
// Design source: LMS_BOT_PRIME_FOUNDRY_FEEDBACK_RESEARCH.md §5 (PRIME),
// with ROUND2_SUPPLEMENT.md taking precedence where they differ.
// Dispositions adapted, per PRIME §5.1: HelixDB/helix-foundry's
// source-scoped drafts validated against source IDs; gura105/
// operational-ontology's small declared object/link/action model (its
// self-declared identity and unscoped audit are NOT adopted — refs here
// are tenant-scoped); semantica's frozen, provenance-filtered views
// (FO02 builds the lineage projection over these contracts).
//
// Three ownership classes (PRIME §5.2):
// - source: facts owned by the originating system (LMS/Canvas). They are
//   identified by an exact source ID and can be replaced only by a newer
//   revision of the same source object — never overwritten by learner or
//   derived material. A saved note can say what the learner believes; it
//   cannot overwrite an LMS deadline or an original transcript.
// - application: user/application-owned state (Neural Wiki entries,
//   notebooks, confirmed automations) and immutable operational
//   artifacts (tool/skill revisions, evaluations, experiments, runs and
//   their receipts/outcomes).
// - derived: proposed material (summaries, concept links, inferred
//   learner interpretations). It points to evidence through links;
//   provenance and confirmation govern its consumption (MY01, FO02).
//
// Schema and link definitions live here, in released code. Agent-
// generated ontology changes are bounded instance/link proposals
// validated against this registry — never new types or capabilities.
// This module is contracts only: no storage, no projection (FO02).

export type OntologyOwnership = "source" | "application" | "derived";

export type SourceObjectType = "course" | "notice" | "assignment" | "source_revision";
export type ApplicationObjectType =
  | "learner_entry" | "notebook" | "automation_registration"
  | "tool_revision" | "skill_revision" | "evaluation" | "experiment" | "experiment_assignment"
  | "run" | "decision_receipt" | "action_attempt" | "outcome" | "feedback_summary";
export type DerivedObjectType = "summary" | "concept_link" | "learner_interpretation";
export type OntologyObjectType = SourceObjectType | ApplicationObjectType | DerivedObjectType;

export const OBJECT_OWNERSHIP: Readonly<Record<OntologyObjectType, OntologyOwnership>> = {
  course: "source", notice: "source", assignment: "source", source_revision: "source",
  learner_entry: "application", notebook: "application", automation_registration: "application",
  tool_revision: "application", skill_revision: "application", evaluation: "application",
  experiment: "application", experiment_assignment: "application",
  run: "application", decision_receipt: "application", action_attempt: "application",
  outcome: "application", feedback_summary: "application",
  summary: "derived", concept_link: "derived", learner_interpretation: "derived",
};

export const ownershipOf = (type: OntologyObjectType): OntologyOwnership => OBJECT_OWNERSHIP[type];

// A reference to one ontology object. Source-owned refs carry the exact
// originating source identifier (validated against the source index);
// application and derived refs carry null — they reach sources through
// links, never by claiming a source identity.
export interface OntologyObjectRef {
  tenantId: string;
  type: OntologyObjectType;
  objectId: string;
  sourceId: string | null;
}

export const objectKey = (ref: OntologyObjectRef): string =>
  JSON.stringify([ref.tenantId, ref.type, ref.objectId]);

// The caller-supplied view of what exists: the exact source identifiers
// seen in source artifacts, and the keys of materialized objects. A link
// whose endpoints are not both present is dangling and refused.
export interface OntologyIndex {
  sourceIds: ReadonlySet<string>;
  objects: ReadonlySet<string>;
}

export type OntologyRefusalCode =
  | "invalid_object_id" | "invalid_source_id" | "unexpected_source_id"
  | "link_endpoint_type" | "dangling_link" | "cross_tenant_link"
  | "source_fact_immutable";

export type OntologyValidation =
  | { status: "valid" }
  | { status: "refused"; code: OntologyRefusalCode; reason: string };

const refused = (code: OntologyRefusalCode, reason: string): OntologyValidation =>
  ({ status: "refused", code, reason });
const VALID: OntologyValidation = { status: "valid" };

export function validateObjectRef(ref: OntologyObjectRef, index: OntologyIndex): OntologyValidation {
  if (!ref.objectId || !ref.objectId.trim())
    return refused("invalid_object_id", "an ontology object id must be non-empty");
  if (ownershipOf(ref.type) === "source") {
    if (ref.sourceId === null || !index.sourceIds.has(ref.sourceId))
      return refused("invalid_source_id",
        `source-owned ${ref.type} must carry an exact source id known to the source index`);
    return VALID;
  }
  if (ref.sourceId !== null)
    return refused("unexpected_source_id",
      `${ref.type} is ${ownershipOf(ref.type)}-owned and cannot claim a source id`);
  return VALID;
}

export type OntologyLinkType =
  | "belongs_to_course" | "supersedes" | "cites"
  | "used_revision" | "selected" | "authorized_by" | "executed" | "verified_by" | "evaluates"
  | "derived_from" | "interprets";

export interface OntologyLinkSpec {
  from: readonly OntologyObjectType[];
  to: readonly OntologyObjectType[];
}

const ALL_TYPES = Object.keys(OBJECT_OWNERSHIP) as OntologyObjectType[];
const SOURCE_TYPES: readonly OntologyObjectType[] = ["course", "notice", "assignment", "source_revision"];

// Link endpoint rules (PRIME §5.2). Operational-trail links connect the
// run/decision/action/outcome chain; FO02 projects lineage over them.
export const LINK_SPECS: Readonly<Record<OntologyLinkType, OntologyLinkSpec>> = {
  belongs_to_course: { from: ["notice", "assignment", "source_revision"], to: ["course"] },
  supersedes: { from: ["source_revision"], to: ["source_revision"] },
  cites: {
    from: ["notice", "learner_entry", "notebook", "summary", "evaluation", "feedback_summary"],
    to: SOURCE_TYPES,
  },
  used_revision: { from: ["run"], to: ["tool_revision", "skill_revision"] },
  selected: { from: ["decision_receipt"], to: ["tool_revision", "skill_revision", "experiment"] },
  authorized_by: { from: ["action_attempt"], to: ["decision_receipt"] },
  executed: { from: ["run"], to: ["action_attempt"] },
  verified_by: { from: ["outcome"], to: ["evaluation"] },
  evaluates: { from: ["evaluation"], to: ["run", "action_attempt", "outcome"] },
  derived_from: { from: ["summary", "concept_link", "learner_interpretation"], to: ALL_TYPES },
  interprets: { from: ["learner_interpretation"], to: [...SOURCE_TYPES, "learner_entry"] },
};

export interface OntologyLink {
  type: OntologyLinkType;
  from: OntologyObjectRef;
  to: OntologyObjectRef;
}

export function validateLink(link: OntologyLink, index: OntologyIndex): OntologyValidation {
  for (const ref of [link.from, link.to]) {
    const v = validateObjectRef(ref, index);
    if (v.status === "refused") return v;
  }
  if (link.from.tenantId !== link.to.tenantId)
    return refused("cross_tenant_link", "an ontology link cannot span tenants");
  const spec = LINK_SPECS[link.type];
  if (!spec.from.includes(link.from.type) || !spec.to.includes(link.to.type))
    return refused("link_endpoint_type",
      `${link.type} does not connect ${link.from.type} to ${link.to.type}`);
  if (!index.objects.has(objectKey(link.from)) || !index.objects.has(objectKey(link.to)))
    return refused("dangling_link", "both link endpoints must resolve to existing objects");
  return VALID;
}

export interface OntologyOverwrite {
  actor: OntologyObjectRef;
  target: OntologyObjectRef;
}

// The ownership write rule: a source-owned fact is replaced only by a
// newer revision of the same source object (same tenant, type and
// object id, carrying its own validated source id — the supersedes
// chain). Every other overwrite of a source-owned target is refused,
// whoever the actor is: learner notes, derived summaries and even other
// source objects cannot rewrite an LMS fact.
export function validateOverwrite(write: OntologyOverwrite, index: OntologyIndex): OntologyValidation {
  for (const ref of [write.actor, write.target]) {
    const v = validateObjectRef(ref, index);
    if (v.status === "refused") return v;
  }
  if (ownershipOf(write.target.type) !== "source") return VALID;
  const sameSourceObject = write.actor.type === write.target.type
    && write.actor.objectId === write.target.objectId
    && write.actor.tenantId === write.target.tenantId;
  return sameSourceObject ? VALID : refused("source_fact_immutable",
    `${write.target.type} is source-owned; only a newer revision of the same source object replaces it`);
}
