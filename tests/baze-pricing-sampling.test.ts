import assert from "node:assert/strict";
import test from "node:test";
import {
  BAZE_CATALOG_URL, BazePricingError, fetchBazePricingSnapshot, sampleBazeModelCards,
} from "../packages/providers/src/baze-pricing.js";

// BK09.1: BAZE model-card pricing sampling. Fixture catalog only — the
// gateway's measured rule (BAZE_GATEWAY_EVIDENCE.md) is USD list price
// per 1M tokens from GET /v1/gateway/models/; no conversion formula is
// applied here and the rejected workshop formula appears nowhere.
const catalog = {
  object: "list",
  data: [
    { id: "fixture-model-b", object: "model", pricing: { currency: "USD", per_tokens: 1_000_000, input: 2, output: 10 } },
    { id: "fixture-model-a", object: "model", pricing: { currency: "USD", per_tokens: 1_000_000, input: 0, output: 0 } },
    { id: "fixture-model-unpriced", object: "model" },
  ],
};
const AT = "2026-11-29T23:29:00+09:00";

test("samples are sorted by model id with USD per-million prices preserved verbatim", () => {
  const snap = sampleBazeModelCards(catalog, AT);
  assert.equal(snap.source, "GET /v1/gateway/models/");
  assert.equal(snap.sampledAt, AT);
  assert.equal(snap.sampleCount, 3);
  assert.equal(snap.pricedCount, 2);
  assert.deepEqual(snap.samples.map(s => s.modelId),
    ["fixture-model-a", "fixture-model-b", "fixture-model-unpriced"]);
  const b = snap.samples[1]!;
  assert.equal(b.priced, true);
  assert.equal(b.inputPriceUsdPerMillion, 2);
  assert.equal(b.outputPriceUsdPerMillion, 10);
  const free = snap.samples[0]!;
  assert.equal(free.priced, true); // a zero USD price is a priced free model, not a missing price
  assert.equal(free.inputPriceUsdPerMillion, 0);
  const unpriced = snap.samples[2]!;
  assert.equal(unpriced.priced, false);
  assert.equal(unpriced.inputPriceUsdPerMillion, null);
  assert.equal(unpriced.outputPriceUsdPerMillion, null);
});

test("measured rule constants are recorded as profile inputs; no local conversion is claimed", () => {
  const snap = sampleBazeModelCards(catalog, AT);
  assert.deepEqual(snap.measuredRule, {
    priceBasis: "usd-list-price", fxConversion: "daily-updated",
    deductionPrecisionDecimals: 4, minimumCharge: 0,
    rateLimitRequests: 120, rateLimitWindowSeconds: 60,
  });
});

test("catalog revision is a stable sha256: key order does not matter, a price change does", () => {
  const reordered = {
    data: catalog.data.map(m => Object.fromEntries(Object.entries(m).reverse())),
    object: "list",
  };
  const a = sampleBazeModelCards(catalog, AT);
  const b = sampleBazeModelCards(reordered, AT);
  assert.match(a.catalogRevision, /^[0-9a-f]{64}$/);
  assert.equal(a.catalogRevision, b.catalogRevision);
  const changed = structuredClone(catalog);
  changed.data[0]!.pricing!.input = 3;
  assert.notEqual(a.catalogRevision, sampleBazeModelCards(changed, AT).catalogRevision);
});

test("malformed catalogs are refused, never partially sampled", () => {
  for (const bad of [null, {}, { data: "x" }, { data: [{ pricing: {} }] }, { data: [{ id: "x" }, { id: "x" }] }]) {
    assert.throws(() => sampleBazeModelCards(bad, AT),
      (e: unknown) => e instanceof BazePricingError && e.code === "catalog_shape");
  }
});

test("fetch wrapper reads the documented catalog URL once and refuses non-200 without echoing the secret", async () => {
  const secret = "fixture-secret-not-a-key";
  let seenUrl = ""; let seenAuth = "";
  const http = (async (url: string, init?: { headers?: Record<string, string> }) => {
    seenUrl = url; seenAuth = init?.headers?.authorization ?? "";
    return { status: 200, json: async () => catalog };
  }) as unknown as typeof fetch;
  const snap = await fetchBazePricingSnapshot(http, secret, AT);
  assert.equal(seenUrl, BAZE_CATALOG_URL);
  assert.equal(seenAuth, `Bearer ${secret}`);
  assert.equal(snap.sampleCount, 3);

  const failing = (async () => ({ status: 503, json: async () => ({}) })) as unknown as typeof fetch;
  await assert.rejects(fetchBazePricingSnapshot(failing, secret, AT),
    (e: unknown) => e instanceof BazePricingError && e.code === "catalog_http"
      && !e.message.includes(secret));
});
