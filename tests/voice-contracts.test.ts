import assert from "node:assert/strict";
import test from "node:test";
import {
  assertRecordingManifest, assertTerminalReceipt,
  type RecordingManifest, type RecordingTerminalReceipt,
} from "../packages/contracts/src/voice.js";

// VX01 — recording/transcription session contracts. Synthetic fixtures only.
const hash = "a".repeat(64);
const other = "b".repeat(64);
const audio = { tenantId: "tenant-a", artifactId: "recordings/lecture-3", revisionId: "c1" };
const recording = { tenantId: "tenant-a", artifactId: "recordings/lecture-3-full", revisionId: "r1" };
const raw = { tenantId: "tenant-a", artifactId: "transcripts/lecture-3-raw", revisionId: "t1" };
const corrected = { tenantId: "tenant-a", artifactId: "transcripts/lecture-3-corrected", revisionId: "t2" };

const manifest = (over: Partial<RecordingManifest> = {}): RecordingManifest => ({
  sessionId: "rec-3",
  tenantId: "tenant-a",
  userId: "student-1",
  consent: {
    tenantId: "tenant-a", userId: "student-1",
    method: "explicit-user-action", grantedAt: "2026-11-30T02:00:00+09:00",
  },
  chunks: [
    { index: 0, audio, sha256: hash, durationSeconds: 30, overlapSeconds: 2 },
    { index: 1, audio: { ...audio, revisionId: "c2" }, sha256: other, durationSeconds: 12, overlapSeconds: 0 },
  ],
  ...over,
});

const receipt = (over: Partial<RecordingTerminalReceipt> = {}): RecordingTerminalReceipt => ({
  sessionId: "rec-3",
  tenantId: "tenant-a",
  userId: "student-1",
  consent: manifest().consent,
  manifest: manifest(),
  recording,
  recordingSha256: hash,
  transcripts: [
    { kind: "raw", transcript: raw },
    { kind: "corrected", transcript: corrected },
  ],
  status: "completed",
  toolAuthority: "none",
  closedAt: "2026-11-30T02:16:00+09:00",
  ...over,
});

const roundTrip = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test("a serialized recording binds the tenant, explicit consent, chunk hashes and separate transcripts", () => {
  const body = roundTrip(receipt());
  assert.equal(JSON.stringify(body).includes("apiKey"), false);
  assert.equal(JSON.stringify(body).includes("toolIntent"), false);
  const accepted = assertTerminalReceipt(body);
  assert.equal(accepted.toolAuthority, "none");
  assert.equal(accepted.recording.artifactId, recording.artifactId);
  assert.deepEqual(accepted.transcripts.map(item => item.kind), ["raw", "corrected"]);
  assertRecordingManifest(roundTrip(manifest()));
});

test("a retired GPT-Live session, turn id, or provider key fails the recording scope check", () => {
  const live = {
    sessionId: "live-session-1",
    turns: [{ turnId: "turn-9", toolIntent: "open-assignment", interruption: true }],
    apiKey: "sk-live-test",
  };
  assert.throws(() => assertRecordingManifest(live), /retired live session or provider key/);
  assert.throws(() => assertTerminalReceipt({ ...roundTrip(receipt()), turns: [{ turnId: "turn-9" }] }), /retired live session or provider key/);
  assert.throws(() => assertTerminalReceipt({ ...roundTrip(receipt()), providerKey: "secret" }), /retired live session or provider key/);
});

test("consent, chunks and transcripts must stay inside the recording tenant", () => {
  assert.throws(() => assertRecordingManifest(manifest({
    chunks: [{ index: 0, audio: { ...audio, tenantId: "tenant-b" }, sha256: hash, durationSeconds: 30, overlapSeconds: 2 }],
  })), /another tenant/);
  assert.throws(() => assertRecordingManifest(manifest({
    consent: { ...manifest().consent, tenantId: "tenant-b" },
  })), /another tenant/);
  assert.throws(() => assertTerminalReceipt(receipt({
    transcripts: [{ kind: "raw", transcript: { ...raw, tenantId: "tenant-b" } }],
    status: "completed",
  })), /another tenant/);
  assert.throws(() => assertTerminalReceipt(receipt({ tenantId: "tenant-b" })), /another tenant/);
});

test("recording starts only from an explicit action and never grants tool authority", () => {
  assert.throws(() => assertRecordingManifest(manifest({
    consent: { ...manifest().consent, method: "implicit" as never },
  })), /explicit user action/);
  assert.throws(() => assertTerminalReceipt(receipt({ toolAuthority: "dispatch" as never })), /tool authority/);
  assert.throws(() => assertTerminalReceipt(receipt({ toolAuthority: undefined as never })), /tool authority/);
});

test("a completed receipt keeps the original recording and a separate raw transcript", () => {
  assert.throws(() => assertTerminalReceipt(receipt({ transcripts: [] })), /raw transcript/);
  assert.throws(() => assertTerminalReceipt(receipt({
    transcripts: [{ kind: "corrected", transcript: corrected }],
  })), /raw transcript/);
  assert.throws(() => assertTerminalReceipt(receipt({
    transcripts: [{ kind: "raw", transcript: { ...recording, revisionId: "derived" } }],
  })), /recording address/);
  const stopped = receipt({
    status: "stopped",
    transcripts: [],
    manifest: manifest({ chunks: [manifest().chunks[0]!] }),
  });
  assert.equal(assertTerminalReceipt(roundTrip(stopped)).status, "stopped");
});

test("chunk indexes, hashes and overlap must describe a real committed manifest", () => {
  const [first, second] = manifest().chunks;
  assert.ok(first && second);
  assert.throws(() => assertRecordingManifest(manifest({ chunks: [second, first] })), /contiguous/);
  assert.throws(() => assertRecordingManifest(manifest({
    chunks: [{ ...first, sha256: "not-a-hash" }],
  })), /hash/);
  assert.throws(() => assertRecordingManifest(manifest({
    chunks: [{ ...first, overlapSeconds: 30 }],
  })), /overlap/);
  assert.throws(() => assertRecordingManifest(manifest({
    chunks: [first, { ...second, index: 1, audio: first.audio }],
  })), /revision/);
});
