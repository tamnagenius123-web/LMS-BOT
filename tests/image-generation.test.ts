import assert from "node:assert/strict";
import test from "node:test";
import { BAZE_IMAGE_MODEL, type ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { catalogImageProfile, type ImageBillingProfile } from "../packages/contracts/src/image-billing.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import { MODEL_CATALOG } from "../packages/contracts/src/model-routing.js";
import { generateImage, type ImageGenerationRequest } from "../packages/providers/src/image-generation.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const request: ImageGenerationRequest = {
  tenantId: "tenant-a", taskId: "task-1", promptRevision: "prompt-1", sourceHashes: [],
  width: 1024, height: 1024, outputCount: 1, modelId: BAZE_IMAGE_MODEL, route: "ssu-baze",
  artifactUse: "slide-illustration", authorizedByUserId: "user-1",
};

const connection: ProviderConnection = {
  connectionId: "c-baze", tenantId: "tenant-a", userId: "user-1", provider: "ssu-baze",
  credentialKind: "api-key", secretRef: "vault-ref:fixture", credentialVersion: 1,
  status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1,
};

// Synthetic measured profile: a test fixture, not a claim about the real BAZE price.
const profile: ImageBillingProfile = {
  modelId: BAZE_IMAGE_MODEL, providerRoute: "ssu-baze", catalogRevision: "fixture-revision",
  billingUnit: "image", qualityDimension: null, resolutionDimension: { maxWidth: 2048, maxHeight: 2048 },
  referenceImageBilling: { kind: "not-billed" }, unitPrice: 0.1, currency: "USD",
  pricingSource: { kind: "measured", ref: "fixture:measurement" }, maximumRequestExposure: 0.5,
  settlementField: "usage.images", observedAt: "2026-12-13T00:00:00Z", profileRevision: "fixture-1", status: "priced",
};

function counter() {
  return new SqlitePaidCounter(nodeSqlitePort().sql, "tenant-a", () => "2026-11-30", {
    capUSD: 5, now: () => 1_000, subBudgetsUSD: { image: 5 },
  });
}

test("a BAZE image settles from its image receipt and keeps the daily ceiling", async () => {
  const meter = counter();
  const result = await generateImage(request, connection, {
    async generate() {
      return { outputHashes: ["hash-1"], promptHash: "prompt-hash", billing: { accountedUSD: 0.04, nativeAmount: 1, nativeUnit: "image" } };
    },
  }, meter, profile);
  assert.deepEqual(result.outputHashes, ["hash-1"]);
  assert.equal(meter.receipts()[0]?.status, "settled");
  assert.equal(meter.receipts()[0]?.accountedUSD, 0.04);
  assert.equal(meter.receipts()[0]?.nativeUnit, "image");
  assert.equal(meter.routeUsage("2026-11-30").image, 0.04);
});

test("a token price, a forbidden diagram, and a non-BAZE connection are refused", async () => {
  const meter = counter();
  await assert.rejects(() => generateImage(request, connection, {
    async generate() {
      return { outputHashes: ["hash-1"], promptHash: "prompt-hash", billing: { accountedUSD: 0.04, nativeAmount: 1000, nativeUnit: "output-token" } };
    },
  }, meter, profile), /text-token/);
  assert.equal(meter.receipts()[0]?.status, "unknown");
  await assert.rejects(() => generateImage({ ...request, artifactUse: "math-notation" }, connection, {
    async generate() { throw new Error("unused"); },
  }, counter(), profile), /not generated as an image/);
  await assert.rejects(() => generateImage(request, { ...connection, provider: "openai" }, {
    async generate() { throw new Error("unused"); },
  }, counter(), profile), /BAZE image route/);
});

test("BK04 refuses an image request whose exposure cannot be bounded, before any reservation or call", async () => {
  const sunburst = MODEL_CATALOG.find(entry => entry.modelId === BAZE_IMAGE_MODEL)!;
  const port = { async generate(): Promise<never> { throw new Error("must not dispatch"); } };
  for (const unbounded of [
    catalogImageProfile(sunburst, "2026-12-13T00:00:00Z"),
    { ...profile, maximumRequestExposure: null },
    { ...profile, resolutionDimension: { maxWidth: 512, maxHeight: 512 } },
  ]) {
    const meter = counter();
    await assert.rejects(() => generateImage(request, connection, port, meter, unbounded),
      (error: unknown) => error instanceof ModelFault && error.code === "budget_wait" && /image admission refused/.test(error.message));
    assert.deepEqual(meter.receipts(), []);
  }
});

test("the reservation is the profile's bound and settlement must use the profile's billing unit", async () => {
  const meter = counter();
  await generateImage({ ...request, outputCount: 2 }, connection, {
    async generate() {
      return { outputHashes: ["h1", "h2"], promptHash: "p", billing: { accountedUSD: 0.1, nativeAmount: 2, nativeUnit: "image" } };
    },
  }, meter, profile);
  assert.equal(meter.receipts()[0]?.boundUSD, 0.2);
  await assert.rejects(() => generateImage(request, connection, {
    async generate() {
      return { outputHashes: ["h1"], promptHash: "p", billing: { accountedUSD: 0.01, nativeAmount: 1, nativeUnit: "megapixel" } };
    },
  }, counter(), profile), /billing unit/);
});
