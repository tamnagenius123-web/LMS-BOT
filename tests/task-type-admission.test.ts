import assert from "node:assert/strict";
import test from "node:test";

import {
  ATTENDANCE_MARKER_EVIDENCE,
  admitTaskType,
  type AdmissionReview,
  type AdmittedTaskType,
  type FutureTaskTypeManifest,
} from "../packages/contracts/src/task-type-admission.js";
import { ATTENDANCE_EXECUTE_EXAMPLE } from "../packages/contracts/src/task-type-admission-example.js";
import { TASK_TYPE_CATALOG } from "../packages/contracts/src/task-type-catalog.js";
import { REGISTERED_TASK_TYPES } from "../packages/contracts/src/task-type-manifest.js";

const review: AdmissionReview = {
  submittedBy: "agent:attendance-builder",
  reviewerId: "agent:independent-reviewer",
  reviewedAt: "2026-12-13T10:00:00+09:00",
};

function admitted(candidate: FutureTaskTypeManifest, prior: readonly AdmittedTaskType[] = []): AdmittedTaskType {
  const result = admitTaskType(candidate, review, prior);
  assert.equal(result.status, "admitted", result.status === "refused" ? result.reasons.join("; ") : "");
  return (result as Extract<typeof result, { status: "admitted" }>).admission;
}

function refusal(candidate: FutureTaskTypeManifest, by: AdmissionReview = review, prior: readonly AdmittedTaskType[] = []): string {
  const result = admitTaskType(candidate, by, prior);
  assert.equal(result.status, "refused");
  return (result as Extract<typeof result, { status: "refused" }>).reasons.join("; ");
}

test("worked example: attendance-execute is admitted under U34 semantics without becoming a twelfth type", () => {
  const admission = admitted(ATTENDANCE_EXECUTE_EXAMPLE);
  assert.equal(admission.taskType, "attendance-execute");
  assert.equal(admission.admissionKey, "attendance-execute@1.0.0");
  assert.deepEqual(admission.review, review);
  assert.deepEqual(admission.manifest.executionAuthority, {
    kind: "standing-opt-in",
    optInScope: "course-semester",
    afterOptIn: "quiet-execution",
    renewedConfirmationOn: ["disagreement", "ambiguity"],
  });
  assert.ok(admission.manifest.evidencePrerequisites.includes(ATTENDANCE_MARKER_EVIDENCE));
  assert.ok(Object.isFrozen(admission.manifest) && Object.isFrozen(admission.manifest.stages));
  // Admission is a separate record: the eleven-type taxonomy and its catalog are unchanged.
  assert.equal(REGISTERED_TASK_TYPES.length, 11);
  assert.equal(TASK_TYPE_CATALOG.length, 11);
  assert.ok(!TASK_TYPE_CATALOG.some(entry => String(entry.manifest.taskType) === "attendance-execute"));
});

test("attendance is judged only from the literal attendance marker, never from progress", () => {
  const withoutMarker = ATTENDANCE_EXECUTE_EXAMPLE.evidencePrerequisites.filter(item => item !== ATTENDANCE_MARKER_EVIDENCE);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, evidencePrerequisites: withoutMarker }), /literal '출석' marker/);
  assert.match(refusal({
    ...ATTENDANCE_EXECUTE_EXAMPLE,
    evidencePrerequisites: [...ATTENDANCE_EXECUTE_EXAMPLE.evidencePrerequisites, "lecture progress percentage"],
  }), /progress/);
  assert.match(refusal({
    ...ATTENDANCE_EXECUTE_EXAMPLE,
    observableCompletion: [...ATTENDANCE_EXECUTE_EXAMPLE.observableCompletion, "진도율 100%"],
  }), /progress/);
});

test("attendance-execute needs one opt-in per course/semester, quiet execution and renewed confirmation", () => {
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, executionAuthority: { kind: "per-execution-approval" } }), /standing opt-in/);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, executionAuthority: { kind: "no-external-action" } }), /standing opt-in/);
  assert.match(refusal({
    ...ATTENDANCE_EXECUTE_EXAMPLE,
    executionAuthority: { ...ATTENDANCE_EXECUTE_EXAMPLE.executionAuthority, renewedConfirmationOn: ["disagreement"] } as FutureTaskTypeManifest["executionAuthority"],
  }), /disagreement and ambiguity/);
  assert.match(refusal({
    ...ATTENDANCE_EXECUTE_EXAMPLE,
    humanGates: ATTENDANCE_EXECUTE_EXAMPLE.humanGates.filter(gate => !/renewed confirmation/.test(gate)),
  }), /human gate/);
});

test("existing attendance operations and registered types are not admitted as new types", () => {
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, taskType: "attendance-read" }), /existing operation/);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, taskType: "attendance-notify" }), /existing operation/);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, taskType: "study-page" }), /registered task type/);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, taskType: "Attendance Execute" }), /kebab-case/);
});

test("review must be independent of the executing agent", () => {
  assert.match(refusal(ATTENDANCE_EXECUTE_EXAMPLE, { ...review, reviewerId: review.submittedBy }), /independent/);
  assert.match(refusal(ATTENDANCE_EXECUTE_EXAMPLE, { ...review, reviewerId: "attendance executor" }), /independent/);
  assert.match(refusal(ATTENDANCE_EXECUTE_EXAMPLE, { ...review, reviewerId: " " }), /reviewer/);
});

test("required descriptor fields reuse the manifest's structural rules", () => {
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, inputs: [] }), /inputs/);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, bk04Interaction: "" }), /BK04/);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, actionGatewayInteraction: "" }), /action gateway/);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, retrySemantics: { retry: "x", idempotency: "" } }), /idempotency/);
  const [first] = ATTENDANCE_EXECUTE_EXAMPLE.stages;
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, stages: [{ ...first!, dependsOn: [first!.stageId] }] }), /cyclic/);
});

test("admission is versioned and idempotent", () => {
  const first = admitted(ATTENDANCE_EXECUTE_EXAMPLE);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, manifestVersion: "v1" }), /semantic version/);
  // Re-submitting the identical version returns the same admission record.
  assert.equal(admitted(ATTENDANCE_EXECUTE_EXAMPLE, [first]), first);
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, inputs: ["changed"] }, review, [first]), /already admitted with different content/);
  const second = admitted({ ...ATTENDANCE_EXECUTE_EXAMPLE, manifestVersion: "1.1.0" }, [first]);
  assert.equal(second.admissionKey, "attendance-execute@1.1.0");
  assert.match(refusal({ ...ATTENDANCE_EXECUTE_EXAMPLE, manifestVersion: "1.0.1" }, review, [first, second]), /must exceed 1.1.0/);
});
