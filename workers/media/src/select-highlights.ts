import { sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration, ActionRequest, GatewayResult } from "../../../packages/contracts/src/gateway.js";
import { selectHighlights, type HighlightCandidate } from "../../../packages/contracts/src/highlights.js";
import type {
  CaptureFramesInput, CaptureFramesOutput, SelectedHighlight, SelectHighlightsInput, SelectHighlightsOutput,
} from "../../../packages/contracts/src/media-highlights.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type {
  BudgetAdmissionPort, ModelAssignmentPort, ProviderSettlementEvidence,
} from "../../../packages/core/src/harness/components.js";
import type { AssignmentRequest, AvailableRoute, ModelAssignment } from "../../../packages/providers/src/model-assignment.js";

// LV07 (F3_LECTURE_VIDEO_PIPELINE §5): the producer of the U41 selection that U42 consumes.
// - Assignment is the OR05 automatic path only. MR03 leaves it unassigned without measured or
//   calibrated evidence, and that is an explicit "no_selection": no owner-pin fallback, no fixture.
// - BK04 admission reserves the assignment's bound before the call; a refusal makes no call.
// - The model may only pick inside the validated candidate set, so every SelectedHighlight cites
//   a U41 transcript span; its reason is the model's, never invented here.
// - Capture is dispatched to the host as `media-highlights.capture` with a request id derived
//   from the capture input. The host (LV04/LV05) is injected; this module does not build it.
// SPEC-UNDECIDED: no TX01 task class is registered for highlight selection, so the caller
// supplies the AssignmentRequest; until evidence lands for that class the result is no_selection.

export interface HighlightModelPick { candidateId: string; playbackSeconds: number; reason: string }
export interface HighlightModelPort {
  select(assignment: Extract<ModelAssignment, { status: "assigned" }>, candidates: readonly HighlightCandidate[]):
    Promise<{ picks: readonly HighlightModelPick[]; settlement: ProviderSettlementEvidence }>;
}
export type CaptureHostPort = (request: ActionRequest<CaptureFramesInput>) => Promise<GatewayResult<CaptureFramesOutput>>;
export interface HighlightSelectionDeps {
  models: ModelAssignmentPort;
  routes: readonly AvailableRoute[];
  request: AssignmentRequest;
  budget: BudgetAdmissionPort;
  model: HighlightModelPort;
  host: CaptureHostPort;
}

const CAPTURE_ACTION = "media-highlights.capture", CAPTURE_PLUGIN = "media-highlights";

function checkPicks(picks: readonly HighlightModelPick[], candidates: readonly HighlightCandidate[]): string | null {
  const seen = new Set<string>();
  for (const p of picks) {
    const c = candidates.find(x => x.id === p.candidateId);
    if (!c) return `pick ${p.candidateId} is not a U41 candidate`;
    if (seen.has(c.id)) return `pick ${c.id} is repeated`;
    seen.add(c.id);
    if (!Number.isFinite(p.playbackSeconds) || p.playbackSeconds < c.startSeconds || p.playbackSeconds > c.endSeconds)
      return `pick ${c.id} plays outside its transcript span`;
    if (typeof p.reason !== "string" || !p.reason.trim()) return `pick ${c.id} has no selection reason`;
  }
  return null;
}

export async function produceHighlightSelection(deps: HighlightSelectionDeps, input: SelectHighlightsInput): Promise<SelectHighlightsOutput> {
  const bounds = selectHighlights({ candidates: input.candidates, media: input.media, policy: { select: all => all } });
  if (bounds.status === "refused") return { status: "refused", reason: bounds.reason };
  if (!input.candidates.length) return { status: "no_selection", reason: "no U41 candidates" };
  const proposal = deps.models.proposeAutomatic(deps.request, deps.routes).result;
  if (proposal.status !== "assigned") {
    const why = [...new Set(proposal.rejections.map(r => r.reason))].join("; ") || "no routable model";
    return { status: "no_selection", reason: `automatic assignment unassigned (MR03 evidence required): ${why}` };
  }
  const admission = await deps.budget.admit(input.tenantId, { boundUSD: proposal.estimateUSD, route: "generation",
    sourceRef: `mr02/${proposal.route}/${proposal.modelId}/${proposal.costBasis}` });
  if (admission.status === "waiting_budget") return { status: "waiting_budget", reason: `budget: ${admission.reason}` };
  if (admission.status !== "reserved") return { status: "refused", reason: `budget: ${admission.reason}` };
  // A throwing call leaves the reservation held at its bound (the BK04 rule for unknown outcomes).
  const { picks, settlement } = await deps.model.select(proposal, input.candidates);
  await deps.budget.settle(admission.reservationId, settlement);
  const invalid = checkPicks(picks, input.candidates);
  if (invalid) return { status: "refused", reason: `model selection rejected: ${invalid}` };
  if (!picks.length) return { status: "no_selection", reason: "the assigned model selected no highlight" };
  const selected: SelectedHighlight[] = picks.map(p => ({ candidate: input.candidates.find(c => c.id === p.candidateId)!,
    playbackSeconds: p.playbackSeconds, selectionReason: p.reason.trim() }));
  const capture: CaptureFramesInput = { tenantId: input.tenantId, userId: input.userId, runId: input.runId,
    bundle: input.bundle, transcript: input.transcript, selected };
  const captureRequestId = `${CAPTURE_ACTION}/${await hashValue([capture, "lv07/v1"])}`;
  const result = await deps.host({ actionId: CAPTURE_ACTION, pluginId: CAPTURE_PLUGIN, tenantId: input.tenantId,
    requestId: captureRequestId, resourceRefs: [input.bundle, input.transcript], input: capture });
  return { status: "selected", selected, modelId: proposal.modelId, captureRequestId, capture: result };
}

// The idempotency key of one selection: the whole input. A replay through dispatchAction is
// answered from its audit row, so it makes no second model call and no second capture dispatch.
export async function selectionRequestId(input: SelectHighlightsInput): Promise<string> {
  return `media-highlight-selection.select/${await hashValue([input, "lv07/v1"])}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export function isSelectHighlightsInput(v: unknown): v is SelectHighlightsInput {
  if (!isRecord(v) || typeof v.tenantId !== "string" || !v.tenantId || typeof v.userId !== "string" || !v.userId
    || typeof v.runId !== "string" || !v.runId) return false;
  return sameTenantRef(v.bundle, v.tenantId) && sameTenantRef(v.transcript, v.tenantId)
    && isRecord(v.media) && typeof v.media.durationSeconds === "number"
    && Array.isArray(v.candidates) && v.candidates.every(c => isRecord(c) && typeof c.id === "string"
      && typeof c.startSeconds === "number" && typeof c.endSeconds === "number"
      && isRecord(c.transcriptRef) && c.transcriptRef.tenantId === v.tenantId && Array.isArray(c.signals));
}

const manifest: PluginManifest = { id: "media-highlight-selection", version: "0.1.0", contractVersion: "1",
  inputs: ["Transcript"], outputs: ["HighlightSet"], capabilities: ["read-source", "write-internal"],
  stages: { select: { kind: "llm", effort: "medium" }, capture: { kind: "code" } } };
export function selectHighlightsAction(deps: HighlightSelectionDeps): ActionRegistration<SelectHighlightsInput, SelectHighlightsOutput> {
  return { id: "media-highlight-selection.select", manifest, capabilities: manifest.capabilities, validateInput: isSelectHighlightsInput,
    inputTenant: input => input.tenantId, inputUser: input => input.userId, execute: input => produceHighlightSelection(deps, input) };
}
