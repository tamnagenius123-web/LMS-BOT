import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { KeyVaultPort, ModelRequest } from "../packages/contracts/src/model.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import type { BazeReceiptValidation } from "../packages/contracts/src/baze-pricing.js";
import type { SpeechAudioPort } from "../packages/providers/src/openrouter-speech.js";
import {
  BazeGatewayAdapter, BazeRateLimiter, BAZE_CHAT_URL, type BazeProfilePort,
} from "../packages/providers/src/baze.js";
import { sampleBazeModelCards, buildBazeAccountPricingProfile } from "../packages/providers/src/baze-pricing.js";
import {
  ProviderFactoryRefusal, TenantProviderFactory,
} from "../packages/providers/src/provider-factory.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";

// BK06 — SSU BAZE adapter. Synthetic fixtures only: a synthetic catalog,
// synthetic pricing profiles built through the real BK09.1/BK09.2 code, a
// fake gateway transport, and a synthetic key in non-key-shaped form.
// No live gateway call is made or claimed.
const DAY = "2026-11-29";
const KEY = Buffer.alloc(32, 7).toString("base64");
const BAZE_KEY = "synthetic-baze-key-3003";
const CHAT_MODEL = "fixture-chat-1";
const FREE_MODEL = "fixture-free-1";

const CATALOG = {
  data: [
    { id: CHAT_MODEL, pricing: { currency: "USD", per_tokens: 1_000_000, input: 0.27, output: 1.1 } },
    { id: FREE_MODEL, pricing: { currency: "USD", per_tokens: 1_000_000, input: 0, output: 0 } },
    { id: "fixture-unpriced-1" },
  ],
};
const OBSERVATION = {
  fxRate: 1400, fxObservedAt: "2026-11-29T00:00:00Z", creditConversionRate: 1,
  paymentFeeRate: 0, sourceRevision: "fixture-docs-rev-1", observedAt: "2026-11-29T00:00:00Z",
};
function profilesFixture(): BazeProfilePort {
  const snapshot = sampleBazeModelCards(CATALOG, "2026-11-29T00:00:00Z");
  const byModel = new Map<string, ReturnType<typeof buildBazeAccountPricingProfile>>();
  for (const modelId of [CHAT_MODEL, FREE_MODEL])
    byModel.set(modelId, buildBazeAccountPricingProfile({
      profileId: `profile-${modelId}`, profileVersion: 1, accountPseudonym: "acct-fixture",
      snapshot, modelId, observation: OBSERVATION,
    }));
  return { profileFor: modelId => byModel.get(modelId) ?? null };
}

// Gateway-reported billing for the happy path: field-consistent with the
// profile (fx 1400, conversion 1, fee 0). The adapter must take both
// numbers from the gateway, never recompute them.
const BILLING = {
  cost_usd: 0.0000082, exchange_rate: 1400, credit_conversion_rate: 1,
  payment_fee_rate: 0, deducted_credit: 0.0115,
};
function chatBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "chatcmpl-fixture-1", model: CHAT_MODEL,
    choices: [{ message: { role: "assistant", content: "fixture answer" } }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
    billing: { ...BILLING },
    ...over,
  };
}
function fakeHttp(handler: (url: string) => { status: number; body: unknown }) {
  const calls: { url: string; authorization: string | null; payload: Record<string, unknown> }[] = [];
  const http: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const payload = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
    calls.push({ url, authorization: headers.get("authorization"), payload });
    const { status, body } = handler(url);
    return new Response(JSON.stringify(body), { status });
  };
  return { http, calls };
}
const fixtureAudio: SpeechAudioPort = {
  async readChunkAudio() { return { bytes: new Uint8Array([1, 2, 3, 4]), format: "mp3" }; },
};
const bazeConn = (over: Partial<ProviderConnection> = {}): ProviderConnection => ({
  connectionId: "c-ssu-baze", tenantId: "tenant-a", userId: "user-a",
  provider: "ssu-baze", credentialKind: "api-key", secretRef: "vault-ref:ssu-baze",
  credentialVersion: 1, status: "active", capabilityObservations: {},
  pricingRevision: null, routeRevision: 1, ...over,
});
function setup(http: typeof fetch, baze?: { models: Readonly<Record<"low" | "medium" | "high", string>>; profiles: BazeProfilePort }) {
  const { sql, close } = nodeSqlitePort();
  const credentials = new ProviderCredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const meter = new SqlitePaidCounter(sql, "tenant-a", () => DAY, { subBudgetsUSD: { generation: 5 } });
  const factory = new TenantProviderFactory("tenant-a", "user-a", {
    credentials, meter, audio: fixtureAudio, http, sleep: async () => {},
    ...(baze ? { baze } : {}),
  });
  const c = bazeConn();
  credentials.store(
    { tenantId: c.tenantId, userId: c.userId, connectionId: c.connectionId },
    { kind: "ssu-baze-api-key", apiKey: BAZE_KEY });
  return { sql, close, credentials, meter, factory, conn: c };
}
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  tenantId: "tenant-a", requestId: "req-1", task: "daily-chat", effort: "low",
  instructions: "Answer briefly.", input: "hello", maxOutputTokens: 64, ...over,
});
const allEfforts = (model: string) => ({ low: model, medium: model, high: model });
const isFault = (code: ModelFault["code"]) => (error: unknown) =>
  error instanceof ModelFault && error.code === code;

