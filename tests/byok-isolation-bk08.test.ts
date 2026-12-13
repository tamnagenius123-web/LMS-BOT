import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { ModelRequest } from "../packages/contracts/src/model.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import type { SpeechChunk } from "../packages/contracts/src/speech.js";
import {
  ConnectionService, documentedValidationChecks,
} from "../packages/providers/src/connection-service.js";
import {
  ProviderFactoryRefusal, TenantProviderFactory,
} from "../packages/providers/src/provider-factory.js";
import { MAI_TRANSCRIBE_PROFILE, type SpeechAudioPort } from "../packages/providers/src/openrouter-speech.js";
import { TERRA_MODEL } from "../packages/providers/src/terra.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";

// BK08 — BYOK isolation proof across the enabled connection matrix.
// Registered scope: revoked key/consent, credit exhaustion and reconnect
// behavior across the enabled matrix only (openai-api-key generation,
// openrouter-api-key speech — the routes BK03 can actually dispatch);
// blocked routes (BAZE product calls, ChatGPT) join when their blockers
// clear. No operator-key fallback or implicit subsidy anywhere.
//
// This is an integration proof, not new behavior: BK02 envelopes, the
// BK05.1 connection service, the BK03 tenant-bound factory and the BK04
// counter are wired over ONE shared store, and the assertions are the
// failure-state behaviors of DELTA memo §5 observed end to end. The fake
// transport records every call and its Authorization header, so the
// tests can prove which key — if any — each dispatch carried. Synthetic
// fixtures only; nothing leaves the process.

const DAY = "2026-11-29";
const KEY = Buffer.alloc(32, 7).toString("base64");
const A_OPENAI = "synthetic-a-openai-key-1001";
const A_OPENAI_NEW = "synthetic-a-openai-key-1002";
const A_OPENROUTER = "synthetic-a-openrouter-key-1003";
const B_OPENAI = "synthetic-b-openai-key-2001";

interface Captured { url: string; authorization: string | null }
// One fake transport for every surface: Terra generation + token count,
// the documented OpenAI model check (mutable status), OpenRouter STT.
function fakeHttp() {
  const calls: Captured[] = [];
  const models = { status: 200 };
  const http: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, authorization: new Headers(init?.headers).get("authorization") });
    if (url === "https://api.openai.com/v1/models")
      return new Response(JSON.stringify(models.status === 200 ? { data: [] } : { error: "invalid api key" }),
        { status: models.status });
    if (url === "https://api.openai.com/v1/responses/input_tokens")
      return new Response(JSON.stringify({ input_tokens: 10 }), { status: 200 });
    if (url === "https://api.openai.com/v1/responses")
      return new Response(JSON.stringify({
        id: "resp-fixture-1", status: "completed", model: TERRA_MODEL,
        output: [{ type: "message", content: [{ type: "output_text", text: "fixture answer" }] }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }), { status: 200 });
    if (url === "https://openrouter.ai/api/v1/audio/transcriptions")
      return new Response(JSON.stringify({
        text: "fixture transcript",
        words: [{ word: "fixture", start: 0, end: 0.5, speaker: 0 }],
        usage: { cost: 0.001 },
      }), { status: 200, headers: { "x-generation-id": "gen-fixture-1" } });
    throw new Error(`unexpected url ${url}`);
  };
  return { http, calls, models };
}

const fixtureAudio: SpeechAudioPort = {
  async readChunkAudio() { return { bytes: new Uint8Array([1, 2, 3, 4]), format: "mp3" }; },
};

