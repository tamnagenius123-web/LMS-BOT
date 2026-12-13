import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { MediaBundleData, MediaOriginal, MediaProbePort } from "../../../packages/contracts/src/media.js";
import type {
  AttributedRecordingData, AttributeOfflineRecordingInput, AttributeOfflineRecordingOutput,
  HandoffOfflineRecordingInput, HandoffOfflineRecordingOutput,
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

// The handoff needs the runtime's ffprobe and a local workdir; attribution needs neither.
export interface OfflineUploadDeps {
  vault: VaultStore; objects: ObjectStorePort; now(): string; release: string;
  probe?: MediaProbePort; workdir?: string;
}

const sha256Hex = (body: Uint8Array): string => createHash("sha256").update(body).digest("hex");
// Same owner derivation as the upload route, so only the uploader's own recording can be attributed.
const recordingOwner = (tenantId: string, userId: string) => hashValue(["student-recording-owner", tenantId, userId]);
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

    const original = await this.original(input);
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

  // Hand the attributed original to F3 as a local file: ffprobe, then a
  // MediaBundle that U37 extracts like a downloaded one. The bundle's
  // original part is the uploaded object itself, so the audio is not copied.
  async handoff(input: HandoffOfflineRecordingInput): Promise<HandoffOfflineRecordingOutput> {
    const { probe, workdir } = this.deps;
    if (!probe || !workdir) throw new Error("offline handoff needs the media probe and a workdir");
    const owner = await recordingOwner(input.tenantId, input.userId);
    const stored = await this.deps.vault.readRevision(input.attributed) as Artifact<AttributedRecordingData> | null;
    if (!stored || stored.tenantId !== input.tenantId || stored.kind !== "AttributedRecording"
      || stored.artifactId !== attributedArtifactId(owner, stored.data.original.sha256)
      || await this.deps.vault.headRevision(input.tenantId, stored.artifactId) !== stored.revisionId)
      return { status: "refused", reason: "attribution_required" };
    const { original, occurrence } = stored.data;
    const verified = await this.original({ tenantId: input.tenantId, userId: input.userId, runId: input.runId,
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

  // The committed upload, verified: the caller's own, the current head, an
  // original, and its stored bytes still hash to the recorded content hash.
  private async original(input: AttributeOfflineRecordingInput) {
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
    if (!bytes || bytes.body.length !== meta.byteSize || sha256Hex(bytes.body) !== ref.revisionId) return null;
    return { owner, data: { objectKey: meta.objectKey, sha256: ref.revisionId, byteSize: meta.byteSize,
      totalSeconds: meta.totalSeconds, mimeType: "audio/wav" as const } };
  }
}

// The bundle's item identity for an offline recording: its content, never an LMS item.
export const offlineItemId = (sha256: string): string => `offline-${sha256}`;

const keysOnly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
  && Object.keys(value).every(key => keys.includes(key)) && keys.every(key => key in value);
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const owned = (input: Record<string, unknown>) => text(input.tenantId) && text(input.userId) && text(input.runId);

export function isAttributeOfflineRecordingInput(value: unknown): value is AttributeOfflineRecordingInput {
  if (!keysOnly(value, ["tenantId", "userId", "runId", "recording", "selection"]) || !owned(value)
    || !sameTenantRef(value.recording, value.tenantId)) return false;
  const selection = value.selection;
  return selection === null || (keysOnly(selection, ["courseKey", "date"])
    && typeof selection.courseKey === "string" && typeof selection.date === "string");
}
export function isHandoffOfflineRecordingInput(value: unknown): value is HandoffOfflineRecordingInput {
  return keysOnly(value, ["tenantId", "userId", "runId", "attributed"]) && owned(value)
    && sameTenantRef(value.attributed, value.tenantId);
}

const manifest: PluginManifest = {
  id: "media-offline", version: "0.1.0", contractVersion: "1",
  inputs: ["Recording", "Timetable", "AttributedRecording"], outputs: ["AttributedRecording", "MediaBundle"],
  capabilities: ["read-source", "write-internal"],
  stages: { attribute: { kind: "code" }, handoff: { kind: "code" } },
};
export function attributeOfflineRecordingAction(store: OfflineUploadStore):
  ActionRegistration<AttributeOfflineRecordingInput, AttributeOfflineRecordingOutput> {
  return { id: "media-offline.attribute", manifest, capabilities: manifest.capabilities,
    validateInput: isAttributeOfflineRecordingInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.attribute(input) };
}
export function handoffOfflineRecordingAction(store: OfflineUploadStore):
  ActionRegistration<HandoffOfflineRecordingInput, HandoffOfflineRecordingOutput> {
  return { id: "media-offline.handoff", manifest, capabilities: manifest.capabilities,
    validateInput: isHandoffOfflineRecordingInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.handoff(input) };
}
