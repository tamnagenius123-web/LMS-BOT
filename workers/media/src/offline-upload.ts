import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type {
  AttributedRecordingData, AttributeOfflineRecordingInput, AttributeOfflineRecordingOutput,
} from "../../../packages/contracts/src/offline-recording.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import { meetingOccurrence, timetableArtifactId, timetableTermFromKey, type Timetable }
  from "../../../packages/contracts/src/timetable.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Offline upload and course attribution (F4-R11, unit U40). The upload
// itself is #902's committed student `Recording` (PCM16 WAV, original
// provenance, content-addressed bytes). This store binds that exact original
// to the student's selected course and meeting occurrence, checked against
// the current U29 timetable. Nothing is copied: the attributed artifact
// names the original's object and hash so the audio stays traceable.

// No Node built-ins here: the gateway's upload route runs this store in the Worker.
export interface OfflineUploadDeps { vault: VaultStore; objects: ObjectStorePort; now(): string; release: string }

const sha256Hex = async (body: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(body))), b => b.toString(16).padStart(2, "0")).join("");
// Same owner derivation as the upload route, so only the uploader's own recording can be attributed.
export const recordingOwner = (tenantId: string, userId: string) => hashValue(["student-recording-owner", tenantId, userId]);
export const attributedArtifactId = (owner: string, sha256: string): string => `offline-recording/${owner}/${sha256}`;

interface RecordingData { objectKey: string; byteSize: number; totalSeconds: number; mimeType: string }

export class OfflineUploadStore {
  constructor(private readonly deps: OfflineUploadDeps) {}

  async attribute(input: AttributeOfflineRecordingInput): Promise<AttributeOfflineRecordingOutput> {
    const refuse = (reason: Extract<AttributeOfflineRecordingOutput, { status: "refused" }>["reason"]) =>
      ({ status: "refused", reason }) as const;
    const { selection } = input;
    const term = selection ? timetableTermFromKey(selection.courseKey) : null;
    if (!selection || term === null || !/^\d{4}-\d{2}-\d{2}$/.test(selection.date)) return refuse("selection_required");

    const original = await this.verifiedOriginal(input);
    if (!original) return refuse("recording_unavailable");

    const timetableId = timetableArtifactId("timetable", input.userId, term);
    const timetable = await this.deps.vault.readHead(input.tenantId, timetableId);
    if (!timetable || timetable.kind !== "Timetable") return refuse("timetable_unavailable");
    const occurrence = meetingOccurrence(timetable.data as Timetable, selection.courseKey, selection.date);
    if (!occurrence) return refuse("occurrence_not_in_timetable");

    const artifactId = attributedArtifactId(original.owner, original.data.sha256);
    const head = await this.deps.vault.readHead(input.tenantId, artifactId) as Artifact<AttributedRecordingData> | null;
    if (head) {
      const prior = head.data.occurrence;
      if (prior.courseKey !== occurrence.courseKey || prior.date !== occurrence.date) return refuse("attribution_conflict");
    }
    // A replay checked against an unchanged timetable keeps the stored revision:
    // the occurrence it was attributed to is the one the student chose.
    if (head && head.data.timetable.revisionId === timetable.revisionId)
      return { status: "attributed", attributed: artifactRef(head), replayed: true, detail: head.data };

    const data: AttributedRecordingData = { dedupKey: original.data.sha256, recording: artifactRef(input.recording),
      original: original.data, timetable: artifactRef(timetable), occurrence };
    const published = await publishRevision(this.deps.vault, { schemaVersion: "1", tenantId: input.tenantId,
      artifactId, kind: "AttributedRecording", courseKey: occurrence.courseKey,
      provenance: { state: "derived", method: "explicit upload plus course/meeting selection (F4-R11)" }, state: "complete",
      producer: { pluginId: "media-offline", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [artifactRef(input.recording), artifactRef(timetable)], evidenceRefs: [], data,
    }, () => this.deps.now());
    return { status: "attributed", attributed: published.ref, replayed: published.status === "already-committed", detail: data };
  }

  // The committed upload, verified: the caller's own, the current head, an
  // original, and its stored bytes still hash to the recorded content hash.
  async verifiedOriginal(input: AttributeOfflineRecordingInput) {
    const ref = input.recording;
    if (ref.tenantId !== input.tenantId || !/^[a-f0-9]{64}$/.test(ref.revisionId)) return null;
    const owner = await recordingOwner(input.tenantId, input.userId);
    if (ref.artifactId !== `recordings/${owner}/${ref.revisionId}`) return null;
    const head = await this.deps.vault.readHead(ref.tenantId, ref.artifactId);
    if (head?.kind !== "Recording" || head.revisionId !== ref.revisionId || head.contentHash !== ref.revisionId
      || head.state !== "complete" || head.provenance.state !== "original" || head.producer.pluginId !== "student-recording") return null;
    const meta = head.data as RecordingData;
    if (meta.mimeType !== "audio/wav" || meta.objectKey !== `student-recording-audio/${owner}/${ref.revisionId}`) return null;
    const bytes = await this.deps.objects.get(meta.objectKey);
    if (!bytes || bytes.body.length !== meta.byteSize || await sha256Hex(bytes.body) !== ref.revisionId) return null;
    return { owner, data: { objectKey: meta.objectKey, sha256: ref.revisionId, byteSize: meta.byteSize,
      totalSeconds: meta.totalSeconds, mimeType: "audio/wav" as const } };
  }
}

export const keysOnly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).every(key => keys.includes(key)) && keys.every(key => key in value);
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
export const owned = (input: Record<string, unknown>) => text(input.tenantId) && text(input.userId) && text(input.runId);

export function isAttributeOfflineRecordingInput(value: unknown): value is AttributeOfflineRecordingInput {
  if (!keysOnly(value, ["tenantId", "userId", "runId", "recording", "selection"]) || !owned(value)
    || !sameTenantRef(value.recording, value.tenantId)) return false;
  const selection = value.selection;
  return selection === null || (keysOnly(selection, ["courseKey", "date"])
    && typeof selection.courseKey === "string" && typeof selection.date === "string");
}
const manifest: PluginManifest = {
  id: "media-offline", version: "0.1.0", contractVersion: "1",
  inputs: ["Recording", "Timetable"], outputs: ["AttributedRecording"],
  capabilities: ["read-source", "write-internal"],
  stages: { attribute: { kind: "code" } },
};
export function attributeOfflineRecordingAction(store: OfflineUploadStore):
  ActionRegistration<AttributeOfflineRecordingInput, AttributeOfflineRecordingOutput> {
  return { id: "media-offline.attribute", manifest, capabilities: manifest.capabilities,
    validateInput: isAttributeOfflineRecordingInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.attribute(input) };
}
