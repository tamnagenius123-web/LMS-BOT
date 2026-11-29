import assert from "node:assert/strict";
import test from "node:test";
import type { DraftClaim, DraftPin, DraftSnapshot } from "../packages/contracts/src/humanized-draft.js";
import type { SpeechStyleProfile } from "../packages/contracts/src/speech-style-profile.js";
import { consumeHumanizerStage } from "../packages/core/src/humanizer-stage.js";

const pin = (artifactId: string, contentHash: string): DraftPin =>
  ({ ref: { tenantId: "tenant-a", artifactId, revisionId: "r1" }, contentHash });
const claim: DraftClaim = {
  id: "point", kind: "fact", proposition: "the draft stays",
  polarity: "affirmed", certainty: "asserted", qualifications: [],
  protectedValues: [], attribution: null, citations: [],
};
const source: DraftSnapshot = { draft: pin("draft", "input-hash"), publication: null, claims: [claim] };
const profile: SpeechStyleProfile = {
  tenantId: "tenant-a", profileId: "style-1", revision: "rev-9",
  features: [{ featureId: "ending", examples: ["입니다"] }],
  status: "published", approvedByUserId: "user-1", approvedRevision: "rev-9",
};

test("study-page and professor-email drafts stay the generator output", () => {
  const study = { body: "생성된 학습 페이지" };
  const email = { subject: "질문", body: "교수님께" };
  const studyStage = consumeHumanizerStage("study-page", study, source, profile);
  const emailStage = consumeHumanizerStage("professor-email", email, source, profile);
  assert.equal(studyStage.generated, study);
  assert.equal(emailStage.generated, email);
  assert.equal(studyStage.humanized.review.status, "pending");
  assert.notEqual(studyStage.humanized.draft.output.contentHash, source.draft.contentHash);
  assert.equal(emailStage.humanized.draft.output.contentHash, studyStage.humanized.draft.output.contentHash);
});
