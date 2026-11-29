import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault, ROUTES } from "../packages/contracts/src/model.js";
import type { KeyVaultPort, ModelRequest } from "../packages/contracts/src/model.js";
import { TERRA_MODEL, TerraDecisionAdapter, TerraTestAdapter } from "../packages/providers/src/terra.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// Synthetic fixtures only — the vault returns a fixture string, never a real key,
// and the fake transport never leaves the process.
const DAY = "2026-11-29";
const vault: KeyVaultPort = { async resolve() { return "synthetic-test-key"; } };

interface RecordedCall { path: string; body: Record<string, unknown> }
// `failures` are HTTP statuses the paid endpoint answers, in order, before it succeeds.
function fakeTransport(options: { count?: number; text?: string; gate?: Promise<void>; failures?: number[] } = {}) {
  const calls: RecordedCall[] = [];
  const failures = [...(options.failures ?? [])];
  const http: typeof fetch = async (input, init) => {
    const url = String(input);
    const path = url.replace("https://api.openai.com/v1/", "");
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ path, body });
    if (path === "responses/input_tokens")
      return new Response(JSON.stringify({ input_tokens: options.count ?? 10 }), { status: 200 });
    if (path === "responses") {
      if (options.gate) await options.gate;
      const failure = failures.shift();
      if (failure) return new Response("{}", { status: failure });
      return new Response(JSON.stringify({
        id: "resp-fixture-1", status: "completed", model: TERRA_MODEL,
        output: [{ type: "message", content: [{ type: "output_text", text: options.text ?? "fixture answer" }] }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }), { status: 200 });
    }
    throw new Error(`unexpected path ${path}`);
  };
  return { http, calls, paidCalls: () => calls.filter(c => c.path === "responses").length };
}
function freshCounter() {
  const { sql } = nodeSqlitePort();
  return new SqlitePaidCounter(sql, "tenant-a", () => DAY);
}
function adapter(http: typeof fetch, meter = freshCounter(), sleeps: number[] = []) {
  return new TerraTestAdapter("tenant-a", "owner-openai", vault, meter, http, async ms => { sleeps.push(ms); });
}
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  tenantId: "tenant-a", requestId: "req-1", task: "daily-chat", effort: "low",
  instructions: "Answer briefly.", input: "hello", maxOutputTokens: 64, ...over,
});
const isFault = (code: ModelFault["code"]) => (error: unknown) => error instanceof ModelFault && error.code === code;

test("fake transport proves low/medium/high dispatch follows the deterministic route table", async () => {
  for (const task of ["daily-chat", "notice-extract", "study-outline"] as const) {
    const fake = fakeTransport();
    const result = await adapter(fake.http).generate(request({ task, effort: ROUTES[task] }));
    assert.equal(result.model, TERRA_MODEL);
    assert.equal(result.effort, ROUTES[task]);
    assert.equal(result.text, "fixture answer");
    const sent = fake.calls.find(c => c.path === "responses");
    assert.deepEqual(sent?.body.reasoning, { effort: ROUTES[task] });
    assert.equal(result.receipt.accounting, "conservative-upper-bound");
  }
});

test("route mismatch and out-of-bound requests are refused before any provider call", async () => {
  const fake = fakeTransport();
  await assert.rejects(adapter(fake.http).generate(request({ effort: "high" })), isFault("invalid_input"));
  await assert.rejects(adapter(fake.http).generate(request({ maxOutputTokens: 4097 })), isFault("invalid_input"));
  await assert.rejects(adapter(fake.http).generate(request({ tenantId: "tenant-b" })), isFault("invalid_input"));
  assert.equal(fake.calls.length, 0);
});

test("input above the 24,000-token test-profile cap is refused after counting, before the paid call", async () => {
  const fake = fakeTransport({ count: 24_001 });
  await assert.rejects(adapter(fake.http).generate(request()), isFault("invalid_input"));
  assert.equal(fake.paidCalls(), 0);
});

test("budget admission: a bound beyond the remaining daily cap is refused with zero provider calls", async () => {
  const counter = freshCounter();
  let providerCalls = 0;
  const call = async () => { providerCalls += 1; return { value: "x", accountedUSD: 4.99 }; };
  await counter.run(4.99, call);
  assert.equal(providerCalls, 1);
  await assert.rejects(counter.run(0.02, call), isFault("budget_wait"));
  await assert.rejects(counter.run(5.01, call), isFault("budget_wait"));
  assert.equal(providerCalls, 1);
});

test("settling a reservation returns the unused part of the bound to the budget", async () => {
  const counter = freshCounter();
  await counter.run(1, async () => ({ value: "a", accountedUSD: 0.25 }));
  // Only fits if the reservation settled to 0.25 instead of keeping the full 1.00 bound.
  const value = await counter.run(4.7, async () => ({ value: "b", accountedUSD: 0 }));
  assert.equal(value, "b");
});

