import assert from "node:assert/strict";
import test from "node:test";
import { MODEL_CATALOG, type ModelCatalogEntry } from "../packages/contracts/src/model-routing.js";
import { MODEL_PROFILES, expectedCostUsd, profileOf, qualifiesFor } from "../packages/contracts/src/model-profile.js";

// MR01 — task-specific model profiles derived from the BK10 catalog (the sole catalog).
const aa = (variant: string, intelligenceIndex = 50) => ({ intelligenceIndex, variant, sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2026-11-30" });
const entry = (over: Partial<ModelCatalogEntry>): ModelCatalogEntry => ({ route: "openai-api-key", modelId: "m", priced: true,
  inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 8, priceBasis: { kind: "unmeasured" }, aa: aa("M (High)"), ...over });

test("a profile carries benchmark identity bound to its effort variant, capability, modality, tier and cost profile", () => {
  const p = profileOf(entry({ modelId: "gpt-x-flash", aa: aa("GPT X Flash (High)", 41) }));
  assert.deepEqual(p.benchmarks, [{ suite: "aa-intelligence-index", score: 41, variant: "GPT X Flash (High)", level: "high",
    sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2026-11-30" }]);
  assert.deepEqual(p.reasoningControl, { kind: "effort-enum", parameter: "reasoning.effort", supported: ["low", "medium", "high"] });
  assert.deepEqual([p.modality, p.tier, p.routable], ["text", "flash", true]);
  assert.deepEqual(p.cost, { inputUsdPerMillion: 2, outputUsdPerMillion: 8 });
  assert.equal(profileOf(entry({ route: "anthropic-api-key" })).reasoningControl, null, "no generation adapter has landed");
});

test("modality is never guessed: without AA evidence an entry is unclassified and not routable", () => {
  const p = profileOf(entry({ modelId: "gpt-image-9", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null, aa: null }));
  assert.deepEqual([p.modality, p.routable, p.cost, p.benchmarks], ["unclassified", false, null, []]);
  const image = MODEL_PROFILES.filter(m => /image/.test(m.modelId));
  assert.ok(image.length > 0);
  assert.ok(image.every(m => m.modality === "unclassified" && !m.routable));
  assert.equal(MODEL_PROFILES.length, MODEL_CATALOG.length);
});

test("expected cost follows the task's token profile, not a price sum", () => {
  const p = profileOf(entry({}));
  assert.equal(expectedCostUsd(p, { inputTokens: 100_000, outputTokens: 1_000 }), 0.208);
  assert.equal(expectedCostUsd(p, { inputTokens: 1_000, outputTokens: 100_000 }), 0.802);
  assert.equal(expectedCostUsd(profileOf(entry({ priced: false, inputPriceUsdPerMillion: null })), { inputTokens: 1, outputTokens: 1 }), null);
});

test("a task requirement is met only by evidence from its suite, at its effort level, above its bar", () => {
  const p = profileOf(entry({ aa: aa("M (Medium)", 48) }));
  assert.deepEqual(qualifiesFor(p, { suite: "aa-intelligence-index", level: "medium", minScore: 45 }), { qualified: true, evidence: p.benchmarks[0] });
  assert.deepEqual(qualifiesFor(p, { suite: "aa-intelligence-index", level: "high", minScore: 45 }),
    { qualified: false, reason: "no aa-intelligence-index evidence measured at high" });
  assert.deepEqual(qualifiesFor(p, { suite: "aa-intelligence-index", level: "medium", minScore: 50 }),
    { qualified: false, reason: "aa-intelligence-index 48 at medium is below 50" });
  assert.deepEqual(qualifiesFor(p, { suite: "coding", level: "medium", minScore: 1 }),
    { qualified: false, reason: "no coding evidence measured at medium" });
  assert.equal(qualifiesFor(profileOf(entry({ aa: aa("M") })), { suite: "aa-intelligence-index", level: "max", minScore: 1 }).qualified, false,
    "an unsuffixed AA entry states no variant");
});
