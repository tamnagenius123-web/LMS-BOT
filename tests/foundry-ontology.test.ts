import assert from "node:assert/strict";
import test from "node:test";
import {
  LINK_SPECS, OBJECT_OWNERSHIP, objectKey, ownershipOf, validateLink,
  validateObjectRef, validateOverwrite,
  type OntologyIndex, type OntologyLinkType, type OntologyObjectRef,
  type OntologyObjectType,
} from "../packages/contracts/src/foundry-ontology.js";

// Synthetic fixtures only: invented tenants, courses and source IDs.
const COURSE: OntologyObjectRef = {
  tenantId: "t1", type: "course", objectId: "course-1", sourceId: "lms:course:2150628401",
};
const NOTICE: OntologyObjectRef = {
  tenantId: "t1", type: "notice", objectId: "notice-1", sourceId: "lms:notice:101",
};
const ASSIGNMENT: OntologyObjectRef = {
  tenantId: "t1", type: "assignment", objectId: "assignment-1", sourceId: "lms:assignment:55",
};
const TRANSCRIPT: OntologyObjectRef = {
  tenantId: "t1", type: "source_revision", objectId: "transcript-1", sourceId: "lms:media:9001:r1",
};
const TRANSCRIPT_R2: OntologyObjectRef = {
  tenantId: "t1", type: "source_revision", objectId: "transcript-1", sourceId: "lms:media:9001:r2",
};
const NOTE: OntologyObjectRef = {
  tenantId: "t1", type: "learner_entry", objectId: "note-1", sourceId: null,
};
const SUMMARY: OntologyObjectRef = {
  tenantId: "t1", type: "summary", objectId: "summary-1", sourceId: null,
};
const RUN: OntologyObjectRef = {
  tenantId: "t1", type: "run", objectId: "run-1", sourceId: null,
};
const TOOL_REV: OntologyObjectRef = {
  tenantId: "t1", type: "tool_revision", objectId: "tool-1", sourceId: null,
};

const ALL_REFS = [COURSE, NOTICE, ASSIGNMENT, TRANSCRIPT, TRANSCRIPT_R2, NOTE, SUMMARY, RUN, TOOL_REV];
const index: OntologyIndex = {
  sourceIds: new Set(ALL_REFS.map(r => r.sourceId).filter((s): s is string => s !== null)),
  objects: new Set(ALL_REFS.map(r => objectKey(r))),
};

test("ownership table classifies every object type exactly once", () => {
  const types = Object.keys(OBJECT_OWNERSHIP) as OntologyObjectType[];
  assert.equal(types.length, 20);
  const byClass = (cls: string) => types.filter(t => OBJECT_OWNERSHIP[t] === cls).sort();
  assert.deepEqual(byClass("source"), ["assignment", "course", "notice", "source_revision"]);
  assert.deepEqual(byClass("derived"), ["concept_link", "learner_interpretation", "summary"]);
  assert.equal(byClass("application").length, 13);
  assert.equal(ownershipOf("assignment"), "source");
  assert.equal(ownershipOf("learner_entry"), "application");
  assert.equal(ownershipOf("summary"), "derived");
});

test("every link type has a spec with non-empty endpoints", () => {
  const linkTypes = Object.keys(LINK_SPECS) as OntologyLinkType[];
  assert.equal(linkTypes.length, 11);
  for (const lt of linkTypes) {
    assert.ok(LINK_SPECS[lt].from.length > 0, lt);
    assert.ok(LINK_SPECS[lt].to.length > 0, lt);
  }
});

test("a source-owned ref with a known source ID is valid", () => {
  assert.deepEqual(validateObjectRef(NOTICE, index), { status: "valid" });
  assert.deepEqual(validateObjectRef(NOTE, index), { status: "valid" });
});

test("a source-owned ref with an unknown or missing source ID is refused", () => {
  const unknown = validateObjectRef({ ...NOTICE, sourceId: "lms:notice:does-not-exist" }, index);
  assert.equal(unknown.status, "refused");
  if (unknown.status === "refused") assert.equal(unknown.code, "invalid_source_id");
  const missing = validateObjectRef({ ...NOTICE, sourceId: null }, index);
  assert.equal(missing.status, "refused");
  if (missing.status === "refused") assert.equal(missing.code, "invalid_source_id");
});

