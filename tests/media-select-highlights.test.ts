import assert from "node:assert/strict";
import test from "node:test";
import type { ActionRequest, GatewayResult } from "../packages/contracts/src/gateway.js";
import type { HighlightCandidate } from "../packages/contracts/src/highlights.js";
import type { CaptureFramesInput, CaptureFramesOutput, SelectHighlightsInput } from "../packages/contracts/src/media-highlights.js";
import { profileOf } from "../packages/contracts/src/model-profile.js";
import { MODEL_CATALOG, type ModelCatalogEntry } from "../packages/contracts/src/model-routing.js";
import type { TaskCapabilityEvidence } from "../packages/contracts/src/task-capability.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { planEffort } from "../packages/core/src/effort-policy.js";
import {
  modelAssignmentOver, nativeModelAssignment, type BudgetAdmission, type BudgetAdmissionPort, type CostEstimate,
} from "../packages/core/src/harness/components.js";
import type { AssignmentRequest } from "../packages/providers/src/model-assignment.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { isCaptureFramesInput } from "../workers/media/src/capture-frames.js";
import {
  produceHighlightSelection, selectHighlightsAction, selectionRequestId,
  type HighlightModelPort, type HighlightSelectionDeps,
} from "../workers/media/src/select-highlights.js";

