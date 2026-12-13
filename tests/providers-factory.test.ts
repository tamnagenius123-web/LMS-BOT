import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { ModelRequest, ProviderId } from "../packages/contracts/src/model.js";
import type {
  CredentialKind, ProviderConnection,
} from "../packages/contracts/src/provider-connection.js";
import type { SpeechChunk } from "../packages/contracts/src/speech.js";
import {
  ProviderFactoryRefusal, TenantProviderFactory,
  type ProviderFactoryRefusalCode,
} from "../packages/providers/src/provider-factory.js";
import { isGuardedSpeechPort } from "../packages/providers/src/speech-gate.js";
import { MAI_TRANSCRIBE_PROFILE, type SpeechAudioPort } from "../packages/providers/src/openrouter-speech.js";
import { TERRA_MODEL } from "../packages/providers/src/terra.js";
import { CredentialVault, masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { SessionStore, vaultCredentialBinding } from "../workers/collector/src/session.js";

// Synthetic fixtures only — no real tenant, user, connection, or key values,
// and the fake transports never leave the process.
const DAY = "2026-11-29";
const KEY = Buffer.alloc(32, 7).toString("base64");
const OPENAI_KEY = "synthetic-openai-key-1001";
const OPENROUTER_KEY = "synthetic-openrouter-key-2002";

const conn = (
  provider: ProviderId, credentialKind: CredentialKind,
  extra: Partial<ProviderConnection> = {},
): ProviderConnection => ({
  connectionId: `c-${provider}-${credentialKind}`, tenantId: "tenant-a", userId: "user-a",
  provider, credentialKind, secretRef: `vault-ref:${provider}`, credentialVersion: 1,
  status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1,
  ...extra,
});
const refOf = (c: ProviderConnection) => ({ tenantId: c.tenantId, userId: c.userId, connectionId: c.connectionId });

interface Captured { url: string; authorization: string | null }
// One fake transport for both provider hosts: OpenAI responses shape for
// api.openai.com, OpenRouter transcription shape for openrouter.ai.
function fakeHttp() {
  const calls: Captured[] = [];
  const http: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, authorization: headers.get("authorization") });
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
  return { http, calls };
}
const fixtureAudio: SpeechAudioPort = {
  async readChunkAudio() { return { bytes: new Uint8Array([1, 2, 3, 4]), format: "mp3" }; },
};
function setup(http: typeof fetch, sleep: (ms: number) => Promise<void> = async () => {}) {
  const { sql, close } = nodeSqlitePort();
  const credentials = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const meter = new SqlitePaidCounter(sql, "tenant-a", () => DAY);
  const factory = new TenantProviderFactory("tenant-a", "user-a", {
    credentials, meter, audio: fixtureAudio, http, sleep,
    speechOptions: { now: () => new Date("2026-11-29T00:00:00Z") },
  });
  return { sql, close, credentials, factory };
}
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  tenantId: "tenant-a", requestId: "req-1", task: "daily-chat", effort: "low",
  instructions: "Answer briefly.", input: "hello", maxOutputTokens: 64, ...over,
});
const CHUNK: SpeechChunk = {
  tenantId: "tenant-a",
  recording: { tenantId: "tenant-a", artifactId: "media-bundle/x", revisionId: "rev-1" },
  index: 0, offsetSeconds: 0, durationSeconds: 60,
  audio: { tenantId: "tenant-a", artifactId: "audio-chunk/x/0", revisionId: "rev-1" },
};
const isRefusal = (code: ProviderFactoryRefusalCode) => (error: unknown) =>
  error instanceof ProviderFactoryRefusal && error.code === code;
const isFault = (code: ModelFault["code"]) => (error: unknown) =>
  error instanceof ModelFault && error.code === code;

test("generation dispatches through the user's own OpenAI connection and its stored key", async () => {
  const fake = fakeHttp();
  const s = setup(fake.http);
  try {
    const c = conn("openai", "api-key");
    s.credentials.store(refOf(c), { kind: "openai-api-key", apiKey: OPENAI_KEY });
    const result = await s.factory.modelPort(c).generate(request());
    assert.equal(result.provider, "openai");
    assert.equal(result.model, TERRA_MODEL);
    assert.equal(result.text, "fixture answer");
    assert.ok(fake.calls.length > 0);
    for (const call of fake.calls) assert.equal(call.authorization, `Bearer ${OPENAI_KEY}`);
  } finally { s.close(); }
});

