import {
  objectKey, ownershipOf, validateLink,
  type OntologyIndex, type OntologyLink, type OntologyObjectRef,
} from "../../contracts/src/foundry-ontology.js";

// Operational lineage (FO02). A pure projection over the FO01 graph:
// run, decision, action, outcome and the evidence that verifies them.
// Reindex does not rewrite source-owned facts. An unknown external effect
// stays unknown, and a decision probability is not an outcome.

export type ExternalEffect = "verified" | "failed" | "unknown";

export interface LineageFact {
  ref: OntologyObjectRef;
  probability?: number;
  external?: ExternalEffect;
}

export interface LineageGraph {
  facts: readonly LineageFact[];
  links: readonly OntologyLink[];
  index: OntologyIndex;
}

export interface ProjectedOutcome {
  ref: OntologyObjectRef;
  status: ExternalEffect;
}

export interface OperationalLineage {
  run: OntologyObjectRef;
  revisions: readonly OntologyObjectRef[];
  decisions: readonly OntologyObjectRef[];
  actions: readonly OntologyObjectRef[];
  outcomes: readonly ProjectedOutcome[];
  unknownActions: readonly OntologyObjectRef[];
  evidence: readonly OntologyObjectRef[];
}

const same = (ref: OntologyObjectRef, key: string): boolean => objectKey(ref) === key;

function accepted(graph: LineageGraph, link: OntologyLink, tenantId: string): boolean {
  if (link.from.tenantId !== tenantId || link.to.tenantId !== tenantId) return false;
  return validateLink(link, graph.index).status === "valid";
}

function outcomeStatus(fact: LineageFact, verified: boolean): ExternalEffect {
  if (fact.external === "failed") return "failed";
  if (fact.external === "verified" && verified) return "verified";
  return "unknown";
}

export function projectOperationalLineage(graph: LineageGraph, run: OntologyObjectRef): OperationalLineage {
  const owned = JSON.stringify(graph.facts.filter(fact => ownershipOf(fact.ref.type) === "source"));
  const factFor = (ref: OntologyObjectRef): LineageFact | undefined =>
    graph.facts.find(fact => same(fact.ref, objectKey(ref)));
  if (run.type !== "run" || !factFor(run)) throw new Error("run is not in the graph");
  const links = graph.links.filter(link => accepted(graph, link, run.tenantId));
  const points = (type: OntologyLink["type"], from: OntologyObjectRef): OntologyObjectRef[] =>
    links.filter(link => link.type === type && same(link.from, objectKey(from))).map(link => link.to);
  const actions = points("executed", run).filter(ref => ref.type === "action_attempt");
  const actionKeys = new Set(actions.map(objectKey));
  const decisions = unique(actions.flatMap(action =>
    points("authorized_by", action).filter(ref => ref.type === "decision_receipt")));
  const revisions = points("used_revision", run);
  const evaluations = unique(links.filter(link => link.type === "evaluates" && link.from.type === "evaluation"
    && (same(link.to, objectKey(run)) || actionKeys.has(objectKey(link.to)))).map(link => link.from));
  const evaluationKeys = new Set(evaluations.map(objectKey));
  const outcomeRefs = unique([
    ...links.filter(link => link.type === "verified_by" && link.from.type === "outcome"
      && evaluationKeys.has(objectKey(link.to))).map(link => link.from),
    ...links.filter(link => link.type === "evaluates" && evaluationKeys.has(objectKey(link.from))
      && link.to.type === "outcome").map(link => link.to),
  ]);
  const outcomes: ProjectedOutcome[] = outcomeRefs.map(ref => {
    const fact = factFor(ref);
    const verified = links.some(link => link.type === "verified_by" && same(link.from, objectKey(ref))
      && evaluationKeys.has(objectKey(link.to)));
    return { ref, status: fact ? outcomeStatus(fact, verified) : "unknown" };
  });
  const evidence = unique([
    ...evaluations,
    ...evaluations.flatMap(evaluation => points("cites", evaluation)),
    ...outcomeRefs.flatMap(outcome => points("cites", outcome)),
  ]);
  if (owned !== JSON.stringify(graph.facts.filter(fact => ownershipOf(fact.ref.type) === "source")))
    throw new Error("projection rewrote owned state");
  return {
    run, revisions, decisions, actions, outcomes,
    // An action with no recorded outcome is unknown. It is not dropped and it is not verified.
    unknownActions: outcomes.length === 0 ? actions : [],
    evidence,
  };
}

function unique(refs: readonly OntologyObjectRef[]): OntologyObjectRef[] {
  const seen = new Set<string>();
  const out: OntologyObjectRef[] = [];
  for (const ref of refs) {
    const key = objectKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

export function reindexOperationalLineage(graph: LineageGraph): {
  owned: readonly LineageFact[];
  lineages: readonly OperationalLineage[];
} {
  const lineages = graph.facts.filter(fact => fact.ref.type === "run")
    .map(fact => projectOperationalLineage(graph, fact.ref));
  return {
    owned: graph.facts.filter(fact => ownershipOf(fact.ref.type) === "source"),
    lineages,
  };
}
