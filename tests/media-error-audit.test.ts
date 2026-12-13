import assert from "node:assert/strict";
import test from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AuditCompletion, AuditPort, AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import { ModelFault, PaidCallActive, type PaidMeter } from "../packages/contracts/src/model.js";
import { SpeechNotCharged, type ChunkTranscriptData, type SpeechPort, type SpeechProfile } from "../packages/contracts/src/speech.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { FAILURE_BACKOFF_MS, INTER_CHUNK_SPACING_MS, MediaTranscribeStore, transcribeChunksAction } from "../workers/media/src/transcribe.js";

// Deliberately synthetic diagnostic marker. No credentials, network, audio device or paid call.
const CANARY = "synthetic-private-diagnostic-marker";
const NOW = "2026-11-30T00:00:00Z";
const AUTH: AuthContext = { tenantId: "synthetic-tenant", userId: "synthetic-user", enabledCapabilities: ["read-source", "write-internal"] };
const PROFILE: SpeechProfile = { id: "synthetic-speech", provider: "openai", model: "synthetic-model", evaluated: true,
  diarization: true, wordTimestamps: true, cleanedText: true, pricingRevision: "synthetic-rate" };
const success: SpeechPort = { async transcribe(chunk) {
  return { chunk, text: `정상 합성 전사 ${chunk.index}`, words: [{ text: "정상", start: 0, end: 1, speaker: "합성 화자" }],
    accountedUSD: 0.01, providerRequestId: `synthetic-request-${chunk.index}` };
} };

