import assert from "node:assert/strict";
import test from "node:test";
import { maskFeedbackText, redactSecrets } from "../packages/core/src/user-feedback.js";

test("operator-facing text masks long numeric strings", () => assert.equal(maskFeedbackText("id 123456789"), "id [masked]"));
test("pasted cookies, bearer tokens and API keys are redacted before storage", () => {
  assert.equal(redactSecrets("c __Host-lms-session=abc123; ok"), "c [redacted]; ok");
  assert.equal(redactSecrets("Authorization: Bearer abc.def.ghi-123"), "Authorization: [redacted]");
  assert.equal(redactSecrets("key sk-abcdefghijklmnop1234 end"), "key [redacted] end");
  assert.equal(redactSecrets("짧은 문장 그대로"), "짧은 문장 그대로");
});
