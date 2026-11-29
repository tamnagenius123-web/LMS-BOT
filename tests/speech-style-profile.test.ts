import assert from "node:assert/strict";
import test from "node:test";
import { assertPublishableProfile } from "../packages/core/src/speech-style-profile.js";
test("proposed profile requires examples and no prior approval", () => {
  assert.doesNotThrow(() => assertPublishableProfile({ tenantId: "t", profileId: "p", revision: "r1",
    features: [{ featureId: "f1", examples: ["synthetic phrase"] }], status: "proposed", approvedByUserId: null, approvedRevision: null }));
});
test("empty examples and pre-published state are refused", () => {
  assert.throws(() => assertPublishableProfile({ tenantId: "t", profileId: "p", revision: "r1",
    features: [{ featureId: "f1", examples: [] }], status: "proposed", approvedByUserId: null, approvedRevision: null }), /examples/);
});