test("generation dispatches through the user's own BAZE connection; settlement is the gateway-reported billing", async () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const s = setup(fake.http, { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() });
  try {
    const result = await s.factory.modelPort(s.conn).generate(request());
    assert.equal(result.provider, "ssu-baze"); // never reported as a direct OpenAI call
    assert.equal(result.model, CHAT_MODEL);
    assert.equal(result.text, "fixture answer");
    assert.equal(result.receipt.providerRequestId, "chatcmpl-fixture-1");
    assert.equal(result.receipt.inputTokens, 10);
    assert.equal(result.receipt.outputTokens, 5);
    assert.equal(result.receipt.accountedUSD, BILLING.cost_usd); // gateway-reported, not recomputed
    assert.equal(fake.calls.length, 1);
    assert.equal(fake.calls[0]!.url, BAZE_CHAT_URL);
    assert.equal(fake.calls[0]!.authorization, `Bearer ${BAZE_KEY}`); // the user's own key only
    assert.equal(fake.calls[0]!.payload.model, CHAT_MODEL);
    assert.equal(fake.calls[0]!.payload.reasoning_effort, "high"); // BK11: always high
    assert.deepEqual(Object.keys(fake.calls[0]!.payload).sort(), ["max_tokens", "messages", "model", "reasoning_effort"]);
    const receipts = s.meter.receipts(DAY);
    assert.equal(receipts.length, 1);
    const r = receipts[0]!;
    assert.equal(r.status, "settled");
    assert.equal(r.payer, "user");
    assert.equal(r.route, "generation");
    assert.equal(r.connectionId, "c-ssu-baze");
    assert.equal(r.credentialVersion, 1);
    assert.equal(r.accountedUSD, BILLING.cost_usd);
    assert.equal(r.nativeAmount, BILLING.deducted_credit); // credits recorded natively beside USD
    assert.equal(r.nativeUnit, "credits");
  } finally { s.close(); }
});

test("the BAZE port exposes no decision surface: Jev is not a fallback and the Decider is not here", async () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const s = setup(fake.http, { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() });
  try {
    const port = s.factory.modelPort(s.conn) as { choose?: unknown };
    assert.equal(port.choose, undefined);
  } finally { s.close(); }
});

test("the factory refuses BAZE binding when the composition root configured no catalog/profile binding", () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const s = setup(fake.http);
  try {
    assert.throws(() => s.factory.modelPort(s.conn),
      (e: unknown) => e instanceof ProviderFactoryRefusal && e.code === "adapter_unavailable");
  } finally { s.close(); }
});

test("a model with no current pricing profile is off the allowlist: refused before any dispatch", async () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const empty: BazeProfilePort = { profileFor: () => null };
  const s = setup(fake.http, { models: allEfforts("fixture-unpriced-1"), profiles: empty });
  try {
    await assert.rejects(s.factory.modelPort(s.conn).generate(request()), isFault("invalid_input"));
    assert.equal(fake.calls.length, 0);
    assert.equal(s.meter.receipts(DAY).length, 0);
  } finally { s.close(); }
});

