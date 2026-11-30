// Progressive delivery (PD01). The first usable draft stays available.
// Later revisions are refinements. A failed mandatory gate blocks
// acceptance and does not remove the draft.

export const MANDATORY_GATES = [
  "required-source",
  "source-attribution",
  "formula-correctness",
  "notation",
  "citation-integrity",
  "assignment-requirements",
  "draft-only",
  "human-approval",
] as const;
export type MandatoryGate = (typeof MANDATORY_GATES)[number];

export interface DeliveryRevision {
  revisionId: string;
  kind: "first-usable-draft" | "refinement";
  bodyHash: string;
}

export interface QualityGateResult {
  gate: MandatoryGate;
  passed: boolean;
}

export interface ProgressiveDelivery {
  revisions: readonly DeliveryRevision[];
  gates: readonly QualityGateResult[];
}

const HASH = /^[0-9a-f]{64}$/;

function assertRevision(revision: DeliveryRevision, kind: DeliveryRevision["kind"]): void {
  if (!revision.revisionId.trim() || revision.kind !== kind || !HASH.test(revision.bodyHash)) {
    throw new Error("a delivery revision needs an id, the right kind, and a sha256");
  }
}

export function openDelivery(first: DeliveryRevision): ProgressiveDelivery {
  assertRevision(first, "first-usable-draft");
  return { revisions: [first], gates: [] };
}

export function addRefinement(delivery: ProgressiveDelivery, revision: DeliveryRevision): ProgressiveDelivery {
  assertRevision(revision, "refinement");
  if (delivery.revisions.some(row => row.revisionId === revision.revisionId)) {
    const prior = delivery.revisions.find(row => row.revisionId === revision.revisionId)!;
    if (prior.bodyHash !== revision.bodyHash) throw new Error("revision id was used for a different body");
    return delivery;
  }
  return { ...delivery, revisions: [...delivery.revisions, revision] };
}

export function applyGates(delivery: ProgressiveDelivery, gates: readonly QualityGateResult[]): ProgressiveDelivery {
  const seen = new Set<MandatoryGate>();
  for (const result of gates) {
    if (!MANDATORY_GATES.includes(result.gate)) throw new Error("unknown quality gate");
    if (seen.has(result.gate)) throw new Error("quality gate was recorded twice");
    seen.add(result.gate);
  }
  return { ...delivery, gates };
}

export function deliveryStatus(delivery: ProgressiveDelivery): {
  firstDraft: DeliveryRevision;
  latest: DeliveryRevision;
  accepted: boolean;
  failedGates: readonly MandatoryGate[];
} {
  const firstDraft = delivery.revisions[0]!;
  const latest = delivery.revisions[delivery.revisions.length - 1]!;
  const failedGates = MANDATORY_GATES.filter(gate => {
    const result = delivery.gates.find(row => row.gate === gate);
    return result === undefined || !result.passed;
  });
  return { firstDraft, latest, accepted: failedGates.length === 0, failedGates };
}
