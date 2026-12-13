import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault, type ModelRequest } from "../packages/contracts/src/model.js";
import type { ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { BAZE_SSU_UNBILLED_RULE } from "../packages/contracts/src/baze-pricing.js";
import {
  BAZE_OWNER_PIN, MODEL_CATALOG, TIER_BARS, resolveBazeOwnerPin,
} from "../packages/contracts/src/model-routing.js";
import type { BazeProfilePort } from "../packages/providers/src/baze.js";
import { buildBazeAccountPricingProfile, sampleBazeModelCards } from "../packages/providers/src/baze-pricing.js";
import { TenantProviderFactory } from "../packages/providers/src/provider-factory.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { unwrapDomainReply } from "../packages/contracts/src/domain-paid.js";
import { paidReply } from "../workers/gateway/src/durable/domain-paid-funding.js";

// BK11 — the real chat-completions shape of the owner's SSU account.
// Fixtures are sanitized from live responses taken 2026-12-13
// (docs/design/BAZE_BK11_LIVE_EVIDENCE.md): ids replaced, content
// shortened, usage numbers and the absence of a billing block kept
// exactly. The expected credits are the measured /credits/ deltas.
const DAY = "2026-12-13";
const DEEPSEEK = "deepseek-v4.1-flash";
const GLM = "glm-5.3-flash";
const CATALOG = { data: [
  { id: DEEPSEEK, pricing: { currency: "USD", per_tokens: 1_000_000, input: 0.3, output: 1.2 } },
  { id: GLM, pricing: { currency: "USD", per_tokens: 1_000_000, input: 0.15, output: 0.5 } },
] };
function profiles(): BazeProfilePort {
  const snapshot = sampleBazeModelCards(CATALOG, "2026-12-13T13:23:00Z");
  const observation = { fxRate: 1, fxObservedAt: DAY, creditConversionRate: 1, paymentFeeRate: 0,
    sourceRevision: "fixture-docs-rev", observedAt: DAY };
  const byModel = new Map([DEEPSEEK, GLM].map(modelId => [modelId, buildBazeAccountPricingProfile({
    profileId: `p-${modelId}`, profileVersion: 1, accountPseudonym: "acct-fixture", snapshot, modelId, observation })]));
  return { profileFor: m => byModel.get(m) ?? null };
}
const usageOf = (prompt: number, completion: number, reasoning: number) => ({
  completion_tokens: completion, prompt_tokens: prompt, total_tokens: prompt + completion,
  completion_tokens_details: { accepted_prediction_tokens: null, audio_tokens: null, reasoning_tokens: reasoning,
    rejected_prediction_tokens: null, text_tokens: null },
  prompt_tokens_details: { audio_tokens: null, cache_write_tokens: null, cached_tokens: 0, image_tokens: null, text_tokens: null },
});
// The real top-level shape: no `billing` key at all.
const realBody = (model: string, content: string, finish: string, usage: ReturnType<typeof usageOf>) => ({
  id: "fixture-chatcmpl", created: 1_797_000_000, model, object: "chat.completion",
  choices: [{ index: 0, finish_reason: finish, message: { role: "assistant", content, reasoning_content: "fixture reasoning",
    annotations: null, audio: null, function_call: null, refusal: null, tool_calls: null } }],
  metadata: null, moderation: null, service_tier: null, system_fingerprint: null, usage,
});
const DEEPSEEK_REPLY = realBody(DEEPSEEK, "1. Fixture tip.", "stop", usageOf(55, 573, 89)); // measured delta 5.7041
const GLM_REPLY = realBody(GLM, "# Fixture answer", "stop", usageOf(26, 536, 40)); // measured delta 5.2719, max_tokens 40 ignored
const DEEPSEEK_REASONING_ONLY = realBody(DEEPSEEK, "", "length", usageOf(42, 40, 40)); // measured delta 5.0606

function harness(respond: (payload: Record<string, unknown>) => { status: number; body: unknown }) {
  const calls: Record<string, unknown>[] = [];
  const http: typeof fetch = async (_url, init) => {
    const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push(payload);
    const { status, body } = respond(payload);
    return new Response(JSON.stringify(body), { status });
  };
  const { sql, close } = nodeSqlitePort();
  const credentials = new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 9).toString("base64"), "test-v1"));
  const meter = new SqlitePaidCounter(sql, "tenant-a", () => DAY, { subBudgetsUSD: { generation: 5 } });
  const conn: ProviderConnection = { connectionId: "deployment-ssu-baze", tenantId: "tenant-a", userId: "tenant-a",
    provider: "ssu-baze", credentialKind: "api-key", secretRef: "vault-ref:ssu-baze", credentialVersion: 1,
    status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1 };
  credentials.store(conn, { kind: "ssu-baze-api-key", apiKey: "synthetic-placeholder" });
  const uncapped = Object.fromEntries(BAZE_OWNER_PIN.models.filter(m => !m.requestCapHonored)
    .map(m => [m.modelId, m.cardMaxOutputTokens]));
  const factory = new TenantProviderFactory("tenant-a", "tenant-a", {
    credentials, meter, http, audio: { async readChunkAudio() { throw new Error("unused"); } },
    baze: { models: BAZE_OWNER_PIN.tierModels, profiles: profiles(), settlement: BAZE_SSU_UNBILLED_RULE,
      uncappedOutputTokens: uncapped, reasoningHeadroomTokens: BAZE_OWNER_PIN.reasoningHeadroomTokens },
  });
  return { calls, meter, port: factory.modelPort(conn), close };
}
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  tenantId: "tenant-a", requestId: "req-1", task: "notice-extract", effort: "medium",
  instructions: "Extract.", input: "fixture notice", maxOutputTokens: 1024, ...over,
});
const fault = (code: ModelFault["code"]) => (e: unknown) => e instanceof ModelFault && e.code === code;

