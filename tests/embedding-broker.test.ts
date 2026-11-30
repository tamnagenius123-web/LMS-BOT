import assert from "node:assert/strict";
import test from "node:test";
import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL, type ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import { TenantProviderFactory } from "../packages/providers/src/provider-factory.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { hostedEmbeddingProfile } from "../packages/providers/src/embedding-batch.js";
import type { EmbeddingTerms } from "../packages/providers/src/embedding-broker.js";
import type { CourseDocumentTarget } from "../packages/providers/src/document-indexing.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";

function setup(provider: "openai" | "openrouter" = "openrouter", funded: boolean | number = true) {
  const { sql, close } = nodeSqlitePort();
  const credentials = new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 5).toString("base64"), "test"));
  const connections = new ConnectionService(sql, { credentials, checks: { check: async () => null } });
  const c: ProviderConnection = { tenantId: "tenant-test", userId: "student-test", connectionId: "connection-test",
    provider, credentialKind: "api-key", secretRef: "test-ref", credentialVersion: 1, routeRevision: 0,
    pricingRevision: "fixture-price", status: "active", capabilityObservations: {} };
  credentials.store(c, { kind: provider === "openrouter" ? "openrouter-api-key" : "openai-api-key", apiKey: "synthetic-test-only" });
  connections.registerConnection(c);
  connections.switchRoute(c.tenantId, c.userId, "embedding", c.connectionId);
  const model = provider === "openrouter" ? QWEN_EMBEDDING_MODEL : OPENAI_EMBEDDING_MODEL;
  const policy: EmbeddingTerms = { model, modelRevision: "fixture-model", priceSnapshot: "fixture-price",
    billing: provider === "openrouter" ? "openrouter-credits" : "direct-openai",
    startsAtMs: 100, endsAtMs: 110, endpoint: provider === "openrouter" ? "nebius" : "openai",
    usdPerMillion: 0.02, upperUSDPerMillion: 0.03, tokenizer: { revision: "test-tokenizer", countInput: () => 20 } };
  const profile = hostedEmbeddingProfile({ ...policy, tokenizerRevision: policy.tokenizer.revision, payerRef: c.connectionId });
  const options = { now: () => 105, termsFor: () => policy, connections };
  const request = { attemptId: "index-job-1", index: profile, items: [{ role: "query", text: "강의 질문" }] } as const;
  const calls: { url: string; options: RequestInit | undefined }[] = [];
  const axis = Array.from({length: 1024}, (_, i) => Number(i === 0));
  const body = { model, id: "gen-fixture", provider: provider === "openrouter" ? "Nebius" : "openai",
    data: [{ index: 0, embedding: axis }], usage: { prompt_tokens: 20, cost: 0.0000004, is_byok: false } };
  let reply: (url: string, init?: RequestInit) => Response | Promise<Response> =
    () => Response.json(body, { headers: { "x-request-id": "req-fixture" } });
  const open = () => {
    const meter = new SqlitePaidCounter(sql, c.tenantId, () => "2026-11-30", { capUSD: 5,
      subBudgetsUSD: funded === false ? {} : { embedding: typeof funded === "number" ? funded : 0.1 } });
    const factory = new TenantProviderFactory(c.tenantId, c.userId, { credentials, meter, audio: { readChunkAudio: async () => assert.fail() },
      embedding: options, http: async (url, init) => { calls.push({ url: String(url), options: init }); return reply(String(url), init); } });
    return { meter, factory };
  };
  return { open, close, request, calls, body, policy, options, connections, c, axis, setReply: (next: typeof reply) => { reply = next; } };
}