test("the factory is tenant-bound: another tenant's or user's connection is refused", () => {
  const s = setup(fakeHttp().http);
  try {
    assert.throws(() => s.factory.modelPort(conn("openai", "api-key", { tenantId: "tenant-b" })),
      isRefusal("tenant_mismatch"));
    assert.throws(() => s.factory.modelPort(conn("openai", "api-key", { userId: "user-b" })),
      isRefusal("tenant_mismatch"));
    assert.throws(() => s.factory.speechPort(conn("openrouter", "api-key", { tenantId: "tenant-b" })),
      isRefusal("tenant_mismatch"));
  } finally { s.close(); }
});

test("route refusals from BK01 surface typed at the factory, never substituted", () => {
  const s = setup(fakeHttp().http);
  try {
    // Anthropic cannot serve speech at all.
    assert.throws(() => s.factory.speechPort(conn("anthropic", "api-key")), isRefusal("missing_route"));
    // A paused connection serves nothing.
    assert.throws(() => s.factory.modelPort(conn("openai", "api-key", { status: "paused" })),
      isRefusal("connection_not_active"));
    // ChatGPT generation is granted-only; no grant observed.
    assert.throws(() => s.factory.modelPort(conn("openai", "chatgpt-sign-in")),
      isRefusal("capability_unverified"));
    // Anthropic + ChatGPT sign-in is not a connection kind.
    assert.throws(() => s.factory.speechPort(conn("anthropic", "chatgpt-sign-in")),
      isRefusal("unknown_connection_kind"));
  } finally { s.close(); }
});

test("a resolved route with no landed adapter refuses adapter_unavailable instead of borrowing another route", () => {
  const s = setup(fakeHttp().http);
  try {
    // Generation resolves for all four API-key kinds (BK01), but the only
    // generation adapter in the repo is the OpenAI one; the factory must not
    // silently dispatch an Anthropic/OpenRouter/BAZE connection through it.
    for (const provider of ["anthropic", "openrouter", "ssu-baze"] as const)
      assert.throws(() => s.factory.modelPort(conn(provider, "api-key")),
        isRefusal("adapter_unavailable"), provider);
  } finally { s.close(); }
});

test("STT dispatches through the user's own OpenRouter connection, guarded and metered", async () => {
  const fake = fakeHttp();
  const s = setup(fake.http);
  try {
    const c = conn("openrouter", "api-key");
    s.credentials.store(refOf(c), { kind: "openrouter-api-key", apiKey: OPENROUTER_KEY });
    const port = s.factory.speechPort(c);
    assert.ok(isGuardedSpeechPort(port), "factory speech port must come from guardedSpeechPort");
    const result = await port.transcribe(CHUNK, MAI_TRANSCRIBE_PROFILE);
    assert.equal(result.text, "fixture transcript");
    assert.equal(result.accountedUSD, 0.001);
    assert.equal(result.budgetStop, null);
    assert.equal(fake.calls.length, 1);
    assert.equal(fake.calls[0]!.authorization, `Bearer ${OPENROUTER_KEY}`);
  } finally { s.close(); }
});

test("an absent credential refuses at call time as reauth_required and nothing is sent", async () => {
  const fake = fakeHttp();
  const s = setup(fake.http);
  try {
    const port = s.factory.modelPort(conn("openai", "api-key"));
    await assert.rejects(port.generate(request()), isFault("reauth_required"));
    assert.equal(fake.calls.length, 0);
  } finally { s.close(); }
});

test("revocation and rotation refuse at call time: the pinned connection version goes stale", async () => {
  const fake = fakeHttp();
  const s = setup(fake.http);
  try {
    const c = conn("openai", "api-key");
    s.credentials.store(refOf(c), { kind: "openai-api-key", apiKey: OPENAI_KEY });
    const port = s.factory.modelPort(c);
    await port.generate(request());
    // Rotation: the connection still pins version 1, the envelope is at 2.
    s.credentials.store(refOf(c), { kind: "openai-api-key", apiKey: "synthetic-rotated-key-3003" });
    await assert.rejects(port.generate(request()), isFault("reauth_required"));
    // Revocation: nothing remains to resolve.
    s.credentials.revoke(refOf(c));
    await assert.rejects(port.generate(request()), isFault("reauth_required"));
  } finally { s.close(); }
});