test("a real response without a billing block settles by the measured rule: card USD x 1000 + 5 masking credits", async () => {
  const h = harness(() => ({ status: 200, body: DEEPSEEK_REPLY }));
  try {
    const result = await h.port.generate(request());
    assert.equal(result.model, DEEPSEEK);
    assert.equal(result.text, "1. Fixture tip.");
    assert.equal(result.receipt.outputTokens, 573); // reasoning tokens are inside completion_tokens
    const [receipt] = h.meter.receipts(DAY);
    assert.equal(receipt!.status, "settled");
    assert.equal(receipt!.nativeUnit, "credits");
    assert.equal(receipt!.nativeAmount, 5.7041); // the measured /credits/ delta
    assert.equal(receipt!.accountedUSD, 0.0057041);
    assert.equal(result.receipt.accountedUSD, receipt!.accountedUSD);
  } finally { h.close(); }
});

test("the owner pin routes low-tier tasks to glm and medium/high to deepseek, always at reasoning_effort high", async () => {
  const h = harness(p => ({ status: 200, body: p.model === GLM ? GLM_REPLY : DEEPSEEK_REPLY }));
  try {
    await h.port.generate(request({ requestId: "r-low", task: "daily-chat", effort: "low" }));
    await h.port.generate(request({ requestId: "r-med" }));
    await h.port.generate(request({ requestId: "r-high", task: "study-outline", effort: "high" }));
    assert.deepEqual(h.calls.map(c => c.model), [GLM, DEEPSEEK, DEEPSEEK]);
    assert.deepEqual(h.calls.map(c => c.reasoning_effort), ["high", "high", "high"]);
    // The caller's text budget plus the pinned reasoning headroom (MY07.3).
    assert.deepEqual(h.calls.map(c => c.max_tokens), [1024 + 4096, 1024 + 4096, 1024 + 4096]);
  } finally { h.close(); }
});

