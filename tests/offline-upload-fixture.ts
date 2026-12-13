import { createHash } from "node:crypto";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AttributedRecordingData } from "../packages/contracts/src/offline-recording.js";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { hashValue } from "../packages/core/src/collection.js";
import type { MediaProbePort } from "../packages/contracts/src/media.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import { OfflineUploadStore, attributedArtifactId } from "../workers/media/src/offline-upload.js";

// U40 fixture: a synced U29 timetable and #902-shaped committed uploads.
export const tenantId = "app:" + "a".repeat(32), userId = tenantId, term = "2026-2";
export const courseKey = courseKeyOf(term, "CSE101", "01");
// 2026-12-14 is a Monday; the course meets Monday and Wednesday.
export const monday = "2026-12-14";

export function wav(sample: number, seconds = 1): Uint8Array {
  const size = Math.round(seconds * 8000) * 2;
  const bytes = new Uint8Array(44 + size), view = new DataView(bytes.buffer);
  for (const [at, tag] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const) bytes.set(new TextEncoder().encode(tag), at);
  view.setUint32(4, bytes.length - 8, true); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 16000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  view.setUint32(40, size, true); bytes[44] = sample;
  return bytes;
}

export async function fixture(handoff?: { probe: MediaProbePort; workdir: string }) {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects), now = () => "2026-12-13T00:00:00.000Z";
  await new TimetableStore(vault, { now, release: "test" }).sync({ tenantId, userId, syncId: "sync-1", term,
    capture: { sourceLocator: "fixture:timetable", records: [{ courseCode: "CSE101", title: "자료구조", section: "01",
      meetings: [{ dayOfWeek: "mon", periodText: "3-4교시", room: "정보과학관 101" },
        { dayOfWeek: "wed", periodText: "5교시", room: "정보과학관 101" }] }] }, mappings: [] });
  const owner = await hashValue(["student-recording-owner", tenantId, userId]);
  // The committed upload exactly as #902's route stores it.
  const upload = async (bytes: Uint8Array): Promise<ArtifactRef> => {
    const sha = createHash("sha256").update(bytes).digest("hex"), objectKey = `student-recording-audio/${owner}/${sha}`;
    await objects.putIfMatch(objectKey, bytes, null);
    const ref = { tenantId, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
    await vault.putArtifact({ ...ref, schemaVersion: "1", kind: "Recording", observedAt: now(), contentHash: sha,
      provenance: { state: "original", sourceLocator: "student-recording:" + sha }, state: "complete",
      producer: { pluginId: "student-recording", version: "1", runId: "r", release: "1" }, inputRefs: [], evidenceRefs: [],
      data: { objectKey, byteSize: bytes.length, totalSeconds: 1, mimeType: "audio/wav" } });
    await vault.commitHead(ref, null);
    return ref;
  };
  const store = new OfflineUploadStore({ vault, objects, now, release: "test", ...handoff });
  const attribute = (recording: ArtifactRef, selection: { courseKey: string; date: string } | null, runId = "run-1") =>
    store.attribute({ tenantId, userId, runId, recording, selection });
  const artifacts = async (recording: ArtifactRef) => {
    const id = attributedArtifactId(owner, recording.revisionId);
    return { head: await vault.readHead(tenantId, id) as Artifact<AttributedRecordingData> | null };
  };
  return { objects, vault, owner, store, now, upload, attribute, artifacts };
}

