import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AttributedRecordingData } from "../packages/contracts/src/offline-recording.js";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import { OfflineUploadStore, attributedArtifactId } from "../workers/media/src/offline-upload.js";

const tenantId = "app:" + "a".repeat(32), userId = tenantId, term = "2026-2";
const courseKey = courseKeyOf(term, "CSE101", "01");
// 2026-12-14 is a Monday; the course meets Monday and Wednesday.
const monday = "2026-12-14", tuesday = "2026-12-15", nextMonday = "2026-12-21";

function wav(sample: number): Uint8Array {
  const bytes = new Uint8Array(44 + 16000), view = new DataView(bytes.buffer);
  for (const [at, tag] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const) bytes.set(new TextEncoder().encode(tag), at);
  view.setUint32(4, bytes.length - 8, true); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 16000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  view.setUint32(40, 16000, true); bytes[44] = sample;
  return bytes;
}

async function fixture() {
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
  const store = new OfflineUploadStore({ vault, objects, now, release: "test" });
  const attribute = (recording: ArtifactRef, selection: { courseKey: string; date: string } | null, runId = "run-1") =>
    store.attribute({ tenantId, userId, runId, recording, selection });
  const artifacts = async (recording: ArtifactRef) => {
    const id = attributedArtifactId(owner, recording.revisionId);
    return { head: await vault.readHead(tenantId, id) as Artifact<AttributedRecordingData> | null };
  };
  return { objects, vault, owner, upload, attribute, artifacts };
}

test("U40 red: an upload with no course/meeting selection is refused and no attributed artifact exists", async () => {
  const f = await fixture(), recording = await f.upload(wav(1));
  assert.deepEqual(await f.attribute(recording, null), { status: "refused", reason: "selection_required" });
  assert.deepEqual(await f.attribute(recording, { courseKey: "", date: monday }), { status: "refused", reason: "selection_required" });
  assert.deepEqual(await f.attribute(recording, { courseKey, date: "" }), { status: "refused", reason: "selection_required" });
  assert.equal((await f.artifacts(recording)).head, null);
});

test("U40 red: a date that is not a meeting of the selected course is not an occurrence", async () => {
  const f = await fixture(), recording = await f.upload(wav(1));
  assert.deepEqual(await f.attribute(recording, { courseKey, date: tuesday }), { status: "refused", reason: "occurrence_not_in_timetable" });
  assert.deepEqual(await f.attribute(recording, { courseKey: courseKeyOf(term, "CSE999", "01"), date: monday }),
    { status: "refused", reason: "occurrence_not_in_timetable" });
  assert.deepEqual(await f.attribute(recording, { courseKey: courseKeyOf("2025-1", "CSE101", "01"), date: monday }),
    { status: "refused", reason: "timetable_unavailable" });
  assert.equal((await f.artifacts(recording)).head, null);
});

test("U40 green: a selected occurrence attributes the original audio, which re-opens with its course and meeting", async () => {
  const f = await fixture(), bytes = wav(7), recording = await f.upload(bytes);
  const result = await f.attribute(recording, { courseKey, date: monday });
  assert.equal(result.status, "attributed");
  if (result.status !== "attributed") return;
  assert.equal(result.replayed, false);
  const stored = await f.vault.readRevision(result.attributed) as Artifact<AttributedRecordingData>;
  assert.equal(stored.kind, "AttributedRecording");
  assert.equal(stored.courseKey, courseKey);
  assert.deepEqual(stored.data.occurrence, { courseKey, date: monday, dayOfWeek: "mon",
    meetings: [{ periodText: "3-4교시", room: "정보과학관 101" }] });
  assert.deepEqual(stored.data.recording, recording);
  assert.deepEqual(stored.inputRefs, [recording, stored.data.timetable]);
  // The original audio is preserved: the named object still holds the uploaded bytes.
  const original = await f.objects.get(stored.data.original.objectKey);
  assert.deepEqual(original?.body, bytes);
  assert.equal(stored.data.dedupKey, createHash("sha256").update(bytes).digest("hex"));
});

test("U40 red: a replayed upload creates no second artifact; a different selection for it is refused", async () => {
  const f = await fixture(), recording = await f.upload(wav(9));
  const first = await f.attribute(recording, { courseKey, date: monday });
  const written = await f.objects.list("");
  // The same bytes uploaded again are the same committed recording (content-addressed).
  const again = await f.upload(wav(9));
  assert.deepEqual(again, recording);
  const replay = await f.attribute(again, { courseKey, date: monday }, "run-2");
  assert.equal(replay.status, "attributed");
  if (first.status !== "attributed" || replay.status !== "attributed") return;
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.attributed, first.attributed);
  assert.deepEqual(await f.attribute(recording, { courseKey, date: nextMonday }), { status: "refused", reason: "attribution_conflict" });
  // Neither the replay nor the refused re-selection wrote anything: one artifact, one revision.
  assert.deepEqual(await f.objects.list(""), written);
  assert.equal((await f.artifacts(recording)).head!.revisionId, first.attributed.revisionId);
  const attributed = (await f.vault.listHeads(tenantId)).filter(ref => ref.artifactId.startsWith("offline-recording/"));
  assert.deepEqual(attributed, [first.attributed]);
});

test("U40 red: someone else's, tampered, or superseded recordings are not attributed", async () => {
  const f = await fixture(), recording = await f.upload(wav(3));
  const other = { ...recording, artifactId: `recordings/${"b".repeat(64)}/${recording.revisionId}` };
  assert.deepEqual(await f.attribute(other, { courseKey, date: monday }), { status: "refused", reason: "recording_unavailable" });
  const head = await f.vault.readHead(tenantId, recording.artifactId) as Artifact<{ objectKey: string }>;
  await f.objects.put(head.data.objectKey, wav(4));
  assert.deepEqual(await f.attribute(recording, { courseKey, date: monday }), { status: "refused", reason: "recording_unavailable" });
  assert.equal((await f.artifacts(recording)).head, null);
});
