import { refKey, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { SpeechChunk } from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { planRollingWindows, type RollingWindow } from "../../../packages/providers/src/rolling-transcription.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { isAppTenant } from "./durable/authority-scope.js";

export const MAX_RECORDING_BYTES = 8 * 1024 * 1024, MAX_RECORDING_SECONDS = 120;

export function recordingLayout(bytes: Uint8Array) {
  const invalid = () => null;
  if (bytes.length < 44) return invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE" || view.getUint32(4, true) !== bytes.length - 8) return invalid();
  let frameSize = 0, rate = 0, dataSize = 0, dataStart = 0, formatSeen = false, dataSeen = false;
  for (let at = 12; at < bytes.length;) {
    if (at + 8 > bytes.length) return invalid();
    const kind = tag(at), size = view.getUint32(at + 4, true), start = at + 8, end = start + size;
    if (end + (size % 2) > bytes.length) return invalid();
    if (kind === "fmt ") {
      if (formatSeen || size !== 16 || view.getUint16(start, true) !== 1) return invalid();
      formatSeen = true;
      const channels = view.getUint16(start + 2, true);
      rate = view.getUint32(start + 4, true); frameSize = channels * 2;
      if (![1, 2].includes(channels) || rate < 8000 || rate > 48000
          || view.getUint16(start + 14, true) !== 16 || view.getUint16(start + 12, true) !== frameSize
          || view.getUint32(start + 8, true) !== rate * frameSize) return invalid();
    } else if (kind === "data") {
      if (dataSeen) return invalid();
      dataSeen = true; dataSize = size; dataStart = start;
    }
    at = end + (size % 2);
  }
  if (!formatSeen || !dataSeen || !dataSize || dataSize % frameSize) return invalid();
  const seconds = dataSize / frameSize / rate;
  return { seconds, channels: frameSize / 2, rate, frameSize, dataStart, dataSize };
}


export async function recordingOwnedBy(recording: ArtifactRef, tenant: string) {
  if (!isAppTenant(tenant) || recording.tenantId !== tenant || !/^[a-f0-9]{64}$/.test(recording.revisionId)) return false;
  const owner = await hashValue(["student-recording-owner", tenant, tenant]);
  return recording.artifactId === "recordings/" + owner + "/" + recording.revisionId;
}

export function recordingChunk(recording: ArtifactRef, window: RollingWindow): SpeechChunk {
  return { tenantId: recording.tenantId, recording, index: window.index,
    durationSeconds: window.durationSeconds, offsetSeconds: window.offsetSeconds,
    audio: { ...recording, artifactId: recording.artifactId + "#window-" + window.index } };
}

/** Resolve only a current personal upload. The paid adapter supplies the container, not the browser. */
export async function readStudentRecordingWindow(objects: ObjectStorePort, chunk: SpeechChunk): Promise<{ bytes: Uint8Array; format: "wav" }> {
  const { recording } = chunk;
  if (!await recordingOwnedBy(recording, chunk.tenantId)) throw new Error("invalid recording owner");
  const vault = new VaultStore(objects);
  const head = await vault.readHead(recording.tenantId, recording.artifactId);
  if (head?.kind !== "Recording" || head.revisionId !== recording.revisionId || head.contentHash !== recording.revisionId
      || head.state !== "complete" || head.producer.pluginId !== "student-recording") throw new Error("recording unavailable");
  const meta = head.data as { objectKey: string; byteSize: number; totalSeconds: number; mimeType: string };
  const objectKey = "student-recording-audio/" + recording.artifactId.slice("recordings/".length);
  if (meta.objectKey !== objectKey || meta.mimeType !== "audio/wav" || !Number.isSafeInteger(meta.byteSize)
      || meta.byteSize > MAX_RECORDING_BYTES || meta.byteSize < 44) throw new Error("invalid recording");
  const source = await objects.get(objectKey);
  if (!source || source.body.length !== meta.byteSize) throw new Error("recording bytes unavailable");
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(source.body));
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  const pcm = recordingLayout(source.body);
  if (hash !== recording.revisionId || !pcm || pcm.seconds !== meta.totalSeconds || pcm.seconds > MAX_RECORDING_SECONDS)
    throw new Error("recording changed");
  const window = planRollingWindows(pcm.seconds)[chunk.index];
  if (!window || window.offsetSeconds !== chunk.offsetSeconds || window.durationSeconds !== chunk.durationSeconds
      || refKey(recordingChunk(recording, window).audio) !== refKey(chunk.audio)) throw new Error("invalid recording window");
  const start = Math.round(window.offsetSeconds * pcm.rate) * pcm.frameSize;
  const size = Math.round(window.durationSeconds * pcm.rate) * pcm.frameSize;
  const bytes = new Uint8Array(44 + size), view = new DataView(bytes.buffer);
  for (const [at, tag] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const)
    bytes.set(new TextEncoder().encode(tag), at);
  view.setUint32(4, bytes.length - 8, true); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, pcm.channels, true); view.setUint32(24, pcm.rate, true);
  view.setUint32(28, pcm.rate * pcm.frameSize, true); view.setUint16(32, pcm.frameSize, true);
  view.setUint16(34, 16, true); view.setUint32(40, size, true);
  bytes.set(source.body.subarray(pcm.dataStart + start, pcm.dataStart + start + size), 44);
  if (await vault.headRevision(recording.tenantId, recording.artifactId) !== recording.revisionId) throw new Error("recording changed");
  return { bytes, format: "wav" };
}