async function fixture(inner: SpeechPort, options: { meter?: PaidMeter; failure?: string; verified?: boolean; capUSD?: number } = {}) {
  const db = nodeSqlitePort(), objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const bundle: ArtifactRef = { tenantId: AUTH.tenantId, artifactId: "media-bundle/synthetic-course/item", revisionId: "" };
  const data: MediaBundleData = { itemId: "item", courseKey: "synthetic-course", contentId: "synthetic-content",
    original: null, failure: options.failure ?? null, audio: options.failure === undefined ? {
      objectKey: "synthetic/audio", sha256: "synthetic-hash", byteSize: 3, durationSeconds: 90, formatName: "mp3", probe: "ok",
      settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" },
      chunks: [0, 1, 2].map(index => ({ index, startSeconds: index * 30, endSeconds: (index + 1) * 30,
        chunk: { tenantId: AUTH.tenantId, artifactId: `synthetic/chunk-${index}`, revisionId: `synthetic-r${index}` },
        objectKey: `synthetic/audio-${index}`, sha256: `synthetic-hash-${index}`, byteSize: 1 })),
    } : null };
  bundle.revisionId = await hashValue(data);
  await vault.putArtifact({ ...bundle, schemaVersion: "1", kind: "MediaBundle", courseKey: data.courseKey,
    observedAt: NOW, contentHash: bundle.revisionId, provenance: { state: "derived", method: "synthetic fixture" },
    state: "partial", producer: { pluginId: "media-audio", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data });
  await vault.commitHead(bundle, null);
  const meter = options.meter ?? new SqlitePaidCounter(db.sql, AUTH.tenantId, () => NOW.slice(0, 10), { capUSD: options.capUSD ?? 5 });
  let calls = 0;
  const sleeps: number[] = [];
  const speech = guardedSpeechPort({ async transcribe(chunk, profile) { calls++; return inner.transcribe(chunk, profile); } },
    meter, options.verified === false ? [] : [{ profile: PROFILE, upperUSDPerSecond: 0.01 }]);
  const store = new MediaTranscribeStore({ vault, speech, now: () => NOW, release: "test", sleep: async ms => { sleeps.push(ms); } });
  const action = transcribeChunksAction(store), persisted = new SqliteAudit(db.sql);
  const records: AuditRecord[] = [], completions: AuditCompletion[] = [];
  const audit: AuditPort = {
    async record(record) { records.push(record); return persisted.record(record); },
    async complete(tenant, request, completion) { completions.push(completion); return persisted.complete(tenant, request, completion); },
  };
  const input = { tenantId: AUTH.tenantId, userId: AUTH.userId, runId: "synthetic-run", bundle, profile: PROFILE };
  const run = (requestId = "synthetic-dispatch") => dispatchAction(AUTH, { tenantId: AUTH.tenantId,
    pluginId: action.manifest.id, actionId: action.id, requestId, resourceRefs: [bundle], input }, action, audit, () => NOW);
  async function checkedRun() {
    const result = await run(), beforeReplay = calls, replay = await run();
    assert.deepEqual(replay, result, "Replay must use the recorded result");
    assert.equal(calls, beforeReplay, "Replay must not call the provider");
    assert.equal(records.length, 2); assert.equal(completions.length, 1);
    const rows = db.sql.rows("SELECT * FROM action_audit");
    assert.equal(rows.length, 1);
    const exposed = Object.entries({ response: result, records, completions, replay, rows })
      .filter(([, value]) => JSON.stringify(value).includes(CANARY)).map(([label]) => label);
    assert.deepEqual(exposed, [], "Private diagnostics must stay out of every consumer boundary");
    return result;
  }
  return { checkedRun, run, vault, bundle, data, sleeps, calls: () => calls, close: db.close };
}

for (const field of ["message", "name", "code", "string"] as const) {
  test(`provider ${field} stays out of media response, audit and replay`, async t => {
    const fault = new Error(field === "message" ? CANARY : "synthetic transport unavailable");
    if (field === "name") fault.name = CANARY;
    if (field === "code") Object.assign(fault, { code: CANARY });
    const f = await fixture({ async transcribe() { throw field === "string" ? CANARY : fault; } }); t.after(f.close);
    const result = await f.checkedRun();
    assert.ok(result.ok); assert.equal(result.value.status, "partial");
    if ("chunks" in result.value) assert.deepEqual(result.value.chunks.map(chunk => chunk.status), ["failed", "failed", "pending"]);
  });
}

for (const [label, fault, status] of [
  ["speech profile", new ModelFault("speech_provider_required", CANARY), "speech_provider_required"],
  ["budget", new ModelFault("budget_wait", CANARY), "waiting_budget"],
  ["active paid call", Object.assign(new PaidCallActive(), { message: CANARY, name: CANARY }), "waiting_paid_call"],
  ["reauthentication", new SpeechNotCharged("reauth_required", CANARY), "reauth_required"], // U62: its own outcome, not a retrying partial
  ["provider refusal", new SpeechNotCharged("provider_failed", CANARY), "partial"],
] as const) {
  test(`media preserves ${label} classification with private diagnostics excluded`, async t => {
    const f = await fixture({ async transcribe() { throw fault; } }); t.after(f.close);
    const result = await f.checkedRun();
    assert.ok(result.ok); assert.equal(result.value.status, status);
    if (label === "reauthentication") {
      assert.equal(f.calls(), 1);
      assert.deepEqual(f.sleeps, []);
      if ("chunks" in result.value) assert.deepEqual(result.value.chunks.map(chunk => chunk.status), ["failed", "pending", "pending"]);
    }
    if (label === "provider refusal") {
      assert.equal(f.calls(), 2);
      assert.deepEqual(f.sleeps, [FAILURE_BACKOFF_MS[0]]);
      if ("chunks" in result.value) assert.deepEqual(result.value.chunks.map(chunk => chunk.status), ["failed", "failed", "pending"]);
    }
  });
}

test("unverified speech and exhausted budget still refuse before provider dispatch", async t => {
  for (const options of [{ verified: false }, { capUSD: 0.1 }]) {
    const f = await fixture(success, options); t.after(f.close);
    const result = await f.checkedRun();
    assert.ok(result.ok);
    assert.equal(result.value.status, "verified" in options ? "speech_provider_required" : "waiting_budget");
    assert.equal(f.calls(), 0);
  }
});

test("bundle failure diagnostics do not enter a refused media receipt", async t => {
  const f = await fixture(success, { failure: CANARY }); t.after(f.close);
  const result = await f.checkedRun();
  assert.ok(result.ok); assert.equal(result.value.status, "refused"); assert.equal(f.calls(), 0);
});

test("meter budget diagnostics stay private while paid text, words and references survive", async t => {
  const meter: PaidMeter = { async run(_bound, call) { await call(); throw new ModelFault("budget_wait", CANARY); } };
  const f = await fixture(success, { meter }); t.after(f.close);
  const result = await f.checkedRun();
  assert.ok(result.ok); assert.equal(result.value.status, "waiting_budget");
  if (!("chunks" in result.value)) throw new Error("Expected chunk accounting");
  assert.deepEqual(result.value.chunks.map(chunk => chunk.status), ["completed", "pending", "pending"]);
  const ref = result.value.chunks[0]!.result;
  assert.ok(ref); assert.equal(ref.artifactId, "chunk-transcript/synthetic-course/item/0");
  const artifact = await f.vault.readRevision(ref);
  assert.ok(artifact);
  const data = artifact.data as ChunkTranscriptData;
  assert.equal(data.text, "정상 합성 전사 0");
  assert.deepEqual(data.words, [{ text: "정상", start: 0, end: 1, speaker: "합성 화자" }]);
  assert.deepEqual(data.chunk, f.data.audio!.chunks[0]!.chunk);
  assert.equal(data.providerRequestId, "synthetic-request-0"); assert.equal(data.accountedUSD, 0.01);
  assert.equal(JSON.stringify(artifact).includes(CANARY), false);
});

test("uncaught media dependency errors do not expose arbitrary names or codes through the action gateway", async t => {
  const f = await fixture(success); t.after(f.close);
  f.vault.readRevision = async () => { throw Object.assign(new Error(CANARY), { name: CANARY, code: CANARY }); };
  const result = await f.checkedRun();
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "execution_failed");
  assert.equal(f.calls(), 0);
});

