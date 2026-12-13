import assert from "node:assert/strict";
import test from "node:test";
import type { ModelCatalogEntry } from "../packages/contracts/src/model-routing.js";
import { profileOf } from "../packages/contracts/src/model-profile.js";
import type { TaskCapabilityEvidence } from "../packages/contracts/src/task-capability.js";
import type { TaskCostObservation } from "../packages/contracts/src/task-cost.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { planEffort } from "../packages/core/src/effort-policy.js";
import { assignModel, availableGenerationRoutes, dispatchAssigned } from "../packages/providers/src/model-assignment.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

// MR05 slice 2 — expected cost per accepted completion as the assignment key. Synthetic catalog, evidence and receipts.
const entry = (o: Partial<ModelCatalogEntry>): ModelCatalogEntry => ({ route: "openai-api-key", modelId: "m", priced: true,
  inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 4, priceBasis: { kind: "unmeasured" },
  aa: { intelligenceIndex: 60, variant: "M (High)", sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2026-11-30" }, ...o });
const evidence = (modelId: string): TaskCapabilityEvidence => ({ taskType: "essay-draft", subShape: null, taskTypeVersion: "1.0.0",
  benchmarkName: "essay-fixture", benchmarkVersion: "1", benchmarkSource: "lms-bot-fixture-suite", score: 0.8, sampleCount: 40,
  evaluationSetHash: "a".repeat(64), measuredEffortVariant: "high", modelId, providerRoute: "openai-api-key", modelRevision: "r",
  observedAt: "2026-12-13", confidenceInterval: { low: 0.7, high: 0.9, level: 0.95 }, evidenceStatus: "measured",
  provenance: { reference: "synthetic", commit: "b".repeat(40), retrievedAt: "2026-12-13" }, calibration: null });
const model = (modelId: string, inUsd: number, outUsd: number) =>
  profileOf(entry({ modelId, inputPriceUsdPerMillion: inUsd, outputPriceUsdPerMillion: outUsd }), [evidence(modelId)], []);
const cheapCard = model("cheap-card", 0.1, 0.4); // card bound ≈ US$0.027
const pricierCard = model("pricier-card", 1, 4); // card bound ≈ US$0.27
const connections: ProviderConnection[] = [{ connectionId: "c-openai", tenantId: "t", userId: "u", provider: "openai", credentialKind: "api-key",
  secretRef: "ref", credentialVersion: 1, status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1 }];
const routes = availableGenerationRoutes(connections);
const request = { plan: planEffort({ workClass: "assignment", difficulty: "normal", stakes: "normal", failedAttempts: 0, evidenceConflict: false }),
  requirement: { suite: "aa-intelligence-index", minScore: 45 },
  capability: { taskType: "essay-draft", subShape: null, benchmarkName: "essay-fixture", minScore: 0.5 } as const,
  shape: { inputTokens: 1_000, maxOutputTokens: 500 } };

let n = 0;
// `count` accepted completions for a model, each costing `usd` per attempt over `attempts` attempts.
const history = (modelId: string, count: number, usd: number, attempts = 1): TaskCostObservation[] =>
  Array.from({ length: count }, (_, i) => Array.from({ length: attempts }, (_, a): TaskCostObservation => ({
    taskType: "essay-draft", subShape: null, modelId, route: "openai-api-key", effort: "high", reservationId: `r${++n}`,
    completionId: `${modelId}-${i}`, attempt: a + 1, tokens: { input: 1000, output: 400, cacheRead: 0, cacheWrite: 0 },
    settledUSD: usd, native: null, outcome: a + 1 === attempts ? "accepted" : "retried", priceRevision: "p1", settledDay: "2026-12-13" }))).flat();

test("without receipt history the card-price call bound is both the decision key and the reservation", () => {
  const a = assignModel(request, [cheapCard, pricierCard], routes);
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  assert.deepEqual([a.modelId, a.costBasis, a.costEstimate.status], ["cheap-card", "card-bound", "insufficient"]);
  assert.equal(a.expectedCostUSD, a.estimateUSD);
});

test("a pricier list price wins when its settled cost per accepted completion is lower", () => {
  // cheap-card needs 6 attempts per accepted essay; pricier-card gets it first time.
  const costHistory = { observations: [...history("cheap-card", 20, 0.02, 6), ...history("pricier-card", 20, 0.05)] };
  const a = assignModel({ ...request, costHistory }, [cheapCard, pricierCard], routes);
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  assert.deepEqual([a.modelId, a.costBasis, a.expectedCostUSD], ["pricier-card", "receipts", 0.05]);
  assert.equal(a.estimateUSD, Math.max(0.05, (1_000 * 1 + (500 + 65_536) * 4) / 1e6), "reservation is never below the card call bound");
});

test("the reservation rises to the receipt upper bound when completions settle above the card bound", () => {
  const costHistory = { observations: history("pricier-card", 20, 0.4) };
  const a = assignModel({ ...request, costHistory }, [pricierCard], routes);
  assert.equal(a.status === "assigned" && a.estimateUSD, 0.4);
});

test("a stale estimate excludes the model from cost-based selection", () => {
  const observations = history("cheap-card", 20, 0.02);
  const predictions = observations.map(o => ({ completionId: o.completionId, predictedUSD: 0.001, policyRevision: "mr05-v1" }));
  const a = assignModel({ ...request, costHistory: { observations, predictions } }, [cheapCard, pricierCard], routes);
  assert.equal(a.status === "assigned" && a.modelId, "pricier-card");
  assert.match(a.rejections.find(r => r.modelId === "cheap-card")!.reason, /cost estimate is stale: 20 of 20/);
});

test("BK04 reserves exactly the assignment's bound", async () => {
  const a = assignModel({ ...request, costHistory: { observations: history("pricier-card", 20, 0.4) } }, [pricierCard], routes);
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  const meter = new SqlitePaidCounter(nodeSqlitePort().sql, "t", () => "2026-12-13", { subBudgetsUSD: { generation: 3 } });
  await dispatchAssigned(meter, a, async () => ({ value: "essay", accountedUSD: 0.38 }));
  assert.deepEqual(meter.receipts("2026-12-13").map(r => [r.boundUSD, r.accountedUSD, r.status]), [[0.4, 0.38, "settled"]]);
});