// Synthetic model, evidence and task class: no catalog model or paid route is touched.
const entry: ModelCatalogEntry = { route: "openai-api-key", modelId: "synthetic-m", priced: true, inputPriceUsdPerMillion: 1,
  outputPriceUsdPerMillion: 4, priceBasis: { kind: "unmeasured" },
  aa: { intelligenceIndex: 50, variant: "M (High)", sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2026-11-30" } };
const evidence: TaskCapabilityEvidence = { taskType: "study-page", subShape: null, taskTypeVersion: "1.0.0",
  benchmarkName: "synthetic-highlight-fixture", benchmarkVersion: "1", benchmarkSource: "lms-bot-fixture-suite", score: 0.8,
  sampleCount: 40, evaluationSetHash: "a".repeat(64), measuredEffortVariant: "high", modelId: entry.modelId,
  providerRoute: entry.route, modelRevision: "r", observedAt: "2026-12-13", confidenceInterval: { low: 0.7, high: 0.9, level: 0.95 },
  evidenceStatus: "measured", provenance: { reference: "synthetic", commit: "b".repeat(40), retrievedAt: "2026-12-13" }, calibration: null };
const request: AssignmentRequest = {
  plan: planEffort({ workClass: "study-production", difficulty: "normal", stakes: "normal", failedAttempts: 0, evidenceConflict: false }),
  requirement: { suite: "aa-intelligence-index", minScore: 0 },
  capability: { taskType: "study-page", subShape: null, benchmarkName: "synthetic-highlight-fixture", minScore: 0.5 },
  shape: { inputTokens: 1000, maxOutputTokens: 1000 },
};
const routes = [{ route: entry.route, connectionId: "c-openai", credentialVersion: 1 }];

const tenantId = "t-demo", userId = "u-demo";
const transcript = { tenantId, artifactId: "transcript-demo", revisionId: "r1" };
const bundle = { tenantId, artifactId: "bundle-demo", revisionId: "r1" };
const candidate = (id: string, start: number, end: number): HighlightCandidate => ({ id, startSeconds: start, endSeconds: end,
  transcriptRef: { ...transcript, anchor: { kind: "time", startSeconds: start, endSeconds: end } }, signals: [] });
const input: SelectHighlightsInput = { tenantId, userId, runId: "run-1", bundle, transcript,
  candidates: [candidate("h1", 10, 20), candidate("h2", 30, 45)], media: { durationSeconds: 60 } };

function harness(overrides: Partial<HighlightSelectionDeps> = {}, admission: BudgetAdmission = { status: "reserved", reservationId: "res-1", boundUSD: 0.01 }) {
  const calls = { model: 0, admit: [] as CostEstimate[], settled: [] as string[], host: [] as ActionRequest<CaptureFramesInput>[] };
  const budget: BudgetAdmissionPort = {
    async admit(_tenant, estimate) { calls.admit.push(estimate); return admission; },
    async settle(id) { calls.settled.push(id); return "settled"; },
  };
  const model: HighlightModelPort = { async select(_assignment, candidates) {
    calls.model++;
    return { picks: [{ candidateId: candidates[1]!.id, playbackSeconds: 33, reason: "definition of the key term" }],
      settlement: { accountedUSD: 0.002, providerReceiptRef: "synthetic-receipt" } };
  } };
  const host = async (req: ActionRequest<CaptureFramesInput>): Promise<GatewayResult<CaptureFramesOutput>> => {
    calls.host.push(req);
    return { ok: true, value: { status: "refused", reason: "fake host: not bound" } };
  };
  const deps: HighlightSelectionDeps = { models: modelAssignmentOver([profileOf(entry, [evidence])], MODEL_CATALOG),
    routes, request, budget, model, host, ...overrides };
  return { deps, calls };
}

test("without MR03 evidence the producer returns an explicit no_selection and makes no model call", async () => {
  const { deps, calls } = harness({ models: modelAssignmentOver([profileOf(entry, [])], MODEL_CATALOG) });
  const result = await produceHighlightSelection(deps, input);
  assert.equal(result.status, "no_selection");
  assert.match(result.status === "no_selection" ? result.reason : "", /automatic assignment/);
  assert.deepEqual([calls.model, calls.admit.length, calls.host.length], [0, 0, 0]);
  // The landed catalog holds no task-capability evidence today, so the native port refuses the same way.
  const native = await produceHighlightSelection({ ...deps, models: nativeModelAssignment }, input);
  assert.equal(native.status, "no_selection");
  assert.equal(calls.model, 0);
});

test("a refused or waiting BK04 admission is reported honestly and makes no model call", async () => {
  const refused = harness({}, { status: "refused", reason: "over the daily paid cap" });
  const r = await produceHighlightSelection(refused.deps, input);
  assert.deepEqual(r, { status: "refused", reason: "budget: over the daily paid cap" });
  assert.equal(refused.calls.admit.length, 1);
  assert.ok(refused.calls.admit[0]!.boundUSD > 0 && refused.calls.admit[0]!.sourceRef.includes(entry.modelId));
  const waiting = harness({}, { status: "waiting_budget", reason: "open reservations hold the remaining budget" });
  assert.equal((await produceHighlightSelection(waiting.deps, input)).status, "waiting_budget");
  for (const { calls } of [refused, waiting]) assert.deepEqual([calls.model, calls.host.length], [0, 0]);
});

test("the assigned model's picks become SelectedHighlight entries citing a U41 transcript span and a reason", async () => {
  const { deps, calls } = harness();
  const result = await produceHighlightSelection(deps, input);
  assert.equal(result.status, "selected");
  if (result.status !== "selected") return;
  assert.equal(result.modelId, entry.modelId);
  assert.deepEqual(result.selected, [{ candidate: input.candidates[1], playbackSeconds: 33, selectionReason: "definition of the key term" }]);
  assert.deepEqual(calls.settled, ["res-1"]);
  assert.equal(calls.host.length, 1);
  const sent = calls.host[0]!;
  assert.equal(sent.actionId, "media-highlights.capture");
  assert.equal(sent.pluginId, "media-highlights");
  assert.equal(sent.requestId, result.captureRequestId);
  assert.ok(isCaptureFramesInput(sent.input), "the dispatched input passes U42's own validator");
  assert.deepEqual(sent.input, { tenantId, userId, runId: "run-1", bundle, transcript, selected: result.selected });
  assert.deepEqual(result.capture, { ok: true, value: { status: "refused", reason: "fake host: not bound" } });
});

test("model output outside the candidate set or span is refused and nothing is dispatched", async () => {
  for (const pick of [{ candidateId: "nope", playbackSeconds: 12, reason: "x" }, { candidateId: "h1", playbackSeconds: 25, reason: "x" },
    { candidateId: "h1", playbackSeconds: 12, reason: " " }]) {
    const { deps, calls } = harness();
    deps.model = { async select() { calls.model++; return { picks: [pick], settlement: { accountedUSD: 0.001, providerReceiptRef: "r" } }; } };
    const result = await produceHighlightSelection(deps, input);
    assert.equal(result.status, "refused", JSON.stringify(pick));
    assert.equal(calls.host.length, 0);
    assert.deepEqual(calls.settled, ["res-1"], "the call happened, so its charge is still settled");
  }
});

test("candidates that violate U41 bounds are refused before any assignment", async () => {
  const { deps, calls } = harness();
  const result = await produceHighlightSelection(deps, { ...input, candidates: [candidate("h1", 50, 70)] });
  assert.equal(result.status, "refused");
  assert.equal(calls.admit.length + calls.model, 0);
});

test("a replay with the same input is answered from the audit row: one model call, one dispatch", async () => {
  const { deps, calls } = harness();
  const action = selectHighlightsAction(deps);
  const audit = new ObjectAudit(new MemoryObjectStore());
  const auth = { tenantId, userId, enabledCapabilities: action.capabilities };
  const req = { actionId: action.id, pluginId: action.manifest.id, tenantId, requestId: await selectionRequestId(input),
    resourceRefs: [bundle, transcript], input };
  const now = () => "2026-12-13T00:00:00.000Z";
  const first = await dispatchAction(auth, req, action, audit, now);
  const second = await dispatchAction(auth, req, action, audit, now);
  assert.equal(first.ok && first.value.status, "selected");
  assert.deepEqual(second, first);
  assert.deepEqual([calls.model, calls.admit.length, calls.host.length], [1, 1, 1]);
  assert.notEqual(await selectionRequestId({ ...input, candidates: [input.candidates[0]!] }), req.requestId);
});
