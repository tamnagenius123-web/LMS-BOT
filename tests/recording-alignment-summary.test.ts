import assert from "node:assert/strict";
import test from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { MappingAttemptData, MappingRunData } from "../packages/contracts/src/offline-mapping.js";
import { hashValue } from "../packages/core/src/collection.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { recordingTranscriptId } from "../workers/gateway/src/recording-offline-mapping.js";
import { handleStudentRecordingAlignment } from "../workers/gateway/src/student-recording-alignment.js";
import { attributedArtifactId } from "../workers/media/src/offline-upload.js";
import { mappingAttemptArtifactId } from "../workers/study/src/offline-mapping.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U48.1 S3: the alignment route also summarises each of the student's
// attributed recordings for the live 복습 노트 block: pending, no-material,
// failed or mapped (with the primary page and the unresolved count).
const tenantId = "app:" + "7".repeat(32), userId = tenantId, now = () => "2026-12-14T00:00:00.000Z";
const session = { tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };

async function seeded() {
  const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket));
  const owner = await hashValue(["student-recording-owner", tenantId, userId]);
  const draft = (artifactId: string, kind: string, courseKey: string, data: unknown) => ({ schemaVersion: "1" as const, tenantId, artifactId,
    kind, courseKey, state: "complete" as const, provenance: { state: "derived" as const, method: "fixture" },
    producer: { pluginId: "fixture", version: "1", runId: "r", release: "fixture" }, inputRefs: [], evidenceRefs: [], data });
  const recording = async (digit: string, courseKey: string, state: "untranscribed" | "transcribed" | MappingAttemptData["status"],
    section?: { heading: string; page: number | null; anchorId: string }, typoReview?: MappingRunData["typoReview"]) => {
    const sha = digit.repeat(64), ref: ArtifactRef = { tenantId, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
    await publishRevision(vault, draft(attributedArtifactId(owner, sha), "AttributedRecording", courseKey, { recording: ref,
      occurrence: { courseKey, date: "2026-12-14", dayOfWeek: "mon", meetings: [] } }), now);
    if (state === "untranscribed") return;
    const transcript = (await publishRevision(vault, { ...draft(recordingTranscriptId(ref), "RecordingTranscript", courseKey, {}),
      inputRefs: [ref] }, now)).ref;
    if (state === "transcribed") return;
    let mapping: ArtifactRef | null = null;
    if (state === "mapped") {
      const run: MappingRunData = { algorithm: "bigram-containment/v1", transcript, recording: { recording: ref, courseKey, meetingId: "2026-12-14" },
        materials: [], results: [
          { span: { segmentIndex: 0, startSeconds: 0, endSeconds: 30 }, state: "unresolved", primary: null, candidates: [],
            unresolvedReason: "no-defensible-anchor", repeatOfSegment: null, lecturerSpeech: "점심", materialText: null, sttCorrections: [], textbookTypos: [] },
          { span: { segmentIndex: 1, startSeconds: 30, endSeconds: 60 }, state: "mapped", primary: { anchorId: "a", edition: "collected",
            material: { tenantId, artifactId: "m", revisionId: "1" }, page: 4, blockIndex: 0, score: 1, ...(section ? { section } : {}) }, candidates: [],
            unresolvedReason: null, repeatOfSegment: null, lecturerSpeech: "스택", materialText: "스택", sttCorrections: [], textbookTypos: [] }],
        ...(typoReview ? { typoReview } : {}) };
      mapping = (await publishRevision(vault, draft("offline-mapping:" + digit, "MappingResult", courseKey, run), now)).ref;
    }
    const attempt: MappingAttemptData = { recording: { recording: ref, courseKey, meetingId: "2026-12-14" }, transcript, materials: [],
      status: state, mapping, reason: state === "failed" ? "transcript and recording belong to different courses" : null };
    await publishRevision(vault, draft(await mappingAttemptArtifactId(ref), "MappingAttempt", courseKey, attempt), now);
  };
  const read = async () => {
    const response = await handleStudentRecordingAlignment(new Request("https://fixture.invalid/api/student/recordings/alignment",
      { headers: { cookie: "__Host-lms-session=" + "x".repeat(32) } }), { readSession: async () => session }, bucket, new SqliteAudit(db.sql));
    assert.equal(response.status, 200);
    const body = await response.json();
    return body as { recordings: { courseKey: string; date: string; state: string; page?: number | null; unresolved?: number; section?: unknown }[];
      runs: { run: { recording: { courseKey: string }; typoReview?: string } }[] };
  };
  return { recording, read };
}

test("each attributed recording reads as pending, no-material, failed or mapped with its page and unresolved count", async () => {
  const s = await seeded();
  assert.deepEqual((await s.read()).recordings, []);
  await s.recording("1", "2026-2/A101/01", "untranscribed");
  await s.recording("2", "2026-2/B101/01", "transcribed");
  await s.recording("3", "2026-2/C101/01", "no-material");
  await s.recording("4", "2026-2/D101/01", "failed");
  await s.recording("5", "2026-2/E101/01", "mapped");
  const byCourse = new Map((await s.read()).recordings.map(r => [r.courseKey, r]));
  assert.deepEqual([...byCourse.keys()].sort(), ["2026-2/A101/01", "2026-2/B101/01", "2026-2/C101/01", "2026-2/D101/01", "2026-2/E101/01"]);
  assert.equal(byCourse.get("2026-2/A101/01")!.state, "awaiting-transcript");
  assert.equal(byCourse.get("2026-2/B101/01")!.state, "pending");
  assert.equal(byCourse.get("2026-2/C101/01")!.state, "no-material");
  assert.equal(byCourse.get("2026-2/D101/01")!.state, "failed");
  assert.deepEqual(byCourse.get("2026-2/E101/01"), { recording: "5".repeat(64), courseKey: "2026-2/E101/01", date: "2026-12-14",
    state: "mapped", page: 4, section: null, unresolved: 1 });
  // The refusal text stays server-side.
  assert.ok(!JSON.stringify(await s.read()).includes("different courses"));
});

test("U46.2: a mapped recording names the section its first mapped span sits under, with the heading's page", async () => {
  const s = await seeded();
  await s.recording("6", "2026-2/F101/01", "mapped", { heading: "3장 스택", page: 2, anchorId: "h" });
  assert.deepEqual((await s.read()).recordings.find(r => r.courseKey === "2026-2/F101/01"), { recording: "6".repeat(64),
    courseKey: "2026-2/F101/01", date: "2026-12-14", state: "mapped", page: 4, section: { heading: "3장 스택", page: 2 }, unresolved: 1 });
});

test("U48.2: each served run says whether the typo stage ran; a run stored before it reads as not enabled", async () => {
  const s = await seeded();
  await s.recording("7", "2026-2/G101/01", "mapped");
  await s.recording("8", "2026-2/H101/01", "mapped", undefined, "no-student-key");
  const runs = new Map((await s.read()).runs.map(r => [r.run.recording.courseKey, r.run.typoReview]));
  assert.deepEqual([runs.get("2026-2/G101/01"), runs.get("2026-2/H101/01")], ["not-enabled", "no-student-key"]);
});