test("a stored payload whose kind disagrees with the connection is refused, never sent as another provider's key", async () => {
  const fake = fakeHttp();
  const s = setup(fake.http);
  try {
    const c = conn("openai", "api-key");
    // The envelope under this connectionId carries an Anthropic payload.
    s.credentials.store(refOf(c), { kind: "anthropic-api-key", apiKey: "synthetic-anthropic-key-4004" });
    await assert.rejects(s.factory.modelPort(c).generate(request()), isRefusal("credential_kind_mismatch"));
    assert.equal(fake.calls.length, 0);
  } finally { s.close(); }
});

test("rotation during the token preflight prevents OpenAI paid admission under the old credential", async () => {
  const c = conn("openai", "api-key");
  let preflights = 0;
  const s = setup(async input => {
    assert.equal(String(input), "https://api.openai.com/v1/responses/input_tokens");
    preflights++;
    s.credentials.store(refOf(c), { kind: "openai-api-key", apiKey: "synthetic-rotated" });
    return Response.json({ input_tokens: 10 });
  });
  try {
    s.credentials.store(refOf(c), { kind: "openai-api-key", apiKey: OPENAI_KEY });
    await assert.rejects(s.factory.modelPort(c).generate(request()), isFault("reauth_required"));
    assert.equal(preflights, 1);
    assert.equal(s.sql.rows("SELECT reservation FROM paid_receipts").length, 0);
  } finally { s.close(); }
});

test("revocation during a 429 backoff stops each OpenAI endpoint before retry", async () => {
  for (const endpoint of ["responses/input_tokens", "responses"]) {
    const c = conn("openai", "api-key");
    const calls: string[] = [];
    const s = setup(async input => {
      const path = new URL(String(input)).pathname.slice(4);
      calls.push(path);
      return path === endpoint ? Response.json({}, { status: 429 }) : Response.json({ input_tokens: 10 });
    }, async () => { s.credentials.revoke(c); });
    try {
      s.credentials.store(c, { kind: "openai-api-key", apiKey: OPENAI_KEY });
      await assert.rejects(s.factory.modelPort(c).generate(request()), isFault("reauth_required"));
      assert.deepEqual(calls, endpoint === "responses" ? ["responses/input_tokens", "responses"] : ["responses/input_tokens"]);
      const receipts = s.sql.rows("SELECT status, accounted_usd FROM paid_receipts").map(row => ({ ...row }));
      assert.deepEqual(receipts, endpoint === "responses" ? [{ status: "settled", accounted_usd: 0 }] : []);
    } finally { s.close(); }
  }
});

test("provider revocation does not erase unrelated SSU sessions (BK03 scope note)", () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const keys = masterKeyFromBase64(KEY, "test-v1");
    const school = new CredentialVault(sql, keys);
    const sessions = new SessionStore(sql, { ttlMs: 60_000 }, vaultCredentialBinding(school),
      () => Date.parse("2026-11-29T00:00:00Z"));
    school.store(
      { tenantId: "tenant-a", userId: "user-a", credentialId: "ssu-login" },
      { loginId: "20229999", password: "synthetic-pw-9f3" });
    const ref = { tenantId: "tenant-a", userId: "user-a", service: "lms" as const };
    const issued = sessions.issue(ref, "ssu-login");
    assert.ok(issued);
    const providers = new ProviderCredentialVault(sql, keys);
    const pref = { tenantId: "tenant-a", userId: "user-a", connectionId: "c-openai-api-key" };
    providers.store(pref, { kind: "openai-api-key", apiKey: OPENAI_KEY });
    assert.equal(providers.revoke(pref), true);
    assert.equal(providers.retrieve(pref), null);
    // The school session bound to the U18 credential is untouched.
    assert.equal(sessions.validate(ref, issued!.handle).status, "valid");
  } finally { close(); }
});
