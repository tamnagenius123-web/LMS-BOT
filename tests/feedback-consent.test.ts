import assert from "node:assert/strict";
import test from "node:test";
import { feedbackEligibility } from "../packages/core/src/feedback-consent.js";
const consent = { tenantId: "t", userId: "u", revision: 1, learningAllowed: true, grantedAt: "2026-01-01", revokedAt: null, retentionUntil: null };
const event = { tenantId: "t", eventId: "e", revision: "r1" };
test("deleted feedback is no longer eligible for learning", () => {
  assert.deepEqual(feedbackEligibility(consent, event, { tenantId: "t", userId: "u", generation: 2, deletedEventRefs: [event], committedAt: "2026-01-02" }, "2026-01-03"),
    { eligible: false, reason: "deleted" });
});
test("old event cannot replay after opt-out", () => {
  assert.deepEqual(feedbackEligibility({ ...consent, learningAllowed: false }, event, null, "2026-01-03"),
    { eligible: false, reason: "revoked" });
});