test("selected Qwen batch is routed, paid once on the shared counter and never purchased again after reopening", async () => {
  const s = setup();
  try {
    const { meter, factory } = s.open();
    const result = await factory.embed(s.request);
    assert.equal(result.mode, "dense");
    if (result.mode === "dense") {
      assert.deepEqual(result.vectors[0], s.axis);
      assert.equal(result.provider, "Nebius");
      assert.equal(result.requestId, "gen-fixture");
    }
    const wire = JSON.parse(String(s.calls[0]?.options?.body));
    assert.deepEqual(wire.provider, { only: ["nebius"], allow_fallbacks: false, max_price: { prompt: 0.03 } });
    assert.match(wire.input[0], /^Instruct: .*\nQuery: 강의 질문$/s);
    assert.equal(s.calls[0]?.url, "https://openrouter.ai/api/v1/embeddings");
    assert.equal(s.calls[0]?.options?.redirect, "error");
    assert.deepEqual(meter.receipts().map(r => [r.route, r.payer, r.credentialVersion, r.boundUSD, r.accountedUSD, r.nativeAmount]),
      [["embedding", "user", 1, 0.0000006, 0.0000004, 20]]);
    assert.equal((await s.open().factory.embed(s.request)).mode, "lexical");
    assert.equal((await factory.embed({ ...s.request, items: [{ role: "document", text: "다른 원문" }] })).mode, "lexical");
    assert.equal(s.calls.length, 1);
  } finally { s.close(); }
});

function documentJob(s: ReturnType<typeof setup>, beforeReply?: () => Promise<void>) {
  const source = { tenantId: s.c.tenantId, artifactId: "notice", revisionId: "r1" };
  const candidate = { corpus: "course", ref: { ...source, anchor: { kind: "body" } }, contentHash: "one" } as const;
  const lengths = [600, 400, 2, 2, 2, 2, 2, 2, 2];
  const chunks = lengths.map((length, i) => ({ id: "chunk-" + i, candidate,
    mode: "bounded" as const, input: String(i).repeat(length) }));
  s.policy.tokenizer.countInput = text => text.length;
  const saved = new Map<string, string[]>();
  const flags = { allowed: true, stopAfter: Infinity, failPublish: false };
  const target: CourseDocumentTarget = {
    async read(owner, ref) {
      assert.deepEqual(owner, { tenantId: s.c.tenantId, userId: s.c.userId });
      assert.deepEqual(ref, source);
      return { contentHash: "one", passages: [...chunks, { ...chunks[0]!, id: "oversize", mode: "lexical-only" }] };
    },
    async state(batch, phase) {
      if (!flags.allowed) return "paused";
      if (saved.has(batch.id)) return "indexed";
      return phase === "readback" || saved.size < flags.stopAfter ? "eligible" : "paused";
    },
    async publishIfCurrent(batch, result) {
      if (flags.failPublish || !flags.allowed) return false;
      assert.equal(result.vectors.length, batch.passageIds.length);
      saved.set(batch.id, [...batch.passageIds]);
      return true;
    },
  };
  s.setReply(async (_url, init) => {
    await beforeReply?.();
    const inputs = JSON.parse(String(init?.body)).input as string[];
    const tokens = inputs.reduce((n, input) => n + input.length, 0);
    return Response.json({ ...s.body, data: inputs.map((_, index) => ({ index, embedding: s.axis })),
      usage: { ...s.body.usage, prompt_tokens: tokens, cost: tokens * s.policy.usdPerMillion / 1_000_000 } });
  });
  return { target, flags, saved, chunks, job: { source, indexRevision: "gen", index: s.request.index } };
}

test("document indexing resumes at the next canonical microbatch after foreground work yields", async () => {
  const s = setup();
  try {
    const { job, target, flags, saved } = documentJob(s);
    flags.stopAfter = 1;
    const first = await s.open().factory.indexDocuments(job, target);
    assert.equal(first.status, "paused");
    assert.deepEqual([...saved.values()], [["chunk-0", "chunk-1"]]);
    flags.stopAfter = Infinity;
    const second = await s.open().factory.indexDocuments(job, target);
    assert.deepEqual(second, { status: "complete", indexed: 9, lexicalOnly: 1 });
    assert.deepEqual([...saved.values()].map(ids => ids.length), [2, 6, 1]);
    assert.equal((await s.open().factory.indexDocuments(job, target)).status, "complete");
    assert.equal(s.calls.length, 3);
    assert.deepEqual(s.open().meter.receipts().map(r => r.nativeAmount).sort((a,b) => Number(a)-Number(b)), [2,12,1000]);
  } finally { s.close(); }
});

