import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { MediaBundleData, MediaOriginal, MediaProbePort } from "../../../packages/contracts/src/media.js";
import type {
  AttributedRecordingData, HandoffOfflineRecordingInput, HandoffOfflineRecordingOutput,
} from "../../../packages/contracts/src/offline-recording.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { OfflineUploadStore, attributedArtifactId, keysOnly, owned, recordingOwner } from "./offline-upload.js";

// U40's handoff into F3. Runs where the media runtime has ffprobe and a
// workdir (like U36's completion); attribution itself lives in
// offline-upload.ts so the gateway can run it without Node built-ins.

export interface OfflineHandoffDeps {
  vault: VaultStore; objects: ObjectStorePort; now(): string; release: string; probe: MediaProbePort; workdir: string;
}

// The bundle's item identity for an offline recording: its content, never an LMS item.
export const offlineItemId = (sha256: string): string => `offline-${sha256}`;

export class OfflineHandoffStore {
  private readonly attribution: OfflineUploadStore;
  constructor(private readonly deps: OfflineHandoffDeps) { this.attribution = new OfflineUploadStore(deps); }

  // Hand the attributed original to F3 as a local file: ffprobe, then a
  // MediaBundle that U37 extracts like a downloaded one. The bundle's
  // original part is the uploaded object itself, so the audio is not copied.
  async handoff(input: HandoffOfflineRecordingInput): Promise<HandoffOfflineRecordingOutput> {
    const { probe, workdir } = this.deps;
    const owner = await recordingOwner(input.tenantId, input.userId);
    const stored = await this.deps.vault.readRevision(input.attributed) as Artifact<AttributedRecordingData> | null;
    if (!stored || stored.tenantId !== input.tenantId || stored.kind !== "AttributedRecording"
      || stored.artifactId !== attributedArtifactId(owner, stored.data.original.sha256)
      || await this.deps.vault.headRevision(input.tenantId, stored.artifactId) !== stored.revisionId)
      return { status: "refused", reason: "attribution_required" };
    const { original, occurrence } = stored.data;
    const verified = await this.attribution.verifiedOriginal({ tenantId: input.tenantId, userId: input.userId, runId: input.runId,
      recording: stored.data.recording, selection: null });
    if (!verified || verified.data.objectKey !== original.objectKey) return { status: "refused", reason: "recording_unavailable" };
    const bytes = (await this.deps.objects.get(original.objectKey))!.body;
    let media: MediaOriginal | null = null, failure: string | null = null;
    const scratch = await mkdtemp(join(workdir, "u40-probe-"));
    try {
      const path = join(scratch, "original.wav");
      await writeFile(path, bytes);
      const outcome = await probe.probeFile(path);
      const base = { objectKey: original.objectKey, sha256: original.sha256, byteSize: original.byteSize };
      if (outcome.status === "ok")
        media = { ...base, durationSeconds: outcome.durationSeconds, formatName: outcome.formatName, probe: "ok" };
      else if (outcome.status === "capability_absent")
        media = { ...base, durationSeconds: null, formatName: null, probe: "capability_absent" };
      else failure = `probe found no readable duration: ${outcome.reason}`;
    } finally { await rm(scratch, { recursive: true, force: true }); }
    const detail: MediaBundleData = { itemId: offlineItemId(original.sha256), courseKey: occurrence.courseKey,
      contentId: original.sha256, original: media, audio: null, failure };
    const artifactId = `media-bundle/${detail.courseKey}/${detail.itemId}`;
    // U37 advances this same chain; a replay after extraction keeps that later head.
    const head = await this.deps.vault.readHead(input.tenantId, artifactId) as Artifact<MediaBundleData> | null;
    if (media && head?.data.original?.sha256 === original.sha256 && head.data.original.probe === media.probe)
      return { status: "handed_off", bundle: artifactRef(head), detail: head.data };
    const bundle = (await publishRevision(this.deps.vault, { schemaVersion: "1", tenantId: input.tenantId, artifactId,
      kind: "MediaBundle", courseKey: detail.courseKey,
      provenance: { state: "derived", method: "offline upload handoff (F4-R11 into F3)" }, state: failure ? "failed" : "partial",
      producer: { pluginId: "media-offline", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [artifactRef(stored)], evidenceRefs: [], data: detail }, () => this.deps.now())).ref;
    return failure ? { status: "failed", bundle, detail, reason: failure } : { status: "handed_off", bundle, detail };
  }

}

export function isHandoffOfflineRecordingInput(value: unknown): value is HandoffOfflineRecordingInput {
  return keysOnly(value, ["tenantId", "userId", "runId", "attributed"]) && owned(value)
    && sameTenantRef(value.attributed, value.tenantId);
}

const manifest: PluginManifest = {
  id: "media-offline", version: "0.1.0", contractVersion: "1",
  inputs: ["AttributedRecording"], outputs: ["MediaBundle"], capabilities: ["read-source", "write-internal"],
  stages: { handoff: { kind: "code" } },
};
export function handoffOfflineRecordingAction(store: OfflineHandoffStore):
  ActionRegistration<HandoffOfflineRecordingInput, HandoffOfflineRecordingOutput> {
  return { id: "media-offline.handoff", manifest, capabilities: manifest.capabilities,
    validateInput: isHandoffOfflineRecordingInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.handoff(input) };
}
