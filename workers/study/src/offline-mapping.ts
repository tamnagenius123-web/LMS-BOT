import { refKey, sameTenantRef, type ArtifactRef, type EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import { ModelFault, PaidOutcomeUnknown } from "../../../packages/contracts/src/model.js";
import {
  MAPPING_ALGORITHM, acceptTextbookTypos, mapTranscriptToAnchors, type AttributedRecording, type MappingAttemptData,
  type MappingAttemptStatus, type MappingRunData, type MappingTranscript, type TextbookTypoPort,
} from "../../../packages/contracts/src/offline-mapping.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { TranscriptData } from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { latestAnchoredMaterials } from "../../../packages/vault/src/course-materials.js";
import type { MaterialAnchor } from "../../../packages/contracts/src/material-anchors.js";
import { MaterialAnchorStore } from "../../../packages/vault/src/material-anchors.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// offline-mapping.map (U47): maps an attributed recording's committed
// transcript onto the U46 anchors of the selected material revisions and
// publishes one MappingResult artifact. The artifact identity comes from the
// transcript and the material set, and its revision from the content, so a
// rerun over the same inputs commits nothing new. Inputs stay traceable:
// the artifact cites the transcript and material revisions it read.

export interface OfflineMapInput {
  tenantId: string; userId: string; runId: string;
  transcript: ArtifactRef; recording: AttributedRecording; materials: readonly ArtifactRef[];
}
export type OfflineMapOutput =
  | { status: "mapped"; mapping: ArtifactRef; publication: "committed" | "already-committed"; mapped: number; unresolved: number }
  | { status: "refused"; reason: string };

const manifest: PluginManifest = {
  id: "offline-mapping", version: "0.1.0", contractVersion: "1",
  inputs: ["Transcript", "MaterialAnchor"], outputs: ["MappingResult"],
  capabilities: ["read-source", "write-internal"],
  stages: { align: { kind: "code" } },
};

const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

function isInput(input: unknown): input is OfflineMapInput {
  if (typeof input !== "object" || input === null) return false;
  const i = input as Record<string, unknown>, r = i.recording as Record<string, unknown> | undefined;
  return text(i.tenantId) && text(i.userId) && text(i.runId) && sameTenantRef(i.transcript, i.tenantId)
    && typeof r === "object" && r !== null && sameTenantRef(r.recording, i.tenantId)
    && typeof r.courseKey === "string" && typeof r.meetingId === "string"
    && Array.isArray(i.materials) && i.materials.length > 0 && i.materials.every(m => sameTenantRef(m, i.tenantId));
}

// offline-mapping.map-recording (U48.1): the trigger-facing entry. It reads the
// course's current collected material anchors itself and records one attempt
// for the recording either way: mapped (delegating to map above), no-material
// when the course has no anchored material, or failed with the refusal.
export interface MapRecordingInput { tenantId: string; userId: string; runId: string; transcript: ArtifactRef; recording: AttributedRecording }
export type MapRecordingOutput =
  | { status: MappingAttemptStatus; attempt: ArtifactRef; publication: "committed" | "already-committed"; mapping: ArtifactRef | null }
  | { status: "refused"; reason: string };

export const mappingAttemptArtifactId = async (recording: ArtifactRef): Promise<string> =>
  "offline-mapping-attempt:" + await hashValue(["offline-mapping-attempt", refKey(recording)]);

function isRecordingInput(input: unknown): input is MapRecordingInput {
  if (typeof input !== "object" || input === null) return false;
  const i = input as Record<string, unknown>, r = i.recording as Record<string, unknown> | undefined;
  return text(i.tenantId) && text(i.userId) && text(i.runId) && sameTenantRef(i.transcript, i.tenantId)
    && typeof r === "object" && r !== null && sameTenantRef(r.recording, i.tenantId) && text(r.courseKey) && text(r.meetingId);
}

export class OfflineMappingStore {
  // typos: the U48.2 reasoning stage. Unbound in production until its task type is admitted (ROUND5_DELTA section 1.3):
  // every run then records typoReview "not-enabled" and proposes no typo.
  constructor(private readonly deps: { objects: ObjectStorePort; vault: VaultStore; now: () => string; release: string;
    typos?: TextbookTypoPort }) {}

  // The course's current collected materials that have anchors, for this student only: U46.1's
  // owner-scoped read (each material at its head revision, and only while that head is anchored).
  async currentMaterials(owner: { tenantId: string; userId: string }, courseKey: string): Promise<ArtifactRef[]> {
    return (await latestAnchoredMaterials(this.deps.vault, owner, courseKey)).map(entry => entry.material);
  }

  async mapRecording(input: MapRecordingInput): Promise<MapRecordingOutput> {
    const transcript = await this.deps.vault.readRevision(input.transcript);
    if (!transcript || transcript.tenantId !== input.tenantId || !["Transcript", "RecordingTranscript"].includes(transcript.kind))
      return { status: "refused", reason: "transcript revision not found" };
    if (!transcript.inputRefs.some(ref => refKey(ref) === refKey(input.recording.recording)))
      return { status: "refused", reason: "transcript does not cite this recording" };
    // A student upload's stitch carries no course of its own: it is read under the attribution that cites it.
    const data: MappingTranscript = transcript.kind === "Transcript" ? transcript.data as TranscriptData
      : { courseKey: input.recording.courseKey, segments: (transcript.data as { segments: MappingTranscript["segments"] }).segments };
    const materials = await this.currentMaterials({ tenantId: input.tenantId, userId: input.userId }, input.recording.courseKey);
    let attempt: Omit<MappingAttemptData, "recording" | "transcript" | "materials">;
    if (materials.length === 0) attempt = { status: "no-material", mapping: null, reason: null };
    else {
      const out = await this.mapResolved({ ...input, materials }, data);
      attempt = out.status === "mapped" ? { status: "mapped", mapping: out.mapping, reason: null }
        : { status: "failed", mapping: null, reason: out.reason };
    }
    const record: MappingAttemptData = { recording: input.recording, transcript: input.transcript, materials, ...attempt };
    const published = await publishRevision(this.deps.vault, {
      schemaVersion: "1", tenantId: input.tenantId, artifactId: await mappingAttemptArtifactId(input.recording.recording),
      kind: "MappingAttempt", courseKey: input.recording.courseKey,
      provenance: { state: "derived", method: MAPPING_ALGORITHM }, state: "complete",
      producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
      inputRefs: [input.transcript, ...materials, ...(record.mapping ? [record.mapping] : [])], evidenceRefs: [], data: record,
    }, this.deps.now);
    return { status: record.status, attempt: published.ref, publication: published.status, mapping: record.mapping };
  }

  async map(input: OfflineMapInput): Promise<OfflineMapOutput> {
    const transcript = await this.deps.vault.readRevision(input.transcript);
    if (!transcript || transcript.kind !== "Transcript") return { status: "refused", reason: "transcript revision not found" };
    return this.mapResolved(input, transcript.data as TranscriptData);
  }

  private reviewTypos(input: OfflineMapInput, run: MappingRunData, anchors: readonly MaterialAnchor[]) {
    return reviewTyposFor(this.deps.typos, input, run, anchors);
  }

  private async mapResolved(input: OfflineMapInput, data: MappingTranscript): Promise<OfflineMapOutput> {
    const store = new MaterialAnchorStore(this.deps.objects, input.tenantId);
    const anchors = [];
    for (const material of input.materials) {
      const cut = await store.forMaterial(material);
      if (cut.length === 0) return { status: "refused", reason: "a selected material revision has no anchors" };
      anchors.push(...cut);
    }
    let run: MappingRunData;
    try { run = mapTranscriptToAnchors(input.transcript, data, input.recording, anchors); }
    catch (error) { return { status: "refused", reason: (error as Error).message }; }
    const materialKeys = input.materials.map(refKey).sort();
    const artifactId = "offline-mapping:" + await hashValue([input.transcript.artifactId, input.transcript.revisionId, materialKeys]);
    // U48.4 read-before-ask: when the stored head already holds this same deterministic mapping with a typo answer,
    // reuse it, so one mapping revision never pays for the typo stage twice. Only a run without an answer asks again.
    const head = await this.deps.vault.readHead(input.tenantId, artifactId);
    const prior = head?.kind === "MappingResult" ? head.data as MappingRunData : null;
    run = prior?.typoReview === "checked" && deterministic(prior) === deterministic(run)
      ? { ...run, results: prior.results, typoReview: "checked" } : await this.reviewTypos(input, run, anchors);
    const evidenceRefs: EvidenceRef[] = run.results.flatMap(result => result.primary ? [
      { ...input.transcript, anchor: { kind: "time", startSeconds: result.span.startSeconds, endSeconds: result.span.endSeconds } },
      { ...result.primary.material, anchor: result.primary.page === null ? { kind: "body" } : { kind: "page", page: result.primary.page } },
    ] : []);
    const published = await publishRevision(this.deps.vault, {
      schemaVersion: "1", tenantId: input.tenantId, artifactId, kind: "MappingResult", courseKey: input.recording.courseKey,
      provenance: { state: "derived", method: MAPPING_ALGORITHM }, state: "complete",
      producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
      inputRefs: [input.transcript, ...run.materials], evidenceRefs, data: run,
    }, this.deps.now);
    const mapped = run.results.filter(r => r.state === "mapped").length;
    return { status: "mapped", mapping: published.ref, publication: published.status, mapped, unresolved: run.results.length - mapped };
  }
}

// The mapping without its typo stage's answer, for comparing a stored run with a fresh one.
const deterministic = (run: MappingRunData): string => JSON.stringify({ ...run, typoReview: null,
  results: run.results.map(r => ({ ...r, textbookTypos: [] })) });

// U48.2: ask the typo stage about each mapped span (its verbatim speech and its anchored block) and keep only proposals
// that quote that block verbatim. The mapping itself never depends on the stage: a failure publishes it without typos.
async function reviewTyposFor(port: TextbookTypoPort | undefined, input: OfflineMapInput, run: MappingRunData,
  anchors: readonly MaterialAnchor[]): Promise<MappingRunData> {
  if (!port) return { ...run, typoReview: "not-enabled" };
  const blocks = new Map(anchors.map(a => [a.anchorId, { blockIndex: a.block.index, page: a.page, text: a.block.text }]));
  const spans = run.results.flatMap(r => r.state === "mapped" && r.primary && blocks.has(r.primary.anchorId) ? [{
    segmentIndex: r.span.segmentIndex, lecturerSpeech: r.lecturerSpeech, anchorId: r.primary.anchorId,
    materialText: blocks.get(r.primary.anchorId)!.text, page: r.primary.page }] : []);
  if (spans.length === 0) return { ...run, typoReview: "checked" };
  try {
    const reply = await port.propose({ tenantId: input.tenantId, userId: input.userId, runId: input.runId, spans });
    if (reply.status === "no-student-key") return { ...run, typoReview: "no-student-key" };
    return { ...run, results: acceptTextbookTypos(run.results, reply, blocks), typoReview: "checked" };
  } catch (error) {
    // A refusal before dispatch sent nothing: a later run asks again. An outcome that may have reached the provider
    // (PaidOutcomeUnknown) is not a wait.
    const waited = error instanceof ModelFault && error.code === "budget_wait" && !(error instanceof PaidOutcomeUnknown);
    return { ...run, typoReview: waited ? "budget-wait" : "failed" };
  }
}

export function offlineMappingAction(store: OfflineMappingStore): ActionRegistration<OfflineMapInput, OfflineMapOutput> {
  return { id: "offline-mapping.map", manifest, capabilities: manifest.capabilities,
    validateInput: isInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.map(input) };
}

export function mapRecordingAction(store: OfflineMappingStore): ActionRegistration<MapRecordingInput, MapRecordingOutput> {
  return { id: "offline-mapping.map-recording", manifest, capabilities: manifest.capabilities,
    validateInput: isRecordingInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.mapRecording(input) };
}
