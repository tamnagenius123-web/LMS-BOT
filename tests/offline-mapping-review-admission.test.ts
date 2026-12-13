// U48.3: the offline-mapping-review task type enters only through admitTaskType (TX01; ROUND5_DELTA section 1.3), with
// a review by a session other than the one that wrote and will execute it. Admission is a record, not a binding (U48.4).
import assert from "node:assert/strict";
import test from "node:test";

import { admitTaskType, type AdmissionReview, type FutureTaskTypeManifest } from "../packages/contracts/src/task-type-admission.js";
import {
  OFFLINE_MAPPING_REVIEW_MANIFEST, OFFLINE_MAPPING_REVIEW_REVIEW,
} from "../packages/contracts/src/offline-mapping-review-manifest.js";
import { TASK_TYPE_CATALOG } from "../packages/contracts/src/task-type-catalog.js";
import { REGISTERED_TASK_TYPES } from "../packages/contracts/src/task-type-manifest.js";

const M = OFFLINE_MAPPING_REVIEW_MANIFEST, R = OFFLINE_MAPPING_REVIEW_REVIEW;
function refusal(candidate: FutureTaskTypeManifest, review: AdmissionReview): string {
  const result = admitTaskType(candidate, review);
  assert.equal(result.status, "refused");
  return (result as Extract<typeof result, { status: "refused" }>).reasons.join("; ");
}

test("offline-mapping-review is refused without a review", () => {
  assert.match(refusal(M, undefined as unknown as AdmissionReview), /reviewer/);
  assert.match(refusal(M, { ...R, reviewerId: "" }), /reviewer/);
  assert.match(refusal(M, { ...R, reviewedAt: "" }), /review time/);
});

test("offline-mapping-review is refused when its author or an executor reviews it", () => {
  const dated = { ...R, reviewedAt: "2026-12-14T06:00:00+09:00" }; // isolate independence from the review-time rule
  assert.match(refusal(M, { ...dated, reviewerId: R.submittedBy }), /independent/);
  for (const executor of M.permittedExecutors) assert.match(refusal(M, { ...dated, reviewerId: executor }), /independent/);
});

test("offline-mapping-review is refused when a section 1.3 field is missing", () => {
  const R = { ...OFFLINE_MAPPING_REVIEW_REVIEW, reviewedAt: "2026-12-14T06:00:00+09:00" }; // only the field's reason applies
  for (const key of ["inputs", "evidencePrerequisites", "pluginConnections", "permittedExecutors", "humanGates",
    "outputContracts", "observableCompletion"] as const) {
    assert.match(refusal({ ...M, [key]: [] }, R), new RegExp(key), key);
  }
  assert.match(refusal({ ...M, bk04Interaction: "" }, R), /BK04/);
  assert.match(refusal({ ...M, actionGatewayInteraction: "" }, R), /action gateway/);
  assert.match(refusal({ ...M, retrySemantics: { ...M.retrySemantics, idempotency: "" } }, R), /idempotency/);
  assert.match(refusal({ ...M, executionAuthority: undefined as unknown as FutureTaskTypeManifest["executionAuthority"] }, R), /executionAuthority/);
  assert.match(refusal({ ...M, stages: [] }, R), /stage/);
  assert.match(refusal({ ...M, effortProfile: "" as FutureTaskTypeManifest["effortProfile"] }, R), /effort profile/);
});

test("with the independent review recorded in the PR, offline-mapping-review is admitted, and nothing else changes", () => {
  const result = admitTaskType(M, R);
  assert.equal(result.status, "admitted", result.status === "refused" ? result.reasons.join("; ") : "");
  const { admission } = result as Extract<typeof result, { status: "admitted" }>;
  assert.equal(admission.admissionKey, "offline-mapping-review@1.0.0");
  assert.deepEqual(admission.review, R);
  assert.notEqual(R.reviewerId, R.submittedBy);
  // Admission grants no execution, payment or gateway authority: the taxonomy and catalog are unchanged (binding is U48.4).
  assert.equal(REGISTERED_TASK_TYPES.length, 11);
  assert.ok(!TASK_TYPE_CATALOG.some(entry => String(entry.manifest.taskType) === "offline-mapping-review"));
});

test("the manifest states the card's contract: one reasoning stage, BYOK metering, proposals the student judges and that are never applied", () => {
  const reasoning = M.stages.filter(s => s.execution === "reasoning");
  assert.deepEqual(reasoning.map(s => s.stageId), ["textbook-typo"]);
  assert.deepEqual(M.stages.filter(s => s.execution === "deterministic").map(s => s.stageId), ["align", "stt-corrections", "typo-accept", "readback"]);
  assert.deepEqual(M.executionAuthority, { kind: "no-external-action" });
  assert.match(M.bk04Interaction, /paid counter/); assert.match(M.bk04Interaction, /daily cap/); assert.match(M.bk04Interaction, /own .*key/);
  assert.ok(M.humanGates.some(g => /shown in 매핑 검토 as proposals/.test(g) && /F4-R13/.test(g)));
  assert.ok(M.humanGates.some(g => /never applied/.test(g)));
  assert.ok(M.outputContracts.some(c => /verbatim/.test(c) && /block/.test(c) && /page/.test(c)));
  for (const field of ["lecturerSpeech", "materialText", "textbookTypos", "sttCorrections"]) assert.ok(M.outputContracts.some(c => c.includes("MappingResult." + field)), field);
  assert.ok(M.outputContracts.some(c => c.includes("'budget-wait'")), "a capped stage has its own retryable state");
  assert.match(M.retrySemantics.idempotency, /U48\.4/);
});