test("interrupted publication and lost authority stop indexing without re-purchasing a batch after reopening", async () => {
  const s = setup();
  try {
    const { job, target, flags } = documentJob(s);
    flags.failPublish = true;
    assert.equal((await s.open().factory.indexDocuments(job, target)).status, "paused");
    flags.failPublish = false;
    assert.equal((await s.open().factory.indexDocuments(job, target)).status, "paused");
    assert.equal(s.calls.length, 1);
    const revised = { ...job, indexRevision: "new-gen" };
    flags.allowed = false;
    assert.equal((await s.open().factory.indexDocuments(revised, target)).status, "paused");
    assert.equal(s.calls.length, 1);
  } finally { s.close(); }
});

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test("foreground arrival during a document send keeps the paid batch and yields before the next one", async () => {
  const s = setup();
  const sent = signal(), reply = signal();
  try {
    const { job, target, flags, saved } = documentJob(s, async () => { sent.resolve(); await reply.promise; });
    const work = s.open().factory.indexDocuments(job, target);
    await sent.promise;
    flags.stopAfter = 0;
    reply.resolve();
    const yielded = await work;
    assert.equal(yielded.status, "paused");
    assert.equal(yielded.indexed, 2);
    assert.deepEqual([...saved.values()], [["chunk-0", "chunk-1"]]);
    assert.deepEqual(s.open().meter.receipts().map(r => [r.status, r.nativeAmount]), [["settled", 1000]]);
    assert.equal((await s.open().factory.embed(s.request)).mode, "dense");
    assert.match(JSON.parse(String(s.calls[1]?.options?.body)).input[0], /^Instruct:/);
    flags.stopAfter = Infinity;
    assert.deepEqual(await s.open().factory.indexDocuments(job, target), { status: "complete", indexed: 9, lexicalOnly: 1 });
    assert.equal(s.calls.length, 4);
    assert.deepEqual([...saved.values()].map(ids => ids.length), [2, 6, 1]);
  } finally { reply.resolve(); s.close(); }
});

test("withdrawing source access during the same document send settles the cost and withholds publication", async () => {
  const s = setup();
  const sent = signal(), reply = signal();
  try {
    const { job, target, flags, saved } = documentJob(s, async () => { sent.resolve(); await reply.promise; });
    const work = s.open().factory.indexDocuments(job, target);
    await sent.promise;
    flags.allowed = false;
    reply.resolve();
    assert.deepEqual(await work, { status: "paused", reason: "unverified-response", indexed: 0, lexicalOnly: 1 });
    assert.deepEqual(s.open().meter.receipts().map(r => [r.status, r.nativeAmount]), [["settled", 1000]]);
    assert.equal(saved.size, 0);
    flags.allowed = true;
    assert.deepEqual(await s.open().factory.indexDocuments(job, target), { status: "paused", reason: "prior-attempt", indexed: 0, lexicalOnly: 1 });
    assert.equal(s.calls.length, 1);
  } finally { reply.resolve(); s.close(); }
});

