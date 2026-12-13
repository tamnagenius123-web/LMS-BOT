import assert from "node:assert/strict";
import test from "node:test";
import type { DraftClaim, DraftPin, DraftSnapshot } from "../packages/contracts/src/humanized-draft.js";
import type { SpeechStyleProfile } from "../packages/contracts/src/speech-style-profile.js";
import { humanizeDraft, reviewHumanizedDraft } from "../packages/core/src/humanizer.js";

const pin = (artifactId: string, contentHash: string): DraftPin =>
  ({ ref: { tenantId: "tenant-a", artifactId, revisionId: "r1" }, contentHash });
const claim: DraftClaim = {
  id: "deadline", kind: "fact", proposition: "the window includes Friday",
  polarity: "affirmed", certainty: "qualified", qualifications: ["tentative"],
  protectedValues: ["2026-12-04"], attribution: "notice", citations: [],
};
const source: DraftSnapshot = { draft: pin("draft", "input-hash"), publication: null, claims: [claim] };
const profile: SpeechStyleProfile = {
  tenantId: "tenant-a", profileId: "style-1", revision: "rev-9",
  features: [{ featureId: "ending", examples: ["입니다"] }],
  status: "published", approvedByUserId: "user-1", approvedRevision: "rev-9",
};

test("a published profile produces a new revision and leaves the source draft in place", () => {
  const before = structuredClone(source);
  const reviewed = humanizeDraft(source, profile);
  assert.equal(reviewed.review.status, "pending");
  assert.equal(reviewed.draft.transformVersion, "hz02-v1");
  assert.equal(reviewed.draft.styleProfile?.ref.revisionId, "rev-9");
  assert.notEqual(reviewed.draft.output.contentHash, source.draft.contentHash);
  assert.equal(reviewed.report.status, "preserved");
  assert.deepEqual(source, before);
});

test("a proposed profile is refused, and a review can be accepted or rejected once", () => {
  assert.throws(() => humanizeDraft(source, { ...profile, status: "proposed", approvedByUserId: null, approvedRevision: null }), /approved/);
  const reviewed = humanizeDraft(source, profile);
  const accepted = reviewHumanizedDraft(reviewed, "accepted", "user-1");
  assert.equal(accepted.review.status, "accepted");
  if (accepted.review.status === "accepted") assert.equal(accepted.review.output.contentHash, reviewed.draft.output.contentHash);
  assert.throws(() => reviewHumanizedDraft(accepted, "rejected", "user-1"), /already reviewed/);
  assert.equal(reviewHumanizedDraft(reviewed, "rejected", "user-1").review.status, "rejected");
});
