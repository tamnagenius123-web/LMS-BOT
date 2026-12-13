import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault, type ModelRequest } from "../packages/contracts/src/model.js";
import type { ModelCatalogEntry } from "../packages/contracts/src/model-routing.js";
import { profileOf } from "../packages/contracts/src/model-profile.js";
import type { TaskCapabilityEvidence } from "../packages/contracts/src/task-capability.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { grantConsent, openCapture, startCapture } from "../packages/core/src/capture-session.js";
import { planEffort } from "../packages/core/src/effort-policy.js";
import { transitionRecording } from "../packages/core/src/recording-lifecycle.js";
import { assignModel, availableGenerationRoutes, dispatchAssigned } from "../packages/providers/src/model-assignment.js";
import { ProviderFactoryRefusal, TenantProviderFactory } from "../packages/providers/src/provider-factory.js";
import { planRollingWindows } from "../packages/providers/src/rolling-transcription.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { readPaidUsage, SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import gateway from "../workers/gateway/src/index.js";
import { bindStudy } from "./fixtures/be05/harness.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.js";

// BE05 — Scenario integration acceptance, Scenarios F, G and H (Astra Round 4 delta §5.7–§5.9, §8).
// Real code: MR02 assignment and dispatch, the BK04 paid counter, the provider factory, gateway/collector/study and
// the recording + rolling-transcription routes. Fixtures: catalog profiles, connections, the school, the speech
// provider and the paid grant. No live school account or BAZE key is used (docs/acceptance/BE05.md).

const budgetWait = (e: unknown) => e instanceof ModelFault && e.code === "budget_wait";
const DAY = "2099-06-01";
const aa = (variant: string, ii: number) => ({ intelligenceIndex: ii, variant, sourceUrl: "https://artificialanalysis.ai/models/x", retrievedAt: "2099-05-01" });
const entry = (o: Partial<ModelCatalogEntry>): ModelCatalogEntry => ({ route: "openai-api-key", modelId: "m", priced: true,
  inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 4, priceBasis: { kind: "unmeasured" }, aa: aa("M (High)", 50), ...o });
// Synthetic MR03 essay-draft evidence at high effort, so the case isolates budget admission.
const essay = (e: ModelCatalogEntry): TaskCapabilityEvidence => ({ taskType: "essay-draft", subShape: null, taskTypeVersion: "1.0.0",
  benchmarkName: "essay-fixture", benchmarkVersion: "1", benchmarkSource: "lms-bot-fixture-suite", score: 0.8, sampleCount: 40,
  evaluationSetHash: "a".repeat(64), measuredEffortVariant: "high", modelId: e.modelId, providerRoute: e.route, modelRevision: "r",
  observedAt: "2099-05-01", confidenceInterval: { low: 0.7, high: 0.9, level: 0.95 }, evidenceStatus: "measured",
  provenance: { reference: "synthetic", commit: "b".repeat(40), retrievedAt: "2099-05-01" }, calibration: null });
const evidenced = (e: ModelCatalogEntry) => profileOf(e, [essay(e)]);
const connection = (tenantId: string, connectionId: string): ProviderConnection => ({ connectionId, tenantId, userId: tenantId,
  provider: "openai", credentialKind: "api-key", secretRef: connectionId, credentialVersion: 1, status: "active",
  capabilityObservations: {}, pricingRevision: null, routeRevision: 1 });

