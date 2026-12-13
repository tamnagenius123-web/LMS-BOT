import { sameTenantRef } from "../../../../packages/contracts/src/artifacts.js";
import type { AudioChunkData, MediaBundleData } from "../../../../packages/contracts/src/media.js";
import type { SpeechChunk } from "../../../../packages/contracts/src/speech.js";
import { MAX_CHUNK_AUDIO_BYTES, type SpeechAudioPort } from "../../../../packages/providers/src/openrouter-speech.js";
import { VaultStore } from "../../../../packages/vault/src/vault-store.js";
import type { ObjectStorePort } from "../../../../packages/vault/src/object-store.js";
import { readStudentRecordingWindow } from "../student-recording-wav.js";

export function domainSpeechAudio(objects: ObjectStorePort): SpeechAudioPort {
  const vault = new VaultStore(objects);
  return { async readChunkAudio(chunk: SpeechChunk) {
    const owner = chunk.tenantId;
    if (!sameTenantRef(chunk.audio, owner) || !sameTenantRef(chunk.recording, owner)) throw new Error("invalid speech source");
    if (chunk.recording.artifactId.startsWith("recordings/")) return readStudentRecordingWindow(objects, chunk);
    const head = () => vault.readHeadEntry(owner, chunk.recording.artifactId);
    const bundle = (await head())?.artifact;
    if (bundle?.revisionId !== chunk.recording.revisionId || bundle?.kind !== "MediaBundle") throw new Error("stale speech source");
    const selected = (bundle.data as MediaBundleData).audio?.chunks.find(c => c.index === chunk.index);
    if (selected?.chunk.tenantId !== owner || selected.chunk.artifactId !== chunk.audio.artifactId
      || selected.chunk.revisionId !== chunk.audio.revisionId || selected.startSeconds !== chunk.offsetSeconds
      || selected.endSeconds - selected.startSeconds !== chunk.durationSeconds) throw new Error("speech chunk not in source");
    const record = await vault.readRevision(chunk.audio), data = record?.data as AudioChunkData | undefined;
    if (record?.kind !== "AudioChunk" || !data || data.sha256 !== selected.sha256 || data.byteSize !== selected.byteSize
      || data.index !== selected.index || data.startSeconds !== selected.startSeconds || data.endSeconds !== selected.endSeconds
      || data.byteSize <= 0 || data.byteSize > MAX_CHUNK_AUDIO_BYTES || !/^[a-f0-9]{64}$/.test(data.sha256)
      || data.objectKey !== "media-bytes/" + encodeURIComponent(owner) + "/" + data.sha256) throw new Error("invalid speech bytes");
    const source = await objects.get(data.objectKey);
    if (!source || source.body.byteLength !== data.byteSize) throw new Error("missing speech bytes");
    const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(source.body));
    const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
    if (hex !== data.sha256 || (await head())?.artifact.revisionId !== bundle.revisionId) throw new Error("speech source changed");
    return { bytes: source.body, format: "mp3" };
  } };
}
