import assert from "node:assert/strict";
import test from "node:test";
import { MODEL_CATALOG, type ModelCatalogEntry } from "../packages/contracts/src/model-routing.js";
import { profileOf } from "../packages/contracts/src/model-profile.js";
import {
  EFFORT_CALIBRATIONS, isEvidenceEligible, validateEffortCalibration,
  type EffortCalibrationRecord, type EffortCompatibility, type TaskCapabilityEvidence,
} from "../packages/contracts/src/task-capability.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { planEffort } from "../packages/core/src/effort-policy.js";
import { assignModel, availableGenerationRoutes } from "../packages/providers/src/model-assignment.js";

// MR04 — effort-variant preservation (delta §3.3 regression suite). Synthetic records throughout.
const evidence = (o: Partial<TaskCapabilityEvidence> = {}): TaskCapabilityEvidence => ({
  taskType: "essay-draft", subShape: null, taskTypeVersion: "1.0.0", benchmarkName: "essay-fixture", benchmarkVersion: "1",
  benchmarkSource: "lms-bot-fixture-suite", score: 0.8, sampleCount: 40, evaluationSetHash: "a".repeat(64),
  measuredEffortVariant: "high", modelId: "gpt-6.1-terra", providerRoute: "openai-api-key", modelRevision: "r",
  observedAt: "2026-12-13", confidenceInterval: { low: 0.7, high: 0.9, level: 0.95 }, evidenceStatus: "measured",
  provenance: { reference: "synthetic", commit: "b".repeat(40), retrievedAt: "2026-12-13" }, calibration: null, ...o,
});
const calibration = (o: Partial<EffortCalibrationRecord> = {}): EffortCalibrationRecord => ({
  taskType: "essay-draft", subShape: null, calibrationId: "cal-1", calibrationRevision: "r1", calibrationHash: "c".repeat(64),
  modelId: "gpt-6.1-terra", providerRoute: "openai-api-key", benchmarkName: "essay-fixture", benchmarkVersion: "1",
  fromVariant: "medium", toVariant: "high", pairedSampleCount: 30, observedDelta: 0.05, uncertainty: { low: -0.02, high: 0.12, level: 0.95 },
  approvalStatus: "approved", provenance: { reference: "synthetic", commit: null, retrievedAt: "2026-12-13" }, ...o,
});
const medium = evidence({ measuredEffortVariant: "medium" });
const reason = (r: EffortCompatibility) => r.eligible ? "" : r.reason;

test("same-model same-variant evidence is eligible as measured", () => {
  assert.deepEqual(isEvidenceEligible(evidence(), "high", null, []),
    { eligible: true, basis: "same-variant", measuredVariant: "high", requestedLevel: "high", calibration: null, effectiveScore: 0.8 });
});

test("lower- and higher-variant evidence without a calibration is not evidence at the requested level", () => {
  assert.match(reason(isEvidenceEligible(medium, "high", "r1", [])), /measured at medium is not evidence at high: no paired calibration/);
  assert.match(reason(isEvidenceEligible(evidence({ measuredEffortVariant: "max" }), "high", "r1", [])), /measured at max is not evidence at high/);
});

test("an approved paired calibration at the pinned revision licenses the crossing at the delta's lower bound", () => {
  const r = isEvidenceEligible(medium, "high", "r1", [calibration()]);
  assert.equal(r.eligible, true);
  if (!r.eligible) return;
  assert.equal(r.basis, "calibrated");
  assert.equal(r.effectiveScore, 0.8 - 0.02);
});

test("invalid calibrations are refused: other model, other class, other benchmark version, reversed pair, stale, unpinned, unapproved, inconsistent", () => {
  const refused = (c: Partial<EffortCalibrationRecord>, revision: string | null = "r1") =>
    isEvidenceEligible(medium, "high", revision, [calibration(c)]).eligible;
  assert.equal(refused({ modelId: "gpt-6.1-terra-mini" }), false, "cross-model");
  assert.equal(refused({ taskType: "study-page" }), false, "another task class");
  assert.equal(refused({ benchmarkVersion: "2" }), false, "another benchmark version");
  assert.equal(refused({ fromVariant: "high", toVariant: "medium" }), false, "the reverse direction");
  assert.match(reason(isEvidenceEligible(medium, "high", "r2", [calibration()])), /stale \(not at revision r2\)/);
  assert.match(reason(isEvidenceEligible(medium, "high", null, [calibration()])), /no calibration revision is pinned/);
  assert.equal(refused({ approvalStatus: "proposed" }), false, "proposed");
  assert.equal(refused({ approvalStatus: "rejected" }), false, "rejected");
  assert.equal(refused({ observedDelta: 0.5 }), false, "delta outside its uncertainty interval");
  assert.equal(refused({ calibrationHash: "x" }), false, "no paired-results hash");
});