const genConn = (tenantId: string, userId: string, id: string): ProviderConnection => ({
  connectionId: id, tenantId, userId, provider: "openai", credentialKind: "api-key",
  secretRef: id, credentialVersion: 1, status: "active", capabilityObservations: {},
  pricingRevision: null, routeRevision: 1,
});
const speechConn = (tenantId: string, userId: string, id: string): ProviderConnection => ({
  connectionId: id, tenantId, userId, provider: "openrouter", credentialKind: "api-key",
  secretRef: id, credentialVersion: 1, status: "active", capabilityObservations: {},
  pricingRevision: null, routeRevision: 1,
});
const refOf = (c: ProviderConnection) => ({ tenantId: c.tenantId, userId: c.userId, connectionId: c.connectionId });
const request = (tenantId: string): ModelRequest => ({
  tenantId, requestId: "req-1", task: "daily-chat", effort: "low",
  instructions: "Answer briefly.", input: "hello", maxOutputTokens: 64,
});
const chunk = (tenantId: string): SpeechChunk => ({
  tenantId,
  recording: { tenantId, artifactId: "media-bundle/x", revisionId: "rev-1" },
  index: 0, offsetSeconds: 0, durationSeconds: 60,
  audio: { tenantId, artifactId: "audio-chunk/x/0", revisionId: "rev-1" },
});

// One shared store for vault + service; one counter per tenant, shared
// between that tenant's factory (spend) and the test's readback view.
function wire(http: typeof fetch, capUSD?: number) {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const service = new ConnectionService(sql, { credentials: vault, checks: documentedValidationChecks(http) });
  const tenant = (tenantId: string, userId: string) => {
    const meter = new SqlitePaidCounter(sql, tenantId, () => DAY, capUSD === undefined ? {} : { capUSD });
    return {
      meter,
      factory: new TenantProviderFactory(tenantId, userId, {
        credentials: vault, meter, audio: fixtureAudio, http, sleep: async () => {},
        speechOptions: { now: () => new Date("2026-11-29T00:00:00Z") },
      }),
    };
  };
  return { close, vault, service, tenant };
}

const isFault = (code: ModelFault["code"]) => (error: unknown) =>
  error instanceof ModelFault && error.code === code;

test("baseline: the enabled matrix dispatches only on the user's own keys, metered to the user", async () => {
  const fake = fakeHttp();
  const s = wire(fake.http);
  try {
    const a = s.tenant("tenant-a", "user-a");
    const gen = genConn("tenant-a", "user-a", "conn-a-openai");
    const speech = speechConn("tenant-a", "user-a", "conn-a-openrouter");
    s.vault.store(refOf(gen), { kind: "openai-api-key", apiKey: A_OPENAI });
    s.vault.store(refOf(speech), { kind: "openrouter-api-key", apiKey: A_OPENROUTER });
    s.service.registerConnection(gen);
    s.service.registerConnection(speech);

    const generated = await a.factory.modelPort(gen).generate(request("tenant-a"));
    assert.equal(generated.text, "fixture answer");
    const transcribed = await a.factory.speechPort(speech).transcribe(chunk("tenant-a"), MAI_TRANSCRIBE_PROFILE);
    assert.equal(transcribed.text, "fixture transcript");

    // Every dispatch carried one of the user's own two keys — there is
    // no operator key in the system to fall back to.
    assert.ok(fake.calls.length >= 3);
    for (const call of fake.calls)
      assert.ok(call.authorization === `Bearer ${A_OPENAI}` || call.authorization === `Bearer ${A_OPENROUTER}`,
        `unexpected credential on ${call.url}`);
    const receipts = a.meter.receipts(DAY);
    assert.equal(receipts.length, 2);
    assert.ok(receipts.every(r => r.payer === "user" && r.status === "settled"));
  } finally { s.close(); }
});

test("revoked key: generation refuses reauth_required before any send and meters nothing", async () => {
  const fake = fakeHttp();
  const s = wire(fake.http);
  try {
    const a = s.tenant("tenant-a", "user-a");
    const gen = genConn("tenant-a", "user-a", "conn-a-openai");
    s.vault.store(refOf(gen), { kind: "openai-api-key", apiKey: A_OPENAI });
    s.service.registerConnection(gen);
    await a.factory.modelPort(gen).generate(request("tenant-a"));
    const callsBefore = fake.calls.length;
    const receiptsBefore = a.meter.receipts(DAY).length;

    s.vault.revoke(refOf(gen));
    await assert.rejects(a.factory.modelPort(gen).generate(request("tenant-a")), isFault("reauth_required"));
    assert.equal(fake.calls.length, callsBefore);
    assert.equal(a.meter.receipts(DAY).length, receiptsBefore);
  } finally { s.close(); }
});