test("the rate limiter admits 120 dispatches per 60 s per member and no more, by construction", async () => {
  const t0 = 1_700_000_000_000;
  const limiter = new BazeRateLimiter(() => t0 + 120);
  for (let i = 0; i < 120; i++) assert.equal(limiter.tryAcquire(t0 + i), true);
  assert.equal(limiter.tryAcquire(t0 + 120), false);
  assert.equal(limiter.tryAcquire(t0 + 60_001), true); // the window slides

  // A second limiter, filled to the cap at the adapter's own clock.
  const full = new BazeRateLimiter(() => t0 + 120);
  for (let i = 0; i < 120; i++) assert.equal(full.tryAcquire(t0 + i), true);
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const { sql, close } = nodeSqlitePort();
  try {
    const meter = new SqlitePaidCounter(sql, "tenant-a", () => DAY, { subBudgetsUSD: { generation: 5 } });
    const vault: KeyVaultPort = { resolve: async () => BAZE_KEY };
    const adapter = new BazeGatewayAdapter("tenant-a", "vault-ref:ssu-baze", vault, meter, fake.http, {
      models: allEfforts(CHAT_MODEL), profiles: profilesFixture(), rateLimiter: full,
      userId: "user-a", connectionId: "c-ssu-baze", credentialVersion: 1, now: () => new Date(t0 + 120),
    });
    // The limiter is still full at the adapter's clock: refused pre-dispatch.
    await assert.rejects(adapter.generate(request()), (e: unknown) => isFault("budget_wait")(e)
      && (e as { limit?: unknown }).limit === "rate_limited"); // BK11.1: the student waits, the same as the gateway's 429
    assert.equal(fake.calls.length, 0);
    assert.equal(meter.receipts(DAY).length, 0);
  } finally { close(); }
});

test("a response without a billing block leaves the charge unknown: bound retained, receipt unknown", async () => {
  const body = chatBody(); delete body.billing;
  const fake = fakeHttp(() => ({ status: 200, body }));
  const s = setup(fake.http, { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() });
  try {
    await assert.rejects(s.factory.modelPort(s.conn).generate(request()), isFault("provider_failed"));
    const receipts = s.meter.receipts(DAY);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0]!.status, "unknown");
    assert.ok(s.meter.routeUsage(DAY).generation! > 0); // the full bound stays debited
  } finally { s.close(); }
});

test("FX drift against the profile settles on gateway numbers and reports the drift", async () => {
  const drifted = chatBody({ billing: { ...BILLING, exchange_rate: 1450 } });
  const fake = fakeHttp(() => ({ status: 200, body: drifted }));
  const seen: BazeReceiptValidation[] = [];
  const { sql, close } = nodeSqlitePort();
  try {
    const meter = new SqlitePaidCounter(sql, "tenant-a", () => DAY, { subBudgetsUSD: { generation: 5 } });
    const vault: KeyVaultPort = { resolve: async () => BAZE_KEY };
    const adapter = new BazeGatewayAdapter("tenant-a", "vault-ref:ssu-baze", vault, meter, fake.http, {
      models: allEfforts(CHAT_MODEL), profiles: profilesFixture(), rateLimiter: new BazeRateLimiter(),
      userId: "user-a", connectionId: "c-ssu-baze", credentialVersion: 1,
      onBillingDrift: v => { seen.push(v); },
    });
    const result = await adapter.generate(request());
    assert.equal(result.receipt.accountedUSD, BILLING.cost_usd);
    assert.equal(seen.length, 1);
    assert.equal(seen[0]!.consistent, false);
    assert.deepEqual(seen[0]!.findings.map(f => f.code), ["fx_mismatch"]);
    assert.equal(meter.receipts(DAY)[0]!.status, "settled");
  } finally { close(); }
});

