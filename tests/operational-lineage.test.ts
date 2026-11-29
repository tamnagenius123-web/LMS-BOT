import assert from "node:assert/strict";
import test from "node:test";
import { objectKey, type OntologyIndex, type OntologyLink, type OntologyObjectRef } from "../packages/contracts/src/foundry-ontology.js";
import {
  projectOperationalLineage, reindexOperationalLineage,
  type LineageFact, type LineageGraph,
} from "../packages/core/src/operational-lineage.js";

const ref = (type: OntologyObjectRef["type"], objectId: string, sourceId: string | null = null): OntologyObjectRef =>
  ({ tenantId: "t1", type, objectId, sourceId });

const COURSE = ref("course", "course-1", "lms:course:1");
const RUN = ref("run", "run-1");
const DECISION = ref("decision_receipt", "decision-1");
const ACTION = ref("action_attempt", "action-1");
const OUTCOME = ref("outcome", "outcome-1");
const EVALUATION = ref("evaluation", "eval-1");
const TOOL = ref("tool_revision", "tool-1");
const OTHER_RUN = ref("run", "run-2");
const OTHER_ACTION = ref("action_attempt", "action-2");

const link = (type: OntologyLink["type"], from: OntologyObjectRef, to: OntologyObjectRef): OntologyLink =>
  ({ type, from, to });

const graph = (facts: readonly LineageFact[], links: readonly OntologyLink[]): LineageGraph => {
  const index: OntologyIndex = {
    sourceIds: new Set(facts.map(fact => fact.ref.sourceId).filter((id): id is string => id !== null)),
    objects: new Set(facts.map(fact => objectKey(fact.ref))),
  };
  return { facts, links, index };
};

const baseFacts: readonly LineageFact[] = [
  { ref: COURSE },
  { ref: RUN },
  { ref: DECISION, probability: 0.97 },
  { ref: ACTION },
  { ref: OUTCOME, external: "unknown" },
  { ref: EVALUATION },
  { ref: TOOL },
];

const baseLinks: readonly OntologyLink[] = [
  link("executed", RUN, ACTION),
  link("authorized_by", ACTION, DECISION),
  link("used_revision", RUN, TOOL),
  link("verified_by", OUTCOME, EVALUATION),
  link("evaluates", EVALUATION, RUN),
  link("evaluates", EVALUATION, OUTCOME),
  link("cites", EVALUATION, COURSE),
];

test("a decision probability does not verify an unknown external outcome", () => {
  const lineage = projectOperationalLineage(graph(baseFacts, baseLinks), RUN);
  assert.equal(lineage.outcomes.length, 1);
  assert.equal(lineage.outcomes[0]?.status, "unknown");
  assert.equal(JSON.stringify(lineage).includes("0.97"), false);
  assert.deepEqual(lineage.decisions, [DECISION]);
  assert.deepEqual(lineage.actions, [ACTION]);
  assert.deepEqual(lineage.revisions, [TOOL]);
  assert.deepEqual(lineage.unknownActions, []);
  assert.deepEqual(lineage.evidence, [EVALUATION, COURSE]);
});

test("an action with no outcome stays unknown instead of being dropped or marked verified", () => {
  const facts = baseFacts.filter(fact => fact.ref.objectId !== "outcome-1");
  const links = baseLinks.filter(item => item.type !== "verified_by");
  const lineage = projectOperationalLineage(graph(facts, links), RUN);
  assert.deepEqual(lineage.outcomes, []);
  assert.deepEqual(lineage.unknownActions, [ACTION]);
});

test("a verified outcome requires an evaluation, and a failed external effect stays failed", () => {
  const facts = baseFacts.map(fact => fact.ref.objectId === "outcome-1" ? { ...fact, external: "verified" as const } : fact);
  const verified = projectOperationalLineage(graph(facts, baseLinks), RUN);
  assert.equal(verified.outcomes[0]?.status, "verified");
  const declared = projectOperationalLineage(graph(facts, baseLinks.filter(item => item.type !== "verified_by")), RUN);
  assert.equal(declared.outcomes[0]?.status, "unknown");
  const failed = baseFacts.map(fact => fact.ref.objectId === "outcome-1" ? { ...fact, external: "failed" as const } : fact);
  assert.equal(projectOperationalLineage(graph(failed, baseLinks), RUN).outcomes[0]?.status, "failed");
});

test("reindex preserves source-owned facts and does not rewrite them from the trail", () => {
  const input = graph(baseFacts, baseLinks);
  const before = JSON.parse(JSON.stringify(input.facts)) as LineageFact[];
  const indexed = reindexOperationalLineage(input);
  assert.deepEqual(input.facts, before);
  assert.equal(indexed.owned.find(fact => fact.ref.type === "course")?.ref.sourceId, "lms:course:1");
  assert.equal(indexed.lineages.length, 1);
  const again = reindexOperationalLineage(input);
  assert.deepEqual(again.lineages, indexed.lineages);
  assert.deepEqual(again.owned, indexed.owned);
});

test("dangling and cross-tenant links are not part of the trail", () => {
  const foreign = { ...DECISION, tenantId: "t2", objectId: "decision-2" };
  const missing = ref("action_attempt", "missing");
  const links = [
    ...baseLinks,
    link("authorized_by", ACTION, foreign),
    link("executed", RUN, missing),
  ];
  const lineage = projectOperationalLineage(graph([...baseFacts, { ref: foreign }], links), RUN);
  assert.deepEqual(lineage.decisions, [DECISION]);
  assert.deepEqual(lineage.actions, [ACTION]);
  assert.throws(() => projectOperationalLineage(graph(baseFacts, baseLinks), OTHER_RUN), /run/);
  const second = projectOperationalLineage(graph([
    ...baseFacts,
    { ref: OTHER_RUN },
    { ref: OTHER_ACTION },
  ], [...baseLinks, link("executed", OTHER_RUN, OTHER_ACTION)]), OTHER_RUN);
  assert.deepEqual(second.actions, [OTHER_ACTION]);
  assert.deepEqual(second.unknownActions, [OTHER_ACTION]);
  assert.deepEqual(second.outcomes, []);
});
