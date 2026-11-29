import assert from "node:assert/strict";
import test from "node:test";
import {
  browserTaskSchema, browserObservationSchema, browserStepReceiptSchema, resolveBrowserChoice, parseBrowserResult,
  takeoverLeaseSchema, type BrowserObservation, type BrowserCandidate, type BrowserTask,
} from "../packages/contracts/src/browser.js";
import { runtimeSliceSchema } from "../packages/contracts/src/runtime.js";

const scope = { tenantId: "local-student", userId: "student", taskId: "r1/child", service: "canvas" as const };
const task: BrowserTask = {
  ...scope, parentRunId: "r1", courseKey: "CS/A", goal: "read-source", sourcePlanRef: "plan1",
  expectedResultSchema: "RawItem", profile: { profileId: "p1", service: "canvas", authRevision: null,
    credentialFingerprint: "fixture-fingerprint" }, overlayVersion: "baseline", maxActions: 24,
  maxDecisionCalls: 12, deadline: "2026-12-01T12:00:00Z",
};
const cursor = { ...scope, browserInstanceId: "b1", controlEpoch: 1, pageId: "p1", frameId: "f1",
  documentId: "d1", observationId: "o1" };
const observation: BrowserObservation = { ...cursor, observedAt: "2026-12-01T11:59:00Z",
  sanitizedUrl: "https://fixture.example", semanticText: "공지 본문", omittedContent: false,
  refs: ["r4"], screenshotRef: null };
const candidate: BrowserCandidate = { ...cursor, choiceId: "read-notice", description: "공지 읽기",
  operation: "read-body", targetRef: "r4", compiledRecipeId: "canvas-notice", postconditionId: "body-present" };
const choice = { choiceId: "read-notice" };
const roundTrip = (obj: unknown): unknown => JSON.parse(JSON.stringify(obj));

test("admitted task, sanitized observation, choice and postcondition receipt cross JSON unchanged", () => {
  assert.deepEqual(browserTaskSchema.parse(roundTrip(task)), task);
  assert.deepEqual(browserObservationSchema.parse(roundTrip(observation)), observation);
  assert.deepEqual(resolveBrowserChoice(task, observation, [candidate], roundTrip(choice)), candidate);
  const receipt = { ...scope, stepId: "s1", observationId: "o1", choiceId: "read-notice", auditId: "a1",
    outcome: "verified", postObservationId: "o2", evidenceRefs: ["notice/v1"], modelReceiptRef: null };
  assert.deepEqual(browserStepReceiptSchema.parse(roundTrip(receipt)), receipt);
  assert.equal(browserStepReceiptSchema.safeParse({ ...receipt, postObservationId: null }).success, false);
});

test("a newer observation or a foreign scope invalidates an already offered choice", () => {
  for (const field of ["tenantId", "userId", "taskId", "service", "browserInstanceId", "pageId",
    "frameId", "documentId", "observationId", "controlEpoch"] as const) {
    const changed = { ...observation, [field]: field === "controlEpoch" ? 2 : field === "service" ? "lms" : "new" };
    assert.throws(() => resolveBrowserChoice(task, changed, [candidate], choice), field);
  }
  assert.throws(() => resolveBrowserChoice(task, { ...observation, refs: [] }, [candidate], choice));
  assert.throws(() => resolveBrowserChoice(task, observation, [candidate, candidate], choice));
});

test("the model can select only a registered read choice and cannot add commands or credential fields", () => {
  for (const invalid of [{ choiceId: "unlisted" }, { ...choice, url: "https://fixture.example" },
    { ...choice, operation: "read-body" }, { ...choice, cookie: "synthetic" }])
    assert.throws(() => resolveBrowserChoice(task, observation, [candidate], invalid));
  assert.throws(() => resolveBrowserChoice(task, observation, [{ ...candidate, operation: "evaluate" }], choice));
  assert.equal(browserTaskSchema.safeParse({ ...task, profile: { ...task.profile, password: "fake" } }).success, false);
  assert.equal(browserTaskSchema.safeParse({ ...task, profile: { ...task.profile, service: "lms" } }).success, false);
  assert.equal(browserObservationSchema.safeParse({ ...observation, semanticText: "ok", cookie: "fake" }).success, false);
  assert.equal(browserObservationSchema.safeParse({ ...observation, sanitizedUrl: "https://fixture.example/?code=test" }).success, false);
});

test("takeover and runtime leases carry scope, expiry and bounded operation budgets", () => {
  const lease = { ...scope, browserInstanceId: "b1", controlEpoch: 2, requestId: "r1", leaseId: "l1",
    expiresAt: "2026-12-01T12:00:00Z" };
  assert.deepEqual(takeoverLeaseSchema.parse(roundTrip(lease)), lease);
  const slice = { ...scope, attemptId: "a1", leaseId: "l1", checkpointRef: null,
    deadline: "2026-12-01T12:00:00Z", remainingActions: 5, remainingDecisionCalls: 2 };
  assert.deepEqual(runtimeSliceSchema.parse(roundTrip(slice)), slice);
  assert.equal(runtimeSliceSchema.safeParse({ ...slice, remainingActions: 25 }).success, false);
  assert.equal(runtimeSliceSchema.safeParse({ ...slice, shell: "false" }).success, false);
});

test("a completed child task requires a verified receipt and result for the admitted scope", () => {
  const receipt = { ...scope, stepId: "step", observationId: "o1", choiceId: "read", auditId: "a1",
    outcome: "verified", postObservationId: "o2", evidenceRefs: ["original-1"], modelReceiptRef: null };
  const result = { tenantId: task.tenantId, artifactId: "body", revisionId: "v1" };
  const completed = { taskId: task.taskId, phase: "completed", receipt, result };
  assert.deepEqual(parseBrowserResult(task, roundTrip(completed)), completed);
  for (const outcome of ["refused", "unknown", "not_satisfied"])
    assert.throws(() => parseBrowserResult(task, { ...completed, receipt: { ...receipt, outcome } }));
  assert.throws(() => parseBrowserResult(task, { ...completed, result: { ...result, tenantId: "alien" } }));
  for (const field of ["taskId", "tenantId", "userId", "service"])
    assert.throws(() => parseBrowserResult(task, { ...completed, receipt: { ...receipt, [field]: "other" } }));
  assert.throws(() => parseBrowserResult(task, { taskId: "other", phase: "waiting_budget", reason: "cap" }));
});
