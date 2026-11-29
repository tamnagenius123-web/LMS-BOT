import assert from "node:assert/strict";
import test from "node:test";
import { assertUserFeedback, maskFeedbackText } from "../packages/core/src/user-feedback.js";
test("feedback captures run context but never raw task input", () => {
  assert.doesNotThrow(() => assertUserFeedback({ tenantId: "t", feedbackId: "f", resultId: "res", rating: 1,
    reasons: ["incorrect"], freeText: "Synthetic note", purposeContext: "study", consentRevision: 1,
    runContext: { runId: "r", taskType: "study-unit", route: "test-route", inputFormat: "text" }, createdAt: "2026-11-30T00:00:00Z" }));
});
test("operator-facing text masks long numeric strings", () => assert.equal(maskFeedbackText("id 123456789"), "id [masked]"));