// §5.7 "Task admission → remaining budget read → cached/local operation selection → estimated-cost calculation → user
// decision → execution or deferral"; §8 T5 low budget: "No overspend or silent quality downgrade". "The user cannot
// borrow another tenant's credits. Switching provider routes does not reset the counter. If the required stage cannot
// be reserved, it waits. It is not run at an unapproved lower quality setting."
test("BE05 Scenario F: near the daily ceiling a required stage waits instead of overspending or downgrading", async () => {
  const { sql } = nodeSqlitePort();
  const profiles = [
    evidenced(entry({ modelId: "qualified" })),
    evidenced(entry({ modelId: "cheap-but-weak", inputPriceUsdPerMillion: 0.01, outputPriceUsdPerMillion: 0.04, aa: aa("W (High)", 20) })),
  ];
  const request = { plan: planEffort({ workClass: "assignment", difficulty: "normal", stakes: "normal", failedAttempts: 0, evidenceConflict: false }),
    requirement: { suite: "aa-intelligence-index", minScore: 45 },
    capability: { taskType: "essay-draft", subShape: null, benchmarkName: "essay-fixture", minScore: 0.5 } as const, shape: { inputTokens: 10_000, maxOutputTokens: 2_000 } };
  const assign = (conn: ProviderConnection) => {
    const a = assignModel(request, profiles, availableGenerationRoutes([conn]));
    assert.equal(a.status, "assigned");
    if (a.status !== "assigned") throw new Error("unassigned");
    return a;
  };
  const a1 = assign(connection("tenant-low", "conn-1"));
  assert.equal(a1.modelId, "qualified", "the weaker cheap model is never picked to fit the budget");
  // The student's day is nearly spent: the remaining budget is below the required stage's conservative estimate.
  const cap = 0.5, open = (tenant: string) => new SqlitePaidCounter(sql, tenant, () => DAY, { capUSD: cap, subBudgetsUSD: { generation: cap } });
  await open("tenant-low").runRouted({ route: "generation", connectionId: "conn-1", credentialVersion: 1 }, 0.23,
    async () => ({ value: null, accountedUSD: 0.23 }));
  const usage = readPaidUsage(sql, "tenant-low", DAY);
  assert.deepEqual([usage.spentUSD, usage.heldUSD], [0.23, 0]);
  assert.ok(cap - usage.spentUSD < a1.estimateUSD, "remaining budget does not cover the estimate");

  let sends = 0;
  const send = async () => { sends++; return { value: "draft", accountedUSD: 0.01 }; };
  await assert.rejects(dispatchAssigned(open("tenant-low"), a1, send), budgetWait);
  // A provider-route switch (another connection, fresh counter instance) does not reset the counter.
  const a2 = assign(connection("tenant-low", "conn-2"));
  await assert.rejects(dispatchAssigned(open("tenant-low"), a2, send), budgetWait);
  // Another tenant with an untouched budget lends nothing: the low-budget tenant still waits, the other is unchanged.
  await open("tenant-rich").runRouted({ route: "generation", connectionId: "conn-r", credentialVersion: 1 }, 0.01,
    async () => ({ value: null, accountedUSD: 0.01 }));
  await assert.rejects(dispatchAssigned(open("tenant-low"), a1, send), budgetWait);
  assert.equal(readPaidUsage(sql, "tenant-rich", DAY).spentUSD, 0.01);
  assert.equal(sends, 0, "nothing was dispatched past the ceiling");
  assert.equal(readPaidUsage(sql, "tenant-low", DAY).spentUSD, 0.23, "no overspend was recorded");
  // The student's choice: a reduced optional scope fits within the remainder at the same qualified model.
  // Same effort plan and qualification; only the optional output is smaller.
  const small = assignModel({ ...request,
    shape: { inputTokens: 1_000, maxOutputTokens: 200 } }, profiles, availableGenerationRoutes([connection("tenant-low", "conn-1")]));
  assert.equal(small.status, "assigned");
  if (small.status === "assigned") {
    assert.equal(small.modelId, "qualified");
    assert.equal(small.resolution.effective, a1.resolution.effective, "same effort, no silent downgrade");
    assert.ok(small.estimateUSD <= cap - 0.23);
    assert.equal(await dispatchAssigned(open("tenant-low"), small, send), "draft");
  }
  assert.ok(readPaidUsage(sql, "tenant-low", DAY).spentUSD <= cap);
});