test("same-user paid calls serialize: a second run waits while one is in flight", async () => {
  const counter = freshCounter();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const first = counter.run(1, async () => { await gate; return { value: "a", accountedUSD: 0.5 }; });
  await assert.rejects(counter.run(1, async () => ({ value: "b", accountedUSD: 0.5 })), isFault("budget_wait"));
  release();
  assert.equal(await first, "a");
});

test("a failed call releases the lock but keeps the conservative debit (DESIGN §7.4)", async () => {
  const counter = freshCounter();
  await assert.rejects(counter.run(2, async () => { throw new Error("transport outcome unknown"); }), /transport outcome unknown/);
  // The lock is released: an in-budget call runs. The uncertain charge still counts:
  // 2.00 kept + 3.50 new bound exceeds the cap, while 2.00 + 3.00 exactly fits.
  await assert.rejects(counter.run(3.5, async () => ({ value: "x", accountedUSD: 0 })), isFault("budget_wait"));
  assert.equal(await counter.run(3, async () => ({ value: "y", accountedUSD: 0 })), "y");
});

test("a rate limit is retried with bounded backoff and then succeeds", async () => {
  const fake = fakeTransport({ failures: [429, 429] }), sleeps: number[] = [];
  assert.equal((await adapter(fake.http, freshCounter(), sleeps).generate(request())).text, "fixture answer");
  assert.equal(fake.paidCalls(), 3);
  assert.deepEqual(sleeps, [250, 1000]);
});

test("a persistent rate limit gives up after the bounded retries and releases the reservation", async () => {
  const fake = fakeTransport({ failures: [429, 429, 429, 429] }), counter = freshCounter();
  await assert.rejects(adapter(fake.http, counter).generate(request({ maxOutputTokens: 4096 })), isFault("provider_failed"));
  assert.equal(fake.paidCalls(), 3);
  // The provider definitely did not charge, so the whole daily budget is still available.
  assert.equal(await counter.run(5, async () => ({ value: "full", accountedUSD: 0 })), "full");
});

test("a rejected credential is not retried and releases the reservation", async () => {
  const fake = fakeTransport({ failures: [401] }), counter = freshCounter(), sleeps: number[] = [];
  await assert.rejects(adapter(fake.http, counter, sleeps).generate(request()), isFault("reauth_required"));
  assert.equal(fake.paidCalls(), 1);
  assert.deepEqual(sleeps, []);
  assert.equal(await counter.run(5, async () => ({ value: "full", accountedUSD: 0 })), "full");
});

test("a server error has an unknown billing outcome: no retry, and the bound stays debited", async () => {
  const fake = fakeTransport({ failures: [500] }), counter = freshCounter();
  await assert.rejects(adapter(fake.http, counter).generate(request()), isFault("provider_failed"));
  assert.equal(fake.paidCalls(), 1);
  await assert.rejects(counter.run(5, async () => ({ value: "full", accountedUSD: 0 })), isFault("budget_wait"));
});

test("two concurrent generations for one user serialize through the shared counter", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const fake = fakeTransport({ gate });
  const shared = adapter(fake.http);
  const first = shared.generate(request({ requestId: "req-a" }));
  while (fake.paidCalls() === 0) await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(shared.generate(request({ requestId: "req-b" })), isFault("budget_wait"));
  release();
  assert.equal((await first).text, "fixture answer");
  assert.equal(fake.paidCalls(), 1);
});

test("decision adapter returns only a supplied choice ID, never free-form text", async () => {
  const fake = fakeTransport({ text: '{"choiceId":"summarize","rationale":"the state asks for a summary"}' });
  const decision = await new TerraDecisionAdapter(adapter(fake.http)).choose({
    tenantId: "tenant-a", requestId: "req-d", state: { kind: "notice" }, question: "What next?",
    choices: [{ id: "summarize", description: "Summarize it" }, { id: "clarify", description: "Ask first" }],
  });
  assert.equal(decision.choiceId, "summarize");
  assert.equal(decision.rationale, "the state asks for a summary");
});

test("decision adapter rejects prose, unknown choices, and extra fields as invalid_output", async () => {
  const choices = [{ id: "summarize", description: "Summarize it" }];
  const base = { tenantId: "tenant-a", requestId: "req-d", state: null, question: "What next?", choices };
  for (const text of [
    "I think summarize is best",
    '{"choiceId":"delete-everything","rationale":"why not"}',
    '{"choiceId":"summarize","rationale":"ok","grant":true}',
  ]) {
    const fake = fakeTransport({ text });
    await assert.rejects(new TerraDecisionAdapter(adapter(fake.http)).choose(base), isFault("invalid_output"));
  }
});
