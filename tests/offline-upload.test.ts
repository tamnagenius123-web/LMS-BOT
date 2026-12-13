import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { AttributedRecordingData } from "../packages/contracts/src/offline-recording.js";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { courseKey, fixture, monday, tenantId, term, wav } from "./offline-upload-fixture.js";

const tuesday = "2026-12-15", nextMonday = "2026-12-21";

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
