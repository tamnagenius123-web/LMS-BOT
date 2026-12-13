import assert from "node:assert/strict";
import test from "node:test";
import { MODEL_CATALOG, type ModelCatalogEntry } from "../packages/contracts/src/model-routing.js";
import { MODEL_PROFILES, profileOf } from "../packages/contracts/src/model-profile.js";
import {
  TASK_CAPABILITY_CLASSES, TASK_CAPABILITY_EVIDENCE, taskCapabilityEligibility, taskClassKey, validateTaskCapabilityEvidence,
  type TaskCapabilityEvidence,
} from "../packages/contracts/src/task-capability.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { planEffort } from "../packages/core/src/effort-policy.js";
import { assignModel, availableGenerationRoutes } from "../packages/providers/src/model-assignment.js";
import { THINKING_LEVELS } from "../packages/contracts/src/thinking-budget.js";

// MR03 — task-specific capability evidence. Synthetic records unless a test names the real catalog.
const record = (o: Partial<TaskCapabilityEvidence> = {}): TaskCapabilityEvidence => ({
  taskType: "essay-draft", subShape: null, taskTypeVersion: "1.0.0", benchmarkName: "essay-fixture", benchmarkVersion: "1",
  benchmarkSource: "lms-bot-fixture-suite", score: 0.8, sampleCount: 40, evaluationSetHash: "a".repeat(64),
  measuredEffortVariant: "high", modelId: "gpt-6.1-terra", providerRoute: "openai-api-key", modelRevision: "2026-11",
  observedAt: "2026-12-13", confidenceInterval: { low: 0.7, high: 0.9, level: 0.95 }, evidenceStatus: "measured",
  provenance: { reference: "tests/fixtures/essay", commit: "b".repeat(40), retrievedAt: "2026-12-13" }, calibration: null, ...o,
});
const essayHigh = { taskType: "essay-draft", subShape: null, benchmarkName: "essay-fixture", minScore: 0.5 } as const;

test("capability classes are the eleven TX01 task types, with transcription split into its two declared sub-shapes", () => {
  const keys = TASK_CAPABILITY_CLASSES.map(taskClassKey);
  assert.equal(keys.length, 12);
  assert.ok(keys.includes("transcription/lecture-stt") && keys.includes("transcription/general-transcription"));
  assert.ok(!keys.includes("transcription"), "no class-less transcription evidence key exists");
});

test("measured coverage today is empty: the owner-pinned BAZE models have no task-class evidence, so no class is auto-assignable", () => {
  assert.deepEqual(TASK_CAPABILITY_EVIDENCE, []);
  assert.ok(MODEL_PROFILES.every(p => p.taskCapabilities.length === 0));
  for (const modelId of ["deepseek-v4.1-flash", "glm-5.3-flash"]) {
    const p = MODEL_PROFILES.find(x => x.route === "ssu-baze" && x.modelId === modelId);
    assert.ok(p, `${modelId} is a BK10 catalog entry`);
    for (const c of TASK_CAPABILITY_CLASSES) for (const level of THINKING_LEVELS)
      assert.equal(taskCapabilityEligibility(p.taskCapabilities, { ...c, benchmarkName: "any", minScore: 0 }, level).eligible, false);
  }
});

test("every catalogued record is valid against the BK10 catalog and the TX01 manifests", () => {
  for (const e of TASK_CAPABILITY_EVIDENCE) assert.deepEqual(validateTaskCapabilityEvidence(e, MODEL_CATALOG), [], taskClassKey(e));
  assert.deepEqual(validateTaskCapabilityEvidence(record(), MODEL_CATALOG), []);
});