test("a document job stops before the next unaffordable batch and validates all source pointers before purchase", async () => {
  const s = setup("openrouter", 0.0000300);
  try {
    const { job, target, chunks, saved } = documentJob(s);
    const last = chunks.at(-1)!;
    chunks[chunks.length - 1] = { ...last, candidate: { ...last.candidate, ref: { ...last.candidate.ref, revisionId: "another" } } };
    assert.equal((await s.open().factory.indexDocuments(job, target)).status, "paused");
    assert.equal(s.calls.length, 0);
    chunks[chunks.length - 1] = last;
    // Use the full admitted rate: the first batch consumes all available credit.
    s.policy.usdPerMillion = s.policy.upperUSDPerMillion;
    const actual = await s.open().factory.indexDocuments(job, target);
    assert.deepEqual(actual, { status: "paused", reason: "budget", indexed: 2, lexicalOnly: 1 });
    assert.equal(s.calls.length, 1);
    assert.equal(saved.size, 1);
  } finally { s.close(); }
});

test("a shorter-than-submitted response is settled at its reported usage and supplies no vectors", async () => {
  for (const provider of ["openrouter", "openai"] as const) {
    const s = setup(provider);
    try {
      s.body.usage.prompt_tokens = 8;
      const { factory, meter } = s.open();
      assert.deepEqual(await factory.embed(s.request), { mode: "lexical", reason: "unverified-response" });
      assert.equal(meter.receipts()[0]?.nativeAmount, 8);
      assert.equal(meter.receipts()[0]?.accountedUSD, provider === "openrouter" ? s.body.usage.cost : 0.00000016);
    } finally { s.close(); }
  }
});

test("a zero-dollar reservation refused before transport can resume; a delivered zero-dollar request cannot repeat", async () => {
  const s = setup();
  try {
    const { job, target, flags, saved } = documentJob(s);
    let admissions = 0;
    const state = target.state;
    target.state = async (batch, phase) => {
      if (phase === "dispatch" && ++admissions === 2) flags.stopAfter = 0;
      return state(batch, phase);
    };
    assert.equal((await s.open().factory.indexDocuments(job, target)).status, "paused");
    assert.equal(s.calls.length, 0);
    assert.equal(s.open().meter.receipts()[0]?.accountedUSD, 0);
    flags.stopAfter = Infinity;
    assert.equal((await s.open().factory.indexDocuments(job, target)).status, "complete");
    assert.equal(saved.size, 3);
    s.body.usage.cost = 0;
    s.setReply(() => Response.json(s.body));
    s.policy.tokenizer.countInput = () => 20;
    assert.equal((await s.open().factory.embed(s.request)).mode, "dense");
    assert.deepEqual(await s.open().factory.embed(s.request), { mode: "lexical", reason: "prior-attempt" });
    assert.equal(s.calls.length, 4);
  } finally { s.close(); }
});

test("contradictory router charges keep the original hold and suppress vectors", async () => {
  const s = setup();
  try {
    s.setReply(url => url.endsWith("/embeddings") ? Response.json({ ...s.body, provider: null, usage: { ...s.body.usage, cost: 0 } })
      : Response.json({ data: { id: s.body.id, model: s.body.model, provider_name: "Nebius",
        native_tokens_prompt: 20, is_byok: false, total_cost: s.body.usage.cost } }));
    const { factory, meter } = s.open();
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(meter.receipts()[0]?.status, "unknown");
    assert.equal(meter.receipts()[0]?.accountedUSD, null);
    assert.equal((await s.open().factory.embed(s.request)).mode, "lexical");
    assert.equal(s.calls.length, 2);
  } finally { s.close(); }
});

test("a router receipt with conflicting or solely normalized token counts cannot certify a complete embedding input", async () => {
  for (const scenario of ["conflicting", "normalized"]) {
    const s = setup();
    try {
      s.setReply(url => url.endsWith("/embeddings")
        ? Response.json({ id: s.body.id, model: s.body.model, data: s.body.data,
          usage: scenario === "conflicting" ? { prompt_tokens: 20 } : {} })
        : Response.json({ data: { id: s.body.id, model: s.body.model, provider_name: "Nebius", is_byok: false,
          total_cost: s.body.usage.cost, tokens_prompt: 20, ...(scenario === "conflicting" && { native_tokens_prompt: 8 }) } }));
      const { factory, meter } = s.open();
      assert.equal((await factory.embed(s.request)).mode, "lexical");
      assert.equal(meter.receipts()[0]?.accountedUSD, s.body.usage.cost);
      assert.equal(meter.receipts()[0]?.nativeAmount, scenario === "conflicting" ? 8 : null);
      assert.equal(s.calls.length, 2);
    } finally { s.close(); }
  }
});

