import assert from "node:assert/strict";
import test from "node:test";
import { BAZE_IMAGE_MODEL, type ProviderConnection } from "../packages/contracts/src/provider-connection.js";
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
  }, meter, 0.1);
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
  }, meter, 0.1), /text-token/);
  assert.equal(meter.receipts()[0]?.status, "unknown");
  await assert.rejects(() => generateImage({ ...request, artifactUse: "math-notation" }, connection, {
    async generate() { throw new Error("unused"); },
  }, counter(), 0.1), /not generated as an image/);
  await assert.rejects(() => generateImage(request, { ...connection, provider: "openai" }, {
    async generate() { throw new Error("unused"); },
  }, counter(), 0.1), /BAZE image route/);
});