test("normal media results retain all transcript artifacts and remain resumable", async t => {
  const f = await fixture(success); t.after(f.close);
  const result = await f.checkedRun();
  assert.ok(result.ok); assert.equal(result.value.status, "completed");
  if (!("chunks" in result.value)) throw new Error("Expected chunk accounting");
  assert.equal(result.value.chunks.length, 3); assert.equal(f.calls(), 3);
  assert.deepEqual(f.sleeps, [INTER_CHUNK_SPACING_MS, INTER_CHUNK_SPACING_MS]);
  for (const chunk of result.value.chunks) {
    assert.equal(chunk.status, "completed"); assert.ok(chunk.result);
    const artifact = await f.vault.readRevision(chunk.result);
    assert.ok(artifact); assert.equal(artifact.kind, "ChunkTranscript");
    const data = artifact.data as ChunkTranscriptData;
    assert.equal(data.text, `정상 합성 전사 ${chunk.index}`);
    assert.deepEqual(data.words, [{ text: "정상", start: 0, end: 1, speaker: "합성 화자" }]);
    assert.equal(data.providerRequestId, `synthetic-request-${chunk.index}`); assert.equal(data.accountedUSD, 0.01);
    assert.equal(data.offsetSeconds, chunk.index * 30); assert.equal(data.durationSeconds, 30);
    assert.deepEqual(data.chunk, f.data.audio!.chunks[chunk.index]!.chunk);
  }
  const resumed = await f.run("synthetic-resume");
  assert.ok(resumed.ok); assert.equal(resumed.value.status, "completed");
  if ("chunks" in resumed.value) assert.deepEqual(resumed.value.chunks.map(chunk => chunk.status), ["skipped", "skipped", "skipped"]);
  assert.equal(f.calls(), 3);
});