test("a free model charged credits is an impossible billing block: refused as invalid output", async () => {
  const charged = chatBody({ model: FREE_MODEL, billing: { ...BILLING, cost_usd: 0, deducted_credit: 0.5 } });
  const fake = fakeHttp(() => ({ status: 200, body: charged }));
  const { sql, close } = nodeSqlitePort();
  try {
    const meter = new SqlitePaidCounter(sql, "tenant-a", () => DAY, { subBudgetsUSD: { generation: 5 } });
    const vault: KeyVaultPort = { resolve: async () => BAZE_KEY };
    const adapter = new BazeGatewayAdapter("tenant-a", "vault-ref:ssu-baze", vault, meter, fake.http, {
      models: allEfforts(FREE_MODEL), profiles: profilesFixture(), rateLimiter: new BazeRateLimiter(),
      userId: "user-a", connectionId: "c-ssu-baze", credentialVersion: 1,
    });
    await assert.rejects(adapter.generate(request()), isFault("invalid_output"));
    assert.equal(meter.receipts(DAY)[0]!.status, "unknown");
  } finally { close(); }
});

test("a response naming a different model is refused with no fallback and exactly one dispatch", async () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody({ model: "some-other-model" }) }));
  const s = setup(fake.http, { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() });
  try {
    await assert.rejects(s.factory.modelPort(s.conn).generate(request()), isFault("invalid_output"));
    assert.equal(fake.calls.length, 1);
  } finally { s.close(); }
});

test("401 settles at zero as reauth_required; 500 keeps the outcome unknown", async () => {
  const fake401 = fakeHttp(() => ({ status: 401, body: { error: "unauthorized" } }));
  const s1 = setup(fake401.http, { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() });
  try {
    await assert.rejects(s1.factory.modelPort(s1.conn).generate(request()), isFault("reauth_required"));
    const r = s1.meter.receipts(DAY)[0]!;
    assert.equal(r.status, "settled");
    assert.equal(r.accountedUSD, 0);
  } finally { s1.close(); }

  const fake500 = fakeHttp(() => ({ status: 500, body: { error: "boom" } }));
  const s2 = setup(fake500.http, { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() });
  try {
    await assert.rejects(s2.factory.modelPort(s2.conn).generate(request()), isFault("provider_failed"));
    assert.equal(s2.meter.receipts(DAY)[0]!.status, "unknown");
  } finally { s2.close(); }
});

test("the factory stays tenant-bound for BAZE connections", () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const s = setup(fake.http, { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() });
  try {
    assert.throws(() => s.factory.modelPort(bazeConn({ tenantId: "tenant-b" })),
      (e: unknown) => e instanceof ProviderFactoryRefusal && e.code === "tenant_mismatch");
  } finally { s.close(); }
});

test("a BAZE request ID binds one member's generation including its original payload", async () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const baze = { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() };
  const s = setup(fake.http, baze);
  try {
    const port = s.factory.modelPort(s.conn);
    await port.generate(request());
    await assert.rejects(port.generate(request()), isFault("provider_failed"));
    await assert.rejects(port.generate(request({ input: "other" })), isFault("budget_wait"));
    assert.equal(fake.calls.length, 1);
    assert.equal(s.meter.receipts(DAY).length, 1);

    const other = bazeConn({ userId: "user-b" });
    s.credentials.store(other, { kind: "ssu-baze-api-key", apiKey: BAZE_KEY });
    const factory = new TenantProviderFactory(other.tenantId, other.userId, {
      credentials: s.credentials, meter: s.meter, audio: fixtureAudio, http: fake.http, baze,
    });
    await factory.modelPort(other).generate(request());
    assert.equal(fake.calls.length, 2);
    assert.equal(s.meter.receipts(DAY).length, 2);
  } finally { s.close(); }
});

test("BAZE binding refuses a meter that records charges without request IDs", () => {
  const fake = fakeHttp(() => ({ status: 200, body: chatBody() }));
  const baze = { models: allEfforts(CHAT_MODEL), profiles: profilesFixture() };
  const s = setup(fake.http, baze);
  try {
    const meter = { run: s.meter.run.bind(s.meter), runRouted: s.meter.runRouted.bind(s.meter) };
    const factory = new TenantProviderFactory(s.conn.tenantId, s.conn.userId, {
      meter, credentials: s.credentials, audio: fixtureAudio, http: fake.http, baze,
    });
    assert.throws(() => factory.modelPort(s.conn),
      (e: unknown) => e instanceof ProviderFactoryRefusal && e.code === "adapter_unavailable");
    assert.equal(fake.calls.length, 0);
  } finally { s.close(); }
});
