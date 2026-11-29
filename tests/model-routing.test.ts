import assert from "node:assert/strict";
import test from "node:test";
import {
  BAZE_CATALOG_REVISION, CHAT_SESSION_DEFAULTS, MODEL_CATALOG, TIER_BARS,
  WORKER_TASK_PROFILES, assignForWorkerTask, assignModel, costKeyUsdPerMillion,
  resolveChatDefault, type ModelCatalogEntry,
} from "../packages/contracts/src/model-routing.js";
import { PINNED_DECIDER_MODEL } from "../packages/contracts/src/provider-connection.js";

// BK10: model-routing registry. The catalog is data retrieved
// 2026-11-30 (BAZE sampler snapshot + AA model pages); the policy is
// pure. No live call is made or needed by any test here.

test("catalog shape: 145 BAZE entries at the sampled revision, 69 priced", () => {
  const baze = MODEL_CATALOG.filter(e => e.route === "ssu-baze");
  assert.equal(baze.length, 145);
  assert.equal(baze.filter(e => e.priced).length, 69);
  for (const e of baze) {
    assert.equal(e.priceBasis.kind, "baze-model-card");
    if (e.priceBasis.kind === "baze-model-card")
      assert.equal(e.priceBasis.catalogRevision, BAZE_CATALOG_REVISION);
    assert.equal(e.priced, e.inputPriceUsdPerMillion !== null && e.outputPriceUsdPerMillion !== null);
  }
});

test("catalog spot prices match the sampled cards verbatim", () => {
  const byId = new Map(MODEL_CATALOG.map(e => [`${e.route}:${e.modelId}`, e]));
  const terra = byId.get("ssu-baze:gpt-6.1-terra")!;
  assert.equal(terra.inputPriceUsdPerMillion, 1);
  assert.equal(terra.outputPriceUsdPerMillion, 5);
  assert.equal(terra.aa?.intelligenceIndex, 51.39);
  const astra = byId.get("ssu-baze:gpt-6.2-astra")!;
  assert.equal(astra.inputPriceUsdPerMillion, 8);
  assert.equal(astra.outputPriceUsdPerMillion, 40);
  const luna = byId.get("ssu-baze:gpt-6-luna")!;
  assert.equal(luna.inputPriceUsdPerMillion, 0.1);
  assert.equal(luna.outputPriceUsdPerMillion, 0.5);
});

test("unpriced BAZE cards are catalogued but carry no prices", () => {
  const unpriced = MODEL_CATALOG.filter(e => e.route === "ssu-baze" && !e.priced);
  assert.equal(unpriced.length, 76);
  for (const e of unpriced) assert.equal(costKeyUsdPerMillion(e), null);
});

test("direct routes are registered with AA-published prices", () => {
  const routes = new Set(MODEL_CATALOG.map(e => e.route));
  assert.ok(routes.has("openai-api-key") && routes.has("anthropic-api-key") && routes.has("openrouter"));
  const sol = MODEL_CATALOG.find(e => e.route === "openai-api-key" && e.modelId === "gpt-6.2-sol")!;
  assert.equal(sol.inputPriceUsdPerMillion, 2);
  assert.equal(sol.outputPriceUsdPerMillion, 10);
  assert.equal(sol.aa?.intelligenceIndex, 57.26);
});

test("the Decider pin is not a catalog entry and is never assigned", () => {
  for (const e of MODEL_CATALOG) assert.notEqual(e.modelId, PINNED_DECIDER_MODEL);
  for (const tier of ["low", "medium", "high"] as const) {
    const r = assignModel(MODEL_CATALOG, tier);
    assert.notEqual(r.status === "refused" ? null : r.assignment.modelId, PINNED_DECIDER_MODEL);
  }
});

test("owner chat defaults resolve exactly: Terra medium, Sonnet medium", () => {
  const openai = resolveChatDefault("openai-api-key")!;
  assert.equal(openai.modelId, "gpt-6.1-terra");
  assert.equal(openai.effort, "medium");
  assert.equal(openai.aaIntelligenceIndexAtEffort, 38.11);
  const anthropic = resolveChatDefault("anthropic-api-key")!;
  assert.equal(anthropic.modelId, "claude-sonnet-5-5");
  assert.equal(anthropic.effort, "medium");
  // AA measures Sonnet 5.5 at max effort (II 54.73); no medium-effort
  // measurement is recorded, so the at-effort field stays unmeasured
  // rather than borrowing the max-effort number.
  assert.equal(anthropic.aaIntelligenceIndexAtEffort, null);
  assert.equal(resolveChatDefault("ssu-baze"), null);
  assert.equal(CHAT_SESSION_DEFAULTS.length, 2);
});