test("revoked notebook authority before the purchase or receipt cannot forward a query or disclose vectors", async () => {
  for (const stage of ["before-send", "before-receipt", "before-disclosure"]) {
    const s = setup();
    try {
      let permitted = stage !== "before-send";
      s.setReply(() => {
        permitted = false;
        return Response.json(stage === "before-receipt" ? { id: s.body.id, model: s.body.model, data: s.body.data } : s.body);
      });
      const { factory, meter } = s.open();
      const result = await factory.embed(s.request, { tenantId: s.c.tenantId, userId: s.c.userId, current: async () => permitted });
      assert.equal(result.mode, "lexical", stage);
      assert.equal(s.calls.length, stage === "before-send" ? 0 : 1, stage);
      assert.equal(meter.receipts()[0]?.accountedUSD,
        stage === "before-send" ? 0 : stage === "before-receipt" ? null : s.body.usage.cost);
    } finally { s.close(); }
  }
});

test("direct OpenAI settles reported tokens at its own pinned rate without OpenRouter options", async () => {
  const s = setup("openai");
  try {
    s.policy.tokenizer.countInput = () => 8;
    s.setReply(() => Response.json({ model: s.body.model, data: s.body.data, usage: { prompt_tokens: 8 } },
      { headers: { "x-request-id": "req-direct" } }));
    const { factory, meter } = s.open();
    const foreign = { tenantId: s.c.tenantId, userId: "another-user", current: async () => true };
    assert.equal((await factory.embed(s.request, foreign)).mode, "lexical");
    assert.equal(s.calls.length, 0);
    assert.deepEqual(meter.receipts(), []);
    assert.equal((await factory.embed(s.request)).mode, "dense");
    const wire = JSON.parse(String(s.calls[0]?.options?.body));
    assert.deepEqual(wire.input, ["강의 질문"]);
    assert.equal(wire.provider, undefined);
    assert.equal(s.calls[0]?.url, "https://api.openai.com/v1/embeddings");
    assert.equal(meter.receipts()[0]?.accountedUSD, 0.00000016);
  } finally { s.close(); }
});

test("a receipt-only OpenRouter response verifies the exact request and endpoint without a second purchase", async () => {
  for (const valid of [true, false]) {
    const s = setup();
    try {
      s.setReply(url => url.endsWith("/embeddings") ? Response.json({ id: "gen-fixture", model: s.body.model, data: s.body.data })
        : Response.json({ data: { id: valid ? "gen-fixture" : "gen-other", provider_name: "Nebius", model: s.body.model,
          total_cost: 0.0000004, native_tokens_prompt: 20, is_byok: false } }));
      const { factory, meter } = s.open();
      assert.equal((await factory.embed(s.request)).mode, valid ? "dense" : "lexical");
      assert.equal(meter.receipts()[0]?.status, valid ? "settled" : "unknown");
      assert.deepEqual(s.calls.map(c => c.options?.method ?? "GET"), ["POST", "GET"]);
      assert.equal(s.calls[1]?.url, "https://openrouter.ai/api/v1/generation?id=gen-fixture");
    } finally { s.close(); }
  }
});

test("revoking the selected route while the batch is in flight settles the bill and suppresses dense output", async () => {
  const s = setup();
  try {
    s.setReply(() => {
      s.connections.disconnect(s.c.tenantId, s.c.userId, s.c.connectionId);
      return Response.json(s.body);
    });
    const { factory, meter } = s.open();
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(meter.receipts()[0]?.status, "settled");
    assert.equal(meter.receipts()[0]?.accountedUSD, s.body.usage.cost);
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(s.calls.length, 1);
  } finally { s.close(); }
});