// §5.8 "Contributor session → own UserIdentityDO → own UserSecretDO → own UserRuntimeDO → own UserKnowledgeDO → own R2
// namespace"; Forbidden: "Owner API-key fallback. Shared personal memories. Shared private recordings. Cross-tenant
// progress. Cross-tenant task receipts. Shared budget."; §8 T5 contributor: "Cross-tenant isolation demonstrated".
test("BE05 Scenario G: a contributor tenant shares no originals, drafts, connection state, provider keys or budget with the owner", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  bindStudy(f);
  const ownerCookie = await f.connect(), owner = await f.owner(ownerCookie);
  const contributorCookie = await f.connect(), contributor = await f.owner(contributorCookie);
  assert.notEqual(owner.tenantId, contributor.tenantId);
  assert.equal((await (await f.request("/api/student/collect", ownerCookie, {})).json()).collection.status, "committed");

  // Before the contributor collects, nothing of the owner's is visible to them.
  assert.equal((await f.originals.listRefs(owner)).refs.length, 2);
  assert.deepEqual((await f.originals.listRefs(contributor)).refs, []);
  assert.equal((await (await f.request("/api/student/connection", contributorCookie)).json()).collection.result, undefined);
  const contributorDrafts = async () => (await (await f.request("/api/student/study-drafts", contributorCookie,
    { action: "list", requestId: crypto.randomUUID() })).json()).drafts;
  assert.deepEqual(await contributorDrafts(), []);
  const ownerDrafts = (await (await f.request("/api/student/study-drafts", ownerCookie, { action: "list", requestId: crypto.randomUUID() })).json()).drafts;
  assert.equal(ownerDrafts.length, 2);
  // The contributor cannot approve (publish) the owner's draft, and the owner's draft stays a draft.
  assert.notEqual((await f.request("/api/student/study-drafts", contributorCookie,
    { action: "confirm", requestId: crypto.randomUUID(), draft: ownerDrafts[0].draft })).status, 200);
  const ownerOriginal = (await f.originals.listRefs(owner)).refs[0]!;
  assert.equal(await f.originals.readObserved(contributor, { ...ownerOriginal, tenantId: contributor.tenantId }), null);

  // The contributor's own run produces their own artifacts in their own namespace.
  assert.equal((await (await f.request("/api/student/collect", contributorCookie, {})).json()).collection.status, "committed");
  const mine = await contributorDrafts();
  assert.equal(mine.length, 2);
  type Pin = { draft: { tenantId?: string; revisionId: string } };
  assert.ok(mine.every((d: Pin) => !ownerDrafts.some((o: Pin) => o.draft.revisionId === d.draft.revisionId)),
    "no draft revision is shared between the tenants");

  // Provider keys: the contributor's factory refuses the owner's connection (no owner API-key fallback), before any call.
  const { sql } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 9).toString("base64"), "be05-v1"));
  const ownerConn = { ...connection(owner.tenantId, "conn-owner"), userId: owner.userId };
  vault.store({ tenantId: owner.tenantId, userId: owner.userId, connectionId: "conn-owner" }, { kind: "openai-api-key", apiKey: "synthetic-owner-key" });
  let calls = 0;
  const meter = new SqlitePaidCounter(sql, contributor.tenantId, () => DAY, {});
  const factory = new TenantProviderFactory(contributor.tenantId, contributor.userId, { credentials: vault, meter,
    audio: { async readChunkAudio() { return { bytes: new Uint8Array([1]), format: "mp3" as const }; } },
    http: (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch, sleep: async () => {} });
  const ask: ModelRequest = { tenantId: contributor.tenantId, requestId: "g-1", task: "daily-chat", effort: "low",
    instructions: "Answer briefly.", input: "hello", maxOutputTokens: 16 };
  assert.throws(() => factory.modelPort(ownerConn).generate(ask), (e: unknown) => e instanceof ProviderFactoryRefusal && e.code === "tenant_mismatch");
  assert.equal(calls, 0);
  // Budget and receipts: each tenant has its own ledger over the same store.
  await new SqlitePaidCounter(sql, owner.tenantId, () => DAY, {}).run(0.2, async () => ({ value: null, accountedUSD: 0.2 }));
  assert.equal(readPaidUsage(sql, contributor.tenantId, DAY).spentUSD, 0);
  assert.deepEqual(meter.receipts(DAY), []);
});

// §5.9 "Mobile web app → explicit microphone consent → Media capture → Gateway chunk admission → R2 → MAI
// transcription → rolling transcript → final stitch"; "If MAI is unavailable, the audio remains safely stored and
// transcription becomes pending."; §8 T5 phone recording: "Consent, server persistence, rolling transcript and final stitch".
function pcmWave(seconds: number) {
  const wav = new Uint8Array(44 + Math.round(seconds * 8000) * 2), v = new DataView(wav.buffer);
  for (const [at, tag] of [[0, "RIFF"], [8, "WAVE"], [12, "fmt "], [36, "data"]] as const) wav.set(new TextEncoder().encode(tag), at);
  v.setUint32(4, wav.length - 8, true); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); v.setUint32(40, wav.length - 44, true);
  wav[44] = 17; if (seconds > 28) wav[44 + 28 * 16000] = 29;
  return wav;
}
async function recording(t: test.TestContext) {
  const f = await studentRecordingSpeechFixture(); t.after(f.close);
  const headers = { origin: f.origin, cookie: "__Host-lms-session=" + f.token };
  const path = f.origin + "/api/student/recordings";
  const upload = () => gateway.fetch(new Request(path, { method: "POST", headers: { ...headers, "content-type": "audio/wav" }, body: pcmWave(32) }), f.env);
  const transcribe = (pin: unknown) => gateway.fetch(new Request(path + "/transcribe", { method: "POST",
    headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(pin) }), f.env);
  const status = async () => (await gateway.fetch(new Request(path + "/status", { headers: { cookie: headers.cookie, "sec-fetch-site": "same-origin" } }), f.env)).json();
  return { ...f, upload, transcribe, status };
}