test("automatic assignment on the real catalog picks the cheapest clearing model per tier", () => {
  const low = assignModel(MODEL_CATALOG, "low");
  assert.equal(low.status, "assigned");
  if (low.status === "assigned") {
    assert.equal(low.assignment.modelId, "claude-haiku-5-5");
    assert.equal(low.assignment.route, "ssu-baze");
    assert.equal(low.assignment.effort, "low");
    assert.ok(low.assignment.intelligenceIndex >= TIER_BARS.low);
  }
  const medium = assignModel(MODEL_CATALOG, "medium");
  assert.equal(medium.status, "assigned");
  if (medium.status === "assigned") {
    // Haiku 5.5 (cost key 0.6, II 36.54) clears the medium bar too and
    // is cheaper than every other clearing candidate.
    assert.equal(medium.assignment.modelId, "claude-haiku-5-5");
    assert.equal(medium.assignment.route, "ssu-baze");
    assert.equal(medium.assignment.effort, "medium");
  }
  const high = assignModel(MODEL_CATALOG, "high");
  assert.equal(high.status, "assigned");
  if (high.status === "assigned") {
    assert.equal(high.assignment.modelId, "gpt-6.1-terra");
    assert.equal(high.assignment.route, "ssu-baze");
    assert.equal(high.assignment.effort, "high");
  }
});

const entry = (over: Partial<ModelCatalogEntry>): ModelCatalogEntry => ({
  route: "ssu-baze", modelId: "fixture", priced: true,
  inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 1,
  priceBasis: { kind: "baze-model-card", catalogRevision: "fixture" },
  aa: { intelligenceIndex: 50, variant: "Fixture (Max)", sourceUrl: "https://example.invalid", retrievedAt: "2026-11-30" },
  ...over,
});

test("policy: a cheaper model below the bar never wins over a pricier clearing model", () => {
  const catalog = [
    entry({ modelId: "cheap-weak", inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.1,
      aa: { intelligenceIndex: 20, variant: "W", sourceUrl: "https://example.invalid", retrievedAt: "2026-11-30" } }),
    entry({ modelId: "pricy-strong", inputPriceUsdPerMillion: 3, outputPriceUsdPerMillion: 3 }),
  ];
  const r = assignModel(catalog, "high");
  assert.equal(r.status, "assigned");
  if (r.status === "assigned") assert.equal(r.assignment.modelId, "pricy-strong");
});

test("policy: among clearing models the cheapest wins; a price tie buys the stronger model", () => {
  const catalog = [
    entry({ modelId: "a-strong", inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 2,
      aa: { intelligenceIndex: 55, variant: "S", sourceUrl: "https://example.invalid", retrievedAt: "2026-11-30" } }),
    entry({ modelId: "b-weaker", inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 2,
      aa: { intelligenceIndex: 48, variant: "W", sourceUrl: "https://example.invalid", retrievedAt: "2026-11-30" } }),
    entry({ modelId: "c-cheaper", inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 2,
      aa: { intelligenceIndex: 46, variant: "C", sourceUrl: "https://example.invalid", retrievedAt: "2026-11-30" } }),
  ];
  const r = assignModel(catalog, "high");
  assert.equal(r.status, "assigned");
  if (r.status === "assigned") assert.equal(r.assignment.modelId, "c-cheaper");
  const tie = assignModel(catalog.slice(0, 2), "high");
  assert.equal(tie.status, "assigned");
  if (tie.status === "assigned") assert.equal(tie.assignment.modelId, "a-strong");
});

test("policy: unpriced and unmeasured entries are never assigned", () => {
  const catalog = [
    entry({ modelId: "unpriced", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null }),
    entry({ modelId: "unmeasured", aa: null }),
    entry({ modelId: "openrouter-unpriced", route: "openrouter", priced: false,
      inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null, priceBasis: { kind: "unmeasured" } }),
  ];
  const r = assignModel(catalog, "low");
  assert.equal(r.status, "refused");
  const mixed = assignModel([...catalog, entry({ modelId: "real", inputPriceUsdPerMillion: 9, outputPriceUsdPerMillion: 9 })], "low");
  assert.equal(mixed.status, "assigned");
  if (mixed.status === "assigned") assert.equal(mixed.assignment.modelId, "real");
});

test("policy: when nothing clears the bar, escalation flags the strongest measured candidate", () => {
  const catalog = [
    entry({ modelId: "weak", aa: { intelligenceIndex: 20, variant: "W", sourceUrl: "https://example.invalid", retrievedAt: "2026-11-30" } }),
    entry({ modelId: "less-weak", inputPriceUsdPerMillion: 5, outputPriceUsdPerMillion: 5,
      aa: { intelligenceIndex: 33, variant: "L", sourceUrl: "https://example.invalid", retrievedAt: "2026-11-30" } }),
  ];
  const r = assignModel(catalog, "high");
  assert.equal(r.status, "escalated");
  if (r.status === "escalated") {
    assert.equal(r.assignment.modelId, "less-weak");
    assert.equal(r.bar, TIER_BARS.high);
  }
  assert.equal(assignModel([], "low").status, "refused");
});

test("worker profiles cover all five workers and resolve through the policy", () => {
  assert.deepEqual([...new Set(WORKER_TASK_PROFILES.map(p => p.worker))].sort(),
    ["collector", "digest", "gateway", "media", "study"]);
  const study = assignForWorkerTask(MODEL_CATALOG, "study", "study-page")!;
  assert.equal(study.profile.tier, "high");
  assert.equal(study.result.status, "assigned");
  if (study.result.status === "assigned") {
    assert.equal(study.result.assignment.modelId, "gpt-6.1-terra");
    assert.equal(study.result.assignment.effort, "high");
  }
  const collector = assignForWorkerTask(MODEL_CATALOG, "collector", "structured-extraction")!;
  assert.equal(collector.profile.tier, "low");
  assert.equal(assignForWorkerTask(MODEL_CATALOG, "study", "no-such-task"), null);
});