test("withdrawn connection (disconnect): metadata and envelope layers both refuse; the other connection is unaffected", async () => {
  const fake = fakeHttp();
  const s = wire(fake.http);
  try {
    const a = s.tenant("tenant-a", "user-a");
    const gen = genConn("tenant-a", "user-a", "conn-a-openai");
    const speech = speechConn("tenant-a", "user-a", "conn-a-openrouter");
    s.vault.store(refOf(gen), { kind: "openai-api-key", apiKey: A_OPENAI });
    s.vault.store(refOf(speech), { kind: "openrouter-api-key", apiKey: A_OPENROUTER });
    s.service.registerConnection(gen);
    s.service.registerConnection(speech);
    await a.factory.speechPort(speech).transcribe(chunk("tenant-a"), MAI_TRANSCRIBE_PROFILE);
    const callsBefore = fake.calls.length;

    const disabled = s.service.disconnect("tenant-a", "user-a", speech.connectionId);
    assert.equal(disabled.status, "disabled");
    // Fresh metadata: the factory refuses at bind time.
    const fresh = s.service.getConnection("tenant-a", "user-a", speech.connectionId)!;
    assert.throws(() => a.factory.speechPort(fresh),
      (e: unknown) => e instanceof ProviderFactoryRefusal && e.code === "connection_not_active");
    // Stale metadata (still "active"): the envelope is gone, so the call
    // itself refuses as reauth_required. Either way nothing is sent.
    await assert.rejects(
      a.factory.speechPort(speech).transcribe(chunk("tenant-a"), MAI_TRANSCRIBE_PROFILE),
      isFault("reauth_required"));
    assert.equal(fake.calls.length, callsBefore);
    const readback = s.service.statusReadback("tenant-a", "user-a");
    assert.equal(readback.gaps.find(g => g.capability === "lecture-stt")?.code, "connection_not_active");
    // Connection-level isolation: generation on the other connection
    // keeps working with its own key.
    const generated = await a.factory.modelPort(gen).generate(request("tenant-a"));
    assert.equal(generated.text, "fixture answer");
  } finally { s.close(); }
});

test("reconnect after reauth: rotation reactivates, dispatch carries only the new key, the stale pin refuses", async () => {
  const fake = fakeHttp();
  const s = wire(fake.http);
  try {
    const a = s.tenant("tenant-a", "user-a");
    const gen = genConn("tenant-a", "user-a", "conn-a-openai");
    s.vault.store(refOf(gen), { kind: "openai-api-key", apiKey: A_OPENAI });
    s.service.registerConnection(gen);
    // The documented check rejects the key: the connection now requires
    // reauth, and the factory refuses its metadata outright.
    fake.models.status = 401;
    const report = await s.service.validateConnection("tenant-a", "user-a", gen.connectionId);
    assert.equal(report.outcome, "invalid");
    assert.throws(
      () => a.factory.modelPort(s.service.getConnection("tenant-a", "user-a", gen.connectionId)!),
      (e: unknown) => e instanceof ProviderFactoryRefusal && e.code === "connection_not_active");

    const reconnected = s.service.reconnect("tenant-a", "user-a", gen.connectionId,
      { kind: "openai-api-key", apiKey: A_OPENAI_NEW });
    assert.equal(reconnected.status, "active");
    assert.equal(reconnected.credentialVersion, 2);
    const callsBefore = fake.calls.length;
    const generated = await a.factory.modelPort(reconnected).generate(request("tenant-a"));
    assert.equal(generated.text, "fixture answer");
    // After reconnect, dispatches carry the new key only.
    const after = fake.calls.slice(callsBefore);
    assert.ok(after.length > 0);
    assert.ok(after.every(c => c.authorization === `Bearer ${A_OPENAI_NEW}`));
    // A port pinned to the pre-rotation connection (version 1) refuses.
    await assert.rejects(a.factory.modelPort(gen).generate(request("tenant-a")), isFault("reauth_required"));
  } finally { s.close(); }
});