test("BE05 Scenario H: consent gates capture, the recording persists while transcription is pending, and a rolling transcript follows", async t => {
  // Explicit consent comes before capture (core capture session; the page surface is VX02).
  assert.throws(() => startCapture(openCapture()), /consent/);
  assert.equal(startCapture(grantConsent(openCapture())).state, "recording");
  // A lost connection is unknown, not termination: resume waits for chunk reconciliation (VX06 persists this).
  const live = { tenantId: "t", sessionId: "s", revision: 0, phase: "recording" as const, lastChunkIndex: 0, pendingChunkIndexes: [1], updatedAt: "2099-06-01T00:00:00Z" };
  const lost = transitionRecording(live, { kind: "connection_lost" }, 0);
  assert.equal(lost.status === "transitioned" && lost.state.phase, "unknown");
  if (lost.status === "transitioned") assert.deepEqual(transitionRecording(lost.state, { kind: "resume" }, lost.state.revision),
    { status: "refused", reason: "reconciliation_required" });

  const f = await recording(t);
  const upload = await f.upload();
  assert.equal(upload.status, 200);
  const pin = await upload.json();
  // Server persistence: the committed recording head reads back from the tenant's vault.
  assert.equal(pin.recording.tenantId, f.tenantId);
  const vault = new VaultStore(r2ObjectStore(f.env.VAULT!));
  assert.equal(await vault.headRevision(f.tenantId, pin.recording.artifactId), pin.recording.revisionId);
  assert.ok(await vault.readRevision(pin.recording), "the audio revision reads back");
  // Transcription unavailable (no speech grant): pending, nothing is called, the audio stays stored.
  assert.deepEqual(await f.status(), { available: false });
  assert.equal((await f.transcribe(pin)).status, 503);
  assert.deepEqual(f.calls, []);
  f.grant();
  const result = await (await f.transcribe(pin)).json();
  assert.deepEqual(result.recording, pin.recording, "the stored recording is the one transcribed after the outage");
  assert.equal(result.fragments.length, planRollingWindows(32).length);
  assert.deepEqual(result.fragments.map((x: { index: number }) => x.index), [0, 1]);
  // Repeating the request returns the stored fragments without paying again.
  assert.deepEqual(await (await f.transcribe(pin)).json(), result);
  assert.equal(f.calls.length, 2);
});

// Issue #972: the recording route returns the final stitch beside the rolling fragments (U39 assembly rule).
test("BE05 Scenario H: the rolling fragments are stitched into one final transcript", async t => {
  const f = await recording(t); f.grant();
  const pin = await (await f.upload()).json();
  const result = await (await f.transcribe(pin)).json();
  const { transcript } = result;
  assert.equal(transcript.status, "complete");
  assert.deepEqual(transcript.completeness, { expected: 2, present: [0, 1], missing: [] });
  // The fixture provider times only each fragment's first word, so the 2-second overlap cannot be cut safely:
  // both window texts stay verbatim and the seam is named rather than guessed.
  assert.equal(transcript.text, result.fragments.map((x: { text: string }) => x.text).join("\n\n"));
  assert.deepEqual(transcript.untrimmedSeams, [1]);
  assert.deepEqual(transcript.segments.map((s: { transcript: unknown }) => s.transcript),
    result.fragments.map((x: { transcript: unknown }) => x.transcript), "each segment traces to its stored fragment");
  assert.deepEqual(transcript.segments.map((s: { startSeconds: number; endSeconds: number }) => [s.startSeconds, s.endSeconds]), [[0, 29], [29, 32]]);
  // A repeated request rebuilds the same stitch from the stored fragments without paying again.
  assert.deepEqual(await (await f.transcribe(pin)).json(), result);
  assert.equal(f.calls.length, 2);
});
