import assert from "node:assert/strict";
import test from "node:test";

import {
  IMAGE_QUALITY_DIMENSIONS,
  assignImageModel,
  catalogImageProfile,
  imageExposureBound,
  type ImageBillingProfile,
  type ImageExposureRequest,
  type ImageQualityEvidence,
} from "../packages/contracts/src/image-billing.js";
import { MODEL_CATALOG } from "../packages/contracts/src/model-routing.js";

// Synthetic fixtures only: no provider is called and no real price is claimed.
const sunburst = MODEL_CATALOG.find(entry => entry.modelId === "gpt-image-2.5-sunburst")!;

const priced: ImageBillingProfile = {
  modelId: "synthetic-image-a", providerRoute: "ssu-baze", catalogRevision: "fixture-revision",
  billingUnit: "image", qualityDimension: ["standard", "high"], resolutionDimension: { maxWidth: 2048, maxHeight: 2048 },
  referenceImageBilling: { kind: "per-image", unitPrice: 0.01 }, unitPrice: 0.05, currency: "USD",
  pricingSource: { kind: "measured", ref: "fixture:measurement-1" }, maximumRequestExposure: 0.5,
  settlementField: "usage.images", observedAt: "2026-12-13T00:00:00Z", profileRevision: "p1", status: "priced",
};

const request: ImageExposureRequest = {
  modelId: "synthetic-image-a", route: "ssu-baze", outputCount: 2, width: 1024, height: 1024,
  qualityTier: "high", referenceImageCount: 1,
};

function quality(modelId: string, score = 0.9): ImageQualityEvidence {
  return {
    modelId, suite: "image-eval", observedAt: "2026-12-13T00:00:00Z", sourceRef: "fixture:eval-1",
    scores: Object.fromEntries(IMAGE_QUALITY_DIMENSIONS.map(dimension => [dimension, score])),
  };
}

const requirement = { minScore: 0.7, dimensions: ["prompt-adherence", "composition", "target-usability"] as const };

test("a priced profile bounds the request in image-native units", () => {
  assert.deepEqual(imageExposureBound(priced, request), { status: "admitted", boundUSD: 0.11, profileRevision: "p1" });
  const perMegapixel: ImageBillingProfile = { ...priced, billingUnit: "megapixel", unitPrice: 0.02, referenceImageBilling: { kind: "not-billed" } };
  assert.deepEqual(imageExposureBound(perMegapixel, { ...request, width: 1000, height: 500 }),
    { status: "admitted", boundUSD: 0.02, profileRevision: "p1" });
});

test("exposure that cannot be bounded is refused", () => {
  const refused = (profile: ImageBillingProfile, req: ImageExposureRequest = request) => {
    const result = imageExposureBound(profile, req);
    assert.equal(result.status, "refused");
    return result.status === "refused" ? result.reason : "";
  };
  assert.match(refused({ ...priced, status: "unpriced", unitPrice: null }), /unpriced/);
  assert.match(refused({ ...priced, maximumRequestExposure: null }), /maximum request exposure/);
  assert.match(refused({ ...priced, resolutionDimension: null }), /resolution/);
  assert.match(refused(priced, { ...request, width: 4096 }), /resolution/);
  assert.match(refused(priced, { ...request, qualityTier: "ultra" }), /quality tier/);
  assert.match(refused({ ...priced, referenceImageBilling: { kind: "unknown" } }), /reference/);
  assert.match(refused(priced, { ...request, outputCount: 10 }), /exceeds the maximum request exposure/);
  assert.match(refused({ ...priced, settlementField: null }), /settlement field/);
  assert.match(refused({ ...priced, pricingSource: { kind: "none" } }), /pricing source/);
  assert.match(refused(priced, { ...request, modelId: "other" }), /profile is for/);
  assert.match(refused(priced, { ...request, outputCount: 0 }), /output count/);
});

test("a verified zero price needs a measurement and still reserves the profile cap", () => {
  const zero: ImageBillingProfile = { ...priced, status: "verified-zero", unitPrice: 0, referenceImageBilling: { kind: "not-billed" } };
  assert.deepEqual(imageExposureBound(zero, request), { status: "admitted", boundUSD: 0.5, profileRevision: "p1" });
  const claimed = imageExposureBound({ ...zero, pricingSource: { kind: "provider-card", ref: "card" } }, request);
  assert.equal(claimed.status, "refused");
});

test("the catalog's unpriced gpt-image-2.5-sunburst never gets an image price from text tokens", () => {
  const profile = catalogImageProfile(sunburst, "2026-12-13T00:00:00Z");
  assert.equal(profile.status, "unpriced");
  assert.equal(profile.unitPrice, null);
  assert.equal(profile.maximumRequestExposure, null);
  assert.equal(profile.catalogRevision, sunburst.priceBasis.kind === "baze-model-card" ? sunburst.priceBasis.catalogRevision : "");
  // Even a token-priced catalog entry yields no image price.
  const tokenPriced = MODEL_CATALOG.find(entry => entry.priced)!;
  assert.equal(catalogImageProfile(tokenPriced, "2026-12-13T00:00:00Z").status, "unpriced");
});

test("automatic paid assignment leaves unpriced image models unassigned, even when owner-pinned", () => {
  const sunburstProfile = catalogImageProfile(sunburst, "2026-12-13T00:00:00Z");
  const sunburstRequest = { ...request, modelId: sunburst.modelId };
  const alone = assignImageModel(sunburstRequest, [{ profile: sunburstProfile, quality: quality(sunburst.modelId) }], requirement);
  assert.equal(alone.status, "unassigned");
  assert.match(alone.rejections[0]!.reason, /unpriced/);

  const both = [
    { profile: sunburstProfile, quality: quality(sunburst.modelId) },
    { profile: priced, quality: quality(priced.modelId) },
  ];
  const assigned = assignImageModel(request, both, requirement);
  assert.equal(assigned.status, "assigned");
  assert.equal(assigned.status === "assigned" && assigned.modelId, "synthetic-image-a");

  const pinned = assignImageModel(request, both, { ...requirement, ownerPinnedModelId: sunburst.modelId });
  assert.equal(pinned.status, "unassigned");
  assert.match(pinned.rejections.map(r => r.reason).join(), /unpriced/);
});

test("image quality is ranked by the image evaluation suite, never a text index", () => {
  const textIndex = { ...quality(priced.modelId), suite: "aa-intelligence-index" } as unknown as ImageQualityEvidence;
  assert.match(assignImageModel(request, [{ profile: priced, quality: textIndex }], requirement).rejections[0]!.reason, /image evaluation/);
  assert.match(assignImageModel(request, [{ profile: priced, quality: null }], requirement).rejections[0]!.reason, /image evaluation/);
  assert.match(assignImageModel(request, [{ profile: priced, quality: quality(priced.modelId, 0.5) }], requirement).rejections[0]!.reason, /below/);
  const missing = { ...quality(priced.modelId), scores: { "prompt-adherence": 0.9 } };
  assert.match(assignImageModel(request, [{ profile: priced, quality: missing }], requirement).rejections[0]!.reason, /composition/);
});