test("validation refuses records without an exact class, a catalog model, provenance or a consistent score", () => {
  const problems = (o: Partial<TaskCapabilityEvidence>) => validateTaskCapabilityEvidence(record(o), MODEL_CATALOG).join("; ");
  assert.match(problems({ taskType: "transcription", subShape: null }), /must name one declared sub-shape/);
  assert.match(problems({ subShape: "lecture-stt" }), /declares no sub-shapes/);
  assert.match(problems({ taskTypeVersion: "0.9.0" }), /not the catalog's 1.0.0/);
  assert.match(problems({ modelId: "not-a-model" }), /not a BK10 catalog entry/);
  assert.match(problems({ provenance: { reference: "x", commit: null, retrievedAt: "2026-12-13" } }), /full commit/);
  assert.match(problems({ provenance: { reference: "", commit: null, retrievedAt: "2026-12-13" }, benchmarkSource: "artificial-analysis-task-class" }), /reference/);
  assert.match(problems({ score: 0.95 }), /confidence interval/);
  assert.match(problems({ evaluationSetHash: "abc" }), /sha256/);
  assert.match(problems({ evidenceStatus: "calibrated" }), /calibration within its predeclared tolerance/);
  assert.match(problems({ evidenceStatus: "calibrated", calibration: { protocolRef: "p", tolerance: 0.05, observedError: 0.1, pairedSampleCount: 20 } }), /tolerance/);
  assert.match(problems({ evidenceStatus: "owner-pinned" }), /owner-pin source/);
});

test("eligibility never borrows: other sub-shape, other type, other effort, other benchmark or an old version is absent evidence", () => {
  const stt = record({ taskType: "transcription", subShape: "lecture-stt", benchmarkName: "stt" });
  const general = { taskType: "transcription", subShape: "general-transcription", benchmarkName: "stt", minScore: 0 } as const;
  assert.match((taskCapabilityEligibility([stt], general, "high") as { reason: string }).reason,
    /no stt evidence for transcription\/general-transcription measured at high/);
  assert.equal(taskCapabilityEligibility([stt], { ...general, subShape: "lecture-stt" }, "high").eligible, true);
  assert.equal(taskCapabilityEligibility([record({ taskType: "study-page" })], essayHigh, "high").eligible, false);
  assert.equal(taskCapabilityEligibility([record({ measuredEffortVariant: "medium" })], essayHigh, "high").eligible, false);
  assert.equal(taskCapabilityEligibility([record({ benchmarkName: "coding" })], essayHigh, "high").eligible, false);
  assert.equal(taskCapabilityEligibility([record({ taskTypeVersion: "0.9.0" })], essayHigh, "high").eligible, false);
});

test("only measured or calibrated evidence qualifies; owner-pinned, unmeasured, stale and rejected never do", () => {
  for (const evidenceStatus of ["owner-pinned", "unmeasured", "stale", "rejected"] as const)
    assert.equal(taskCapabilityEligibility([record({ evidenceStatus })], essayHigh, "high").eligible, false, evidenceStatus);
  assert.equal(taskCapabilityEligibility([record({ evidenceStatus: "calibrated" })], essayHigh, "high").eligible, true);
  assert.match((taskCapabilityEligibility([record({ score: 0.4, confidenceInterval: { low: 0.3, high: 0.5, level: 0.95 } })],
    essayHigh, "high") as { reason: string }).reason, /0.4 for essay-draft at high is below 0.5/);
});

// Assignment: a priced, generically strong model is still excluded from a class it has no evidence for.
const entry = (o: Partial<ModelCatalogEntry>): ModelCatalogEntry => ({ route: "openai-api-key", modelId: "m", priced: true,
  inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 4, priceBasis: { kind: "unmeasured" },
  aa: { intelligenceIndex: 70, variant: "M (High)", sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2026-11-30" }, ...o });
const connections: ProviderConnection[] = [{ connectionId: "c-openai", tenantId: "t", userId: "u", provider: "openai", credentialKind: "api-key",
  secretRef: "ref", credentialVersion: 1, status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1 }];
const request = { plan: planEffort({ workClass: "assignment", difficulty: "normal", stakes: "normal", failedAttempts: 0, evidenceConflict: false }),
  requirement: { suite: "aa-intelligence-index", minScore: 45 }, capability: essayHigh, shape: { inputTokens: 1_000, maxOutputTokens: 500 } };

test("assignment excludes a model with no evidence for the class and attaches the evidence it assigned on", () => {
  const evidence = [record({ modelId: "evidenced", score: 0.6, confidenceInterval: { low: 0.5, high: 0.7, level: 0.95 } })];
  const profiles = [profileOf(entry({ modelId: "unevidenced", inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.1 }), evidence),
    profileOf(entry({ modelId: "evidenced" }), evidence)];
  const a = assignModel(request, profiles, availableGenerationRoutes(connections));
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  assert.equal(a.modelId, "evidenced");
  assert.equal(a.capabilityEvidence, evidence[0]);
  assert.match(a.rejections.find(r => r.modelId === "unevidenced")!.reason, /no essay-fixture evidence for essay-draft measured at high/);

  const none = assignModel(request, [profiles[0]!], availableGenerationRoutes(connections));
  assert.equal(none.status, "unassigned", "absence of evidence never defaults to eligible");
});
