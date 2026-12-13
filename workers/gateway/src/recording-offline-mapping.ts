import { artifactRef, refKey, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { MappingAttemptStatus } from "../../../packages/contracts/src/offline-mapping.js";
import type { AttributedRecordingData } from "../../../packages/contracts/src/offline-recording.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { attributedArtifactId } from "../../media/src/offline-upload.js";
import type { RollingStitch } from "../../media/src/stitch.js";

// U48.1: join a student upload to the U47 offline mapping. The transcribe
// route commits its final stitch here (the exact object the response returns:
// no copies, no derived fields), and both the transcribe and the attribute
// routes then ask the study worker to map the recording. Whichever lands
// second triggers the mapping; the study action records one attempt per
// input set, so a double trigger commits one revision.
//
// The stitch is stored as a RecordingTranscript, not an F3 Transcript: it has
// no course of its own until the student attributes it, and its segments are
// rolling windows. The study action reads it under the attribution.

export interface StudyBinding { fetch(request: Request): Promise<Response> }
export const recordingTranscriptId = (recording: ArtifactRef): string => recording.artifactId + "#transcript";

export async function commitRecordingTranscript(vault: VaultStore, recording: ArtifactRef, stitch: RollingStitch,
  now: () => string): Promise<ArtifactRef> {
  const published = await publishRevision(vault, {
    schemaVersion: "1", tenantId: recording.tenantId, artifactId: recordingTranscriptId(recording), kind: "RecordingTranscript",
    provenance: { state: "derived", method: "VX04 rolling stitch (#972)" }, state: stitch.status === "complete" ? "complete" : "partial",
    producer: { pluginId: "student-recording", version: "1", runId: recording.revisionId, release: "1" },
    inputRefs: [recording], evidenceRefs: [], data: stitch,
  }, now);
  return published.ref;
}

export type RecordingMappingStatus = MappingAttemptStatus | "not-attributed" | "no-transcript" | "unbound" | "unavailable";

export async function mapAttributedRecording(deps: {
  vault: VaultStore; study?: StudyBinding; owner: { tenantId: string; userId: string }; recording: ArtifactRef; now: () => string;
}): Promise<{ status: RecordingMappingStatus }> {
  const { vault, owner, recording } = deps;
  if (!deps.study) return { status: "unbound" };
  const ownerHash = await hashValue(["student-recording-owner", owner.tenantId, owner.userId]);
  const attribution = await vault.readHead(owner.tenantId, attributedArtifactId(ownerHash, recording.revisionId));
  const attributed = attribution?.kind === "AttributedRecording" ? attribution.data as AttributedRecordingData : null;
  if (!attribution || !attributed || refKey(attributed.recording) !== refKey(recording)) return { status: "not-attributed" };
  const transcript = await vault.readHead(owner.tenantId, recordingTranscriptId(recording));
  if (transcript?.kind !== "RecordingTranscript" || transcript.inputRefs.length !== 1 || refKey(transcript.inputRefs[0]!) !== refKey(recording))
    return { status: "no-transcript" };
  const transcriptRef = artifactRef(transcript);
  // A course has at most one meeting occurrence per date (U29), so the date names the meeting.
  const input = { ...owner, runId: "recording-mapping:" + await hashValue([refKey(transcriptRef), refKey(artifactRef(attribution))]),
    transcript: transcriptRef, recording: { recording, courseKey: attributed.occurrence.courseKey, meetingId: attributed.occurrence.date } };
  const response = await deps.study.fetch(new Request("https://study.internal/actions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...owner, requestId: "offline-mapping:" + crypto.randomUUID(), actionId: "offline-mapping.map-recording",
      pluginId: "offline-mapping", resourceRefs: [transcriptRef, recording], input }),
  }));
  const result = await response.json().catch(() => null) as { ok?: boolean; value?: { status?: unknown } } | null;
  const status = result?.ok ? result.value?.status : undefined;
  return { status: status === "mapped" || status === "no-material" || status === "failed" ? status : "unavailable" };
}