test("a non-source ref claiming a source ID is refused", () => {
  const posing = validateObjectRef({ ...SUMMARY, sourceId: "lms:media:9001:r1" }, index);
  assert.equal(posing.status, "refused");
  if (posing.status === "refused") assert.equal(posing.code, "unexpected_source_id");
});

test("an empty object id is refused", () => {
  const empty = validateObjectRef({ ...NOTE, objectId: "  " }, index);
  assert.equal(empty.status, "refused");
  if (empty.status === "refused") assert.equal(empty.code, "invalid_object_id");
});

test("a well-typed link between existing objects is valid", () => {
  assert.deepEqual(
    validateLink({ type: "belongs_to_course", from: NOTICE, to: COURSE }, index),
    { status: "valid" },
  );
  assert.deepEqual(
    validateLink({ type: "supersedes", from: TRANSCRIPT_R2, to: TRANSCRIPT }, index),
    { status: "valid" },
  );
  assert.deepEqual(
    validateLink({ type: "cites", from: SUMMARY, to: TRANSCRIPT }, index),
    { status: "valid" },
  );
  assert.deepEqual(
    validateLink({ type: "used_revision", from: RUN, to: TOOL_REV }, index),
    { status: "valid" },
  );
});

test("a link to a missing object is refused as dangling", () => {
  const ghost: OntologyObjectRef = {
    tenantId: "t1", type: "course", objectId: "course-404", sourceId: "lms:course:0000",
  };
  const idx2: OntologyIndex = {
    sourceIds: new Set([...index.sourceIds, "lms:course:0000"]),
    objects: index.objects,
  };
  const r = validateLink({ type: "belongs_to_course", from: NOTICE, to: ghost }, idx2);
  assert.equal(r.status, "refused");
  if (r.status === "refused") assert.equal(r.code, "dangling_link");
});

test("a link whose endpoint types violate the spec is refused", () => {
  const r = validateLink({ type: "belongs_to_course", from: NOTE, to: COURSE }, index);
  assert.equal(r.status, "refused");
  if (r.status === "refused") assert.equal(r.code, "link_endpoint_type");
  const r2 = validateLink({ type: "supersedes", from: SUMMARY, to: TRANSCRIPT }, index);
  assert.equal(r2.status, "refused");
  if (r2.status === "refused") assert.equal(r2.code, "link_endpoint_type");
});

test("a cross-tenant link is refused", () => {
  const other: OntologyObjectRef = { ...COURSE, tenantId: "t2" };
  const idx2: OntologyIndex = {
    sourceIds: index.sourceIds,
    objects: new Set([...index.objects, objectKey(other)]),
  };
  const r = validateLink({ type: "belongs_to_course", from: NOTICE, to: other }, idx2);
  assert.equal(r.status, "refused");
  if (r.status === "refused") assert.equal(r.code, "cross_tenant_link");
});

test("a saved note cannot overwrite an LMS deadline or a transcript", () => {
  const deadline = validateOverwrite({ actor: NOTE, target: ASSIGNMENT }, index);
  assert.equal(deadline.status, "refused");
  if (deadline.status === "refused") assert.equal(deadline.code, "source_fact_immutable");
  const transcript = validateOverwrite({ actor: SUMMARY, target: TRANSCRIPT }, index);
  assert.equal(transcript.status, "refused");
  if (transcript.status === "refused") assert.equal(transcript.code, "source_fact_immutable");
});

test("one source object cannot overwrite another source object", () => {
  const r = validateOverwrite({ actor: COURSE, target: NOTICE }, index);
  assert.equal(r.status, "refused");
  if (r.status === "refused") assert.equal(r.code, "source_fact_immutable");
});

test("a newer revision of the same source object may replace it", () => {
  assert.deepEqual(validateOverwrite({ actor: TRANSCRIPT_R2, target: TRANSCRIPT }, index),
    { status: "valid" });
  assert.deepEqual(validateOverwrite({ actor: NOTE, target: SUMMARY }, index),
    { status: "valid" });
});