test("credit exhaustion: the tenant cap stops dispatch with budget_wait — no route borrows another connection, no operator subsidy", async () => {
  const fake = fakeHttp();
  // Fixture arithmetic: one generation reserves 0.000345 and settles
  // 0.00005; a 60s speech chunk reserves ~0.00183. A 0.00038 cap admits
  // exactly one generation, then refuses everything for the tenant.
  const s = wire(fake.http, 0.00038);
  try {
    const a = s.tenant("tenant-a", "user-a");
    const gen = genConn("tenant-a", "user-a", "conn-a-openai");
    const speech = speechConn("tenant-a", "user-a", "conn-a-openrouter");
    s.vault.store(refOf(gen), { kind: "openai-api-key", apiKey: A_OPENAI });
    s.vault.store(refOf(speech), { kind: "openrouter-api-key", apiKey: A_OPENROUTER });
    s.service.registerConnection(gen);
    s.service.registerConnection(speech);

    await a.factory.modelPort(gen).generate(request("tenant-a"));
    await assert.rejects(a.factory.modelPort(gen).generate({ ...request("tenant-a"), requestId: "req-2" }),
      isFault("budget_wait"));
    // The billable generation call was dispatched exactly once. (The
    // pre-meter token count for the refused call is a documented
    // non-generation check; no /responses call follows it.)
    assert.equal(fake.calls.filter(c => c.url.endsWith("/responses")).length, 1);
    // Speech is refused by the same tenant cap before any send: the
    // exhausted generation route does not shift spend to the OpenRouter
    // connection, and no operator balance tops the tenant up.
    await assert.rejects(
      a.factory.speechPort(speech).transcribe(chunk("tenant-a"), MAI_TRANSCRIBE_PROFILE),
      isFault("budget_wait"));
    assert.equal(fake.calls.filter(c => c.url.includes("openrouter.ai")).length, 0);
    for (const call of fake.calls)
      assert.ok(call.authorization === `Bearer ${A_OPENAI}`, `unexpected credential on ${call.url}`);
    const receipts = a.meter.receipts(DAY);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0]!.payer, "user");
  } finally { s.close(); }
});

test("tenant isolation across the matrix: revocation and spend in tenant A never touch tenant B", async () => {
  const fake = fakeHttp();
  const s = wire(fake.http);
  try {
    const a = s.tenant("tenant-a", "user-a");
    const b = s.tenant("tenant-b", "user-b");
    const genA = genConn("tenant-a", "user-a", "conn-a-openai");
    s.vault.store(refOf(genA), { kind: "openai-api-key", apiKey: A_OPENAI });
    s.service.registerConnection(genA);
    await a.factory.modelPort(genA).generate(request("tenant-a"));
    const aReceipts = a.meter.receipts(DAY).length;

    // B's factory will not bind A's connection at all.
    assert.throws(() => b.factory.modelPort(genA),
      (e: unknown) => e instanceof ProviderFactoryRefusal && e.code === "tenant_mismatch");
    // B's service view contains none of A's connections.
    assert.deepEqual(s.service.listConnections("tenant-b", "user-b"), []);

    // Revoking A's key stops A — and changes nothing for B.
    s.vault.revoke(refOf(genA));
    await assert.rejects(a.factory.modelPort(genA).generate(request("tenant-a")), isFault("reauth_required"));
    const genB = genConn("tenant-b", "user-b", "conn-b-openai");
    s.vault.store(refOf(genB), { kind: "openai-api-key", apiKey: B_OPENAI });
    s.service.registerConnection(genB);
    const generated = await b.factory.modelPort(genB).generate(request("tenant-b"));
    assert.equal(generated.text, "fixture answer");
    const bCalls = fake.calls.filter(c => c.authorization === `Bearer ${B_OPENAI}`);
    assert.ok(bCalls.length > 0);
    // Meters are tenant-keyed over the shared store: B's spend is B's,
    // A's ledger did not move.
    assert.equal(a.meter.receipts(DAY).length, aReceipts);
    const bReceipts = b.meter.receipts(DAY);
    assert.equal(bReceipts.length, 1);
    assert.equal(bReceipts[0]!.payer, "user");
  } finally { s.close(); }
});
