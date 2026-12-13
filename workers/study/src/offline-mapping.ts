import { refKey, sameTenantRef, type ArtifactRef, type EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import {
  MAPPING_ALGORITHM, mapTranscriptToAnchors, type AttributedRecording, type MappingRunData,
} from "../../../packages/contracts/src/offline-mapping.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { TranscriptData } from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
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

export class OfflineMappingStore {
  constructor(private readonly deps: { objects: ObjectStorePort; vault: VaultStore; now: () => string; release: string }) {}

  async map(input: OfflineMapInput): Promise<OfflineMapOutput> {
    const transcript = await this.deps.vault.readRevision(input.transcript);
    if (!transcript || transcript.kind !== "Transcript") return { status: "refused", reason: "transcript revision not found" };
    const data = transcript.data as TranscriptData;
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

export function offlineMappingAction(store: OfflineMappingStore): ActionRegistration<OfflineMapInput, OfflineMapOutput> {
  return { id: "offline-mapping.map", manifest, capabilities: manifest.capabilities,
    validateInput: isInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.map(input) };
}