test("contradictory receipt model suppresses vectors but settles the observed router charge", async () => {
  const s = setup();
  try {
    s.setReply(url => url.endsWith("/embeddings") ? Response.json({ id: "gen-fixture", model: s.body.model, data: s.body.data })
      : Response.json({ data: { id: "gen-fixture", model: "different", provider_name: "Nebius", total_cost: 0.0000004,
        native_tokens_prompt: 20, is_byok: false } }));
    const { factory, meter } = s.open();
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(meter.receipts()[0]?.accountedUSD, 0.0000004);
  } finally { s.close(); }
});

test("revocation before the receipt lookup prevents reuse of the credential", async () => {
  const s = setup();
  try {
    s.setReply(() => {
      s.connections.disconnect(s.c.tenantId, s.c.userId, s.c.connectionId);
      return Response.json({ model: s.body.model, id: "gen-fixture", data: s.body.data });
    });
    const { factory, meter } = s.open();
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(meter.receipts()[0]?.status, "unknown");
    assert.deepEqual(s.calls.map(c => c.options?.method ?? "GET"), ["POST"]);
  } finally { s.close(); }
});

test("incompatible profile, missing budget, expired price or wrong payer perform no send", async () => {
  for (const scenario of ["profile", "no-funds", "stale", "payer"]) {
    const s = setup("openrouter", scenario !== "no-funds");
    try {
      if (scenario === "stale") s.options.now = () => 110;
      const index = { ...s.request.index };
      if (scenario === "profile") index.modelRevision = "another";
      if (scenario === "payer") index.payerRef = "another";
      const { factory, meter } = s.open();
      assert.equal((await factory.embed({ ...s.request, index })).mode, "lexical");
      assert.equal(s.calls.length, 0);
      assert.deepEqual(meter.receipts(), []);
    } finally { s.close(); }
  }
});

test("direct pricing cannot settle the usage of an unexpected model at the selected model's rate", async () => {
  const s = setup("openai");
  try {
    s.setReply(() => Response.json({ model: "another-model", data: s.body.data, usage: { prompt_tokens: 8 } },
      { headers: { "x-request-id": "req-wrong-model" } }));
    const { factory, meter } = s.open();
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(meter.receipts()[0]?.status, "unknown");
  } finally { s.close(); }
});

test("a router fee alone cannot settle a call billed to a separate upstream provider key", async () => {
  const s = setup();
  try {
    s.body.usage.is_byok = true;
    s.body.usage.cost = 0;
    const { factory, meter } = s.open();
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(meter.receipts()[0]?.status, "unknown");
    assert.equal(meter.receipts()[0]?.accountedUSD, null);
    assert.equal((await factory.embed(s.request)).mode, "lexical");
    assert.equal(s.calls.length, 1);
  } finally { s.close(); }
});

test("bad vectors and mislabeled providers settle known charges, unknown billing retains its full reservation", async () => {
  for (const scenario of ["bad-vectors", "unknown", "provider"]) {
    const s = setup();
    try {
      if (scenario === "bad-vectors") s.body.data[0]!.embedding = [NaN];
      if (scenario === "provider") s.body.provider = "wrong";
      if (scenario === "unknown") s.setReply(() => Response.json({ error: "unavailable" }, { status: 503 }));
      const { factory, meter } = s.open();
      assert.equal((await factory.embed(s.request)).mode, "lexical");
      assert.equal(meter.receipts()[0]?.status, scenario === "unknown" ? "unknown" : "settled");
      assert.equal(meter.receipts()[0]?.accountedUSD, scenario === "unknown" ? null : 0.0000004);
      assert.equal((await s.open().factory.embed(s.request)).mode, "lexical");
      assert.equal(s.calls.length, 1);
    } finally { s.close(); }
  }
});