test("calibration records entering the catalog are validated against BK10", () => {
  for (const c of EFFORT_CALIBRATIONS) assert.deepEqual(validateEffortCalibration(c, MODEL_CATALOG), [], c.calibrationId);
  assert.deepEqual(validateEffortCalibration(calibration(), MODEL_CATALOG), []);
  assert.match(validateEffortCalibration(calibration({ modelId: "nope" }), MODEL_CATALOG).join("; "), /not a BK10 catalog entry/);
  assert.match(validateEffortCalibration(calibration({ toVariant: "medium" }), MODEL_CATALOG).join("; "), /two different variants/);
});

// Assignment: the gate holds even when the generic aggregate score clears its bar.
const entry = (o: Partial<ModelCatalogEntry>): ModelCatalogEntry => ({ route: "openai-api-key", modelId: "m", priced: true,
  inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 4, priceBasis: { kind: "unmeasured" },
  aa: { intelligenceIndex: 90, variant: "M (High)", sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2026-11-30" }, ...o });
const connections: ProviderConnection[] = [{ connectionId: "c-openai", tenantId: "t", userId: "u", provider: "openai", credentialKind: "api-key",
  secretRef: "ref", credentialVersion: 1, status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1 }];
const signals = { workClass: "assignment", difficulty: "normal", stakes: "normal", failedAttempts: 0, evidenceConflict: false } as const;
const request = { plan: planEffort(signals), requirement: { suite: "aa-intelligence-index", minScore: 45 },
  capability: { taskType: "essay-draft", subShape: null, benchmarkName: "essay-fixture", minScore: 0.5 } as const,
  shape: { inputTokens: 1_000, maxOutputTokens: 500 } };
const routes = availableGenerationRoutes(connections);

test("a model with evidence only at a lower variant is excluded and the search moves on to a compatible candidate", () => {
  const cheapMedium = profileOf(entry({ modelId: "cheap-medium", inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.1 }),
    [evidence({ modelId: "cheap-medium", measuredEffortVariant: "medium" })], []);
  const pricierHigh = profileOf(entry({ modelId: "pricier-high" }), [evidence({ modelId: "pricier-high" })], []);
  assert.equal(request.plan.level, "high");
  const a = assignModel(request, [cheapMedium, pricierHigh], routes);
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  assert.equal(a.modelId, "pricier-high");
  assert.deepEqual(a.effortCompatibility, { modelId: "pricier-high", taskType: "essay-draft", subShape: null, measuredVariant: "high",
    requestedLevel: "high", providerEffortMapping: { parameter: "reasoning.effort", value: "high" }, calibrationId: null,
    calibrationHash: null, observedDelta: null, uncertainty: null, status: "same-variant" });
  assert.match(a.rejections.find(r => r.modelId === "cheap-medium")!.reason, /measured at medium is not evidence at high/);
  assert.equal(assignModel(request, [cheapMedium], routes).status, "unassigned", "no compatible candidate: no lower-effort substitute");
});

test("with the calibration revision pinned, a calibrated crossing is assigned and recorded", () => {
  const cal = calibration({ modelId: "cheap-medium" });
  const cheapMedium = profileOf(entry({ modelId: "cheap-medium", inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.1 }),
    [evidence({ modelId: "cheap-medium", measuredEffortVariant: "medium" })], [cal]);
  assert.equal(assignModel(request, [cheapMedium], routes).status, "unassigned", "unpinned revision admits no calibration");
  const a = assignModel({ ...request, calibrationRevision: "r1" }, [cheapMedium], routes);
  assert.equal(a.status, "assigned");
  if (a.status !== "assigned") return;
  assert.deepEqual([a.effortCompatibility.status, a.effortCompatibility.calibrationId, a.effortCompatibility.calibrationHash,
    a.effortCompatibility.observedDelta], ["calibrated", "cal-1", "c".repeat(64), 0.05]);
});

test("a flash model without Max support is refused for hard work before any compatibility check", () => {
  const hard = { ...request, plan: planEffort({ ...signals, difficulty: "hard" }) };
  const flash = profileOf(entry({ modelId: "gpt-x-flash" }),
    [evidence({ modelId: "gpt-x-flash", measuredEffortVariant: hard.plan.level === "none" ? "high" : hard.plan.level })], []);
  const a = assignModel(hard, [flash], routes);
  assert.equal(a.status, "unassigned");
  assert.match(a.rejections[0]!.reason, /hard work on a flash-tier model must run at max/);
});
