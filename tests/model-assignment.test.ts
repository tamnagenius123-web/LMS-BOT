import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { ModelCatalogEntry } from "../packages/contracts/src/model-routing.js";
import { profileOf } from "../packages/contracts/src/model-profile.js";
import type { TaskCapabilityEvidence } from "../packages/contracts/src/task-capability.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { planEffort } from "../packages/core/src/effort-policy.js";
import { assignModel, availableGenerationRoutes, dispatchAssigned } from "../packages/providers/src/model-assignment.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

// MR02 — cheapest-qualified assignment and paid-counter admission. Synthetic catalog entries and connections.
const aa = (variant: string, ii: number) => ({ intelligenceIndex: ii, variant, sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2026-11-30" });
const entry = (o: Partial<ModelCatalogEntry>): ModelCatalogEntry => ({ route: "openai-api-key", modelId: "m", priced: true,
  inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 4, priceBasis: { kind: "unmeasured" }, aa: aa("M (High)", 50), ...o });
// Every synthetic model holds MR03 essay-draft evidence at high, so these cases isolate the MR02 checks.
const essay = (e: ModelCatalogEntry): TaskCapabilityEvidence => ({ taskType: "essay-draft", subShape: null, taskTypeVersion: "1.0.0",
  benchmarkName: "essay-fixture", benchmarkVersion: "1", benchmarkSource: "lms-bot-fixture-suite", score: 0.8, sampleCount: 40,
  evaluationSetHash: "a".repeat(64), measuredEffortVariant: "high", modelId: e.modelId, providerRoute: e.route, modelRevision: "r",
  observedAt: "2026-12-13", confidenceInterval: { low: 0.7, high: 0.9, level: 0.95 }, evidenceStatus: "measured",
  provenance: { reference: "synthetic", commit: "b".repeat(40), retrievedAt: "2026-12-13" }, calibration: null });
const evidenced = (e: ModelCatalogEntry) => profileOf(e, [essay(e)]);
const profiles = [
  evidenced(entry({ modelId: "pricey", inputPriceUsdPerMillion: 5, outputPriceUsdPerMillion: 20 })),
  evidenced(entry({ modelId: "cheap" })),
  evidenced(entry({ modelId: "cheap-but-weak", inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.4, aa: aa("W (High)", 20) })),
  evidenced(entry({ modelId: "cheap-wrong-variant", inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.4, aa: aa("V (Low)", 60) })),
  evidenced(entry({ route: "ssu-baze", modelId: "baze-cheapest", inputPriceUsdPerMillion: 0.01, outputPriceUsdPerMillion: 0.01 })),
  evidenced(entry({ route: "anthropic-api-key", modelId: "no-adapter", inputPriceUsdPerMillion: 0.01, outputPriceUsdPerMillion: 0.01 })),
];
const conn = (connectionId: string, provider: ProviderConnection["provider"], status: ProviderConnection["status"] = "active"): ProviderConnection => ({
  connectionId, tenantId: "tenant-a", userId: "user-a", provider, credentialKind: "api-key", secretRef: `ref-${connectionId}`,
  credentialVersion: 3, status, capabilityObservations: {}, pricingRevision: null, routeRevision: 1 });
const connections = [conn("c-openai", "openai"), conn("c-baze", "ssu-baze"), conn("c-anthropic", "anthropic", "paused")];
const request = { plan: planEffort({ workClass: "assignment", difficulty: "normal", stakes: "normal", failedAttempts: 0, evidenceConflict: false }),
  requirement: { suite: "aa-intelligence-index", minScore: 45 },
  capability: { taskType: "essay-draft", subShape: null, benchmarkName: "essay-fixture", minScore: 0.5 } as const, shape: { inputTokens: 10_000, maxOutputTokens: 2_000 } };

test("only resolved generation routes are available, each with its connection", () => {
  assert.deepEqual(availableGenerationRoutes(connections).map(r => [r.route, r.connectionId]), [["openai-api-key", "c-openai"], ["ssu-baze", "c-baze"]]);
});

test("the cheapest qualified model wins; weaker, wrong-variant, under-delivering and unavailable routes are rejected with reasons", () => {
  const a = assignModel(request, profiles, availableGenerationRoutes(connections));
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  assert.deepEqual([a.modelId, a.route, a.connectionId, a.credentialVersion, a.resolution.effective], ["cheap", "openai-api-key", "c-openai", 3, "high"]);
  // conservative: reasoning tokens bill as output, so the bound covers max output plus the full thinking budget
  assert.equal(a.estimateUSD, (10_000 * 1 + (2_000 + 65_536) * 4) / 1e6);
  const why = Object.fromEntries(a.rejections.map(r => [r.modelId, r.reason]));
  assert.match(why["cheap-but-weak"]!, /below 45/);
  assert.match(why["cheap-wrong-variant"]!, /no aa-intelligence-index evidence measured at high/);
  assert.match(why["baze-cheapest"]!, /delivers none, below the planned high/);
  assert.match(why["no-adapter"]!, /route not available/);
});

test("nothing qualified is an explicit unassigned result, never a fallback", () => {
  const a = assignModel({ ...request, requirement: { suite: "aa-intelligence-index", minScore: 99 } }, profiles, availableGenerationRoutes(connections));
  assert.equal(a.status, "unassigned");
});

test("a reservation the counter refuses prevents dispatch; an uncertain outcome stays accounted at its bound", async () => {
  const a = assignModel(request, profiles, availableGenerationRoutes(connections));
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  const tight = new SqlitePaidCounter(nodeSqlitePort().sql, "tenant-a", () => "2026-11-30", { capUSD: 0.1, subBudgetsUSD: { generation: 0.1 } });
  let called = 0;
  await assert.rejects(dispatchAssigned(tight, a, async () => { called++; return { value: "x", accountedUSD: 0.01 }; }),
    (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
  assert.equal(called, 0);

  const meter = new SqlitePaidCounter(nodeSqlitePort().sql, "tenant-a", () => "2026-11-30", { subBudgetsUSD: { generation: 3 } });
  assert.equal(await dispatchAssigned(meter, a, async () => ({ value: "draft", accountedUSD: 0.05 })), "draft");
  await assert.rejects(dispatchAssigned(meter, a, async () => { throw new Error("connection reset"); }));
  const receipts = meter.receipts("2026-11-30").sort((x, y) => x.status.localeCompare(y.status)); // same-ms rows: order by status
  assert.deepEqual(receipts.map(r => [r.status, r.route, r.connectionId, r.credentialVersion]),
    [["settled", "generation", "c-openai", 3], ["unknown", "generation", "c-openai", 3]]);
  assert.equal(receipts[1]!.boundUSD, a.estimateUSD);
});