test("glm ignores max_tokens: admission is bounded by the card ceiling and the overrun output still settles", async () => {
  const h = harness(() => ({ status: 200, body: GLM_REPLY }));
  try {
    const result = await h.port.generate(request({ task: "daily-chat", effort: "low", maxOutputTokens: 40 }));
    assert.equal(result.receipt.outputTokens, 536);
    const [receipt] = h.meter.receipts(DAY);
    assert.equal(receipt!.status, "settled");
    assert.equal(receipt!.nativeAmount, 5.2719);
    // The card ceiling (131072 output tokens) plus masking bounded admission, not 40 tokens.
    assert.ok(receipt!.boundUSD >= (131_072 * 0.5) / 1e6 + 0.005);
  } finally { h.close(); }
});

test("the reasoning headroom is counted in deepseek admission, so a reasoning-heavy reply settles within the bound", async () => {
  const heavy = realBody(DEEPSEEK, "{}", "stop", usageOf(55, 900 + 3000, 3000));
  const h = harness(() => ({ status: 200, body: heavy }));
  try {
    const result = await h.port.generate(request({ maxOutputTokens: 900 }));
    assert.equal(result.receipt.outputTokens, 3900); // above the caller's 900, inside 900 + headroom
    const [receipt] = h.meter.receipts(DAY);
    assert.equal(receipt!.status, "settled");
    assert.ok(receipt!.boundUSD >= (64 * 0.3 + (900 + 4096) * 1.2) / 1e6 + 0.005);
  } finally { h.close(); }
});

test("a reply whose budget went to reasoning is invalid output, but its known charge settles (not unknown)", async () => {
  const h = harness(() => ({ status: 200, body: DEEPSEEK_REASONING_ONLY }));
  try {
    await assert.rejects(h.port.generate(request({ maxOutputTokens: 40 })), fault("invalid_output"));
    const [receipt] = h.meter.receipts(DAY);
    assert.equal(receipt!.status, "settled");
    assert.equal(receipt!.nativeAmount, 5.0606);
  } finally { h.close(); }
});

test("credits exhausted, rate limited and revoked key refuse honestly at zero charge, with no substitute route", async () => {
  for (const [status, code] of [[402, "budget_wait"], [429, "budget_wait"], [401, "reauth_required"]] as const) {
    const h = harness(() => ({ status, body: { error: { message: "fixture" } } }));
    try {
      await assert.rejects(h.port.generate(request()), fault(code));
      assert.equal(h.calls.length, 1);
      const [receipt] = h.meter.receipts(DAY);
      assert.equal(receipt!.status, "settled");
      assert.equal(receipt!.accountedUSD, 0);
    } finally { h.close(); }
  }
});

// BK11.1: the student is told which of the two happened, so the gateway's 402 and 429 cross the Durable Object reply as
// typed reasons (never the provider's message), still refusals before any charge.
test("credits exhausted and rate limited cross the typed reply as their own reasons, the provider message never", async () => {
  for (const [status, code] of [[402, "credits_exhausted"], [429, "rate_limited"]] as const) {
    const h = harness(() => ({ status, body: { error: { message: "fixture provider text" } } }));
    try {
      const reply = await paidReply(() => h.port.generate(request()));
      assert.deepEqual(reply, { ok: false, code });
      await assert.rejects(async () => unwrapDomainReply(reply), (e: unknown) =>
        e instanceof ModelFault && e.code === "budget_wait" && !e.message.includes("fixture provider text")
        && (e as { limit?: unknown }).limit === code);
    } finally { h.close(); }
  }
});

test("the owner pin overrides the tier bars explicitly and leaves the bars unchanged", () => {
  assert.deepEqual({ ...TIER_BARS }, { low: 15, medium: 30, high: 45 });
  const high = resolveBazeOwnerPin(MODEL_CATALOG, "high")!;
  assert.equal(high.assignment.modelId, DEEPSEEK);
  assert.equal(high.assignment.effort, "high");
  assert.equal(high.bar, 45);
  assert.equal(high.clearsBar, false);
  assert.match(high.reason, /overrides the high bar/);
  const low = resolveBazeOwnerPin(MODEL_CATALOG, "low")!;
  assert.equal(low.assignment.modelId, GLM);
  assert.equal(low.clearsBar, true);
});
