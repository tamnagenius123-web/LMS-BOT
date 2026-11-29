import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault, ROUTES } from "../packages/contracts/src/model.js";
import type { KeyVaultPort, ModelRequest, TaskKind } from "../packages/contracts/src/model.js";
import { TerraTestAdapter, TerraDecisionAdapter, TERRA_MODEL } from "../packages/providers/src/terra.js";
import { modelRunnable } from "../packages/providers/src/langchain.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { sqliteFixture } from "./sql-fixture.js";

const vault: KeyVaultPort = { resolve: async (tenant, keyRef, provider) => {
  assert.equal(tenant, "synthetic-a"); assert.equal(keyRef, "fixture-key"); assert.equal(provider, "openai");
  return "synthetic-key-not-a-credential";
} };
const request = (task: TaskKind = "daily-chat"): ModelRequest => ({ tenantId: "synthetic-a", requestId: "call-1",
  task, effort: ROUTES[task], instructions: "Use fixture evidence only.", input: "fixture", maxOutputTokens: 128 });
function transport(text = "synthetic answer", calls: Record<string, unknown>[] = []): typeof fetch {
  return async (url, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>; calls.push(body);
    assert.equal(body.model, TERRA_MODEL);
    if (String(url).endsWith("input_tokens")) return Response.json({ input_tokens: 100 });
    return Response.json({ id: "synthetic-receipt", model: TERRA_MODEL, status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
      usage: { input_tokens: 100, output_tokens: 20 } });
  };
}
test("Terra uses exact model and deterministic efforts through LangChain; SQLite reads usage", async () => {
  const { sql, close } = sqliteFixture(); const calls: Record<string, unknown>[] = [];
  try {
    const model = new TerraTestAdapter("synthetic-a", "fixture-key", vault,
      new SqlitePaidCounter(sql, "synthetic-a", () => "2026-11-29"), transport("synthetic answer", calls));
    for (const task of ["daily-chat", "notice-extract", "study-final"] as const) {
      const result = await modelRunnable(model).invoke(request(task));
      assert.equal(result.effort, ROUTES[task]); assert.equal(result.model, TERRA_MODEL);
      assert.deepEqual(calls.at(-1)!.reasoning, { effort: ROUTES[task] });
    }
    assert.ok(Number(sql.rows("SELECT used FROM paid_counter")[0]!.used) > 0);
    const before = calls.length;
    await assert.rejects(model.generate({ ...request(), effort: "high" }), /invalid scope/);
    await assert.rejects(model.generate({ ...request(), tenantId: "synthetic-b" }), /invalid scope/);
    assert.equal(calls.length, before);
  } finally { close(); }
});
test("DecisionPort accepts only offered choices and a bounded rationale", async () => {
  const { sql, close } = sqliteFixture();
  try {
    const make = (text: string) => new TerraDecisionAdapter(new TerraTestAdapter("synthetic-a", "fixture-key", vault,
      new SqlitePaidCounter(sql, "synthetic-a", () => "2026-11-29"), transport(text)));
    const input = { tenantId: "synthetic-a", requestId: "route-1", state: { input: "collect announcements" },
      question: "Which registered action applies?", choices: [{ id: "collect", description: "Read LMS changes" }] };
    assert.equal((await make('{"choiceId":"collect","rationale":"Explicit collection request"}').choose(input)).choiceId, "collect");
    await assert.rejects(make('{"choiceId":"submit","rationale":"Invented action"}').choose(input), /outside supplied/);
  } finally { close(); }
});
test("shared $5 counter serializes paid calls and retains unknown debit", async () => {
  const { sql, close } = sqliteFixture();
  try {
    const meter = new SqlitePaidCounter(sql, "synthetic-a", () => "2026-11-29");
    let release!: () => void; const wait = new Promise<void>(resolve => { release = resolve; });
    const first = meter.run(4, async () => { await wait; return { value: "ok", accountedUSD: 3 }; });
    await assert.rejects(meter.run(1, async () => ({ value: "never", accountedUSD: 0 })), /paid call active/);
    release(); await first;
    await assert.rejects(meter.run(2.01, async () => ({ value: "never", accountedUSD: 0 })), /cap reached/);
    await assert.rejects(meter.run(1, async () => { throw Error("unknown provider outcome"); }), /unknown/);
    assert.equal(sql.rows("SELECT used,busy FROM paid_counter")[0]!.used, 4);
    assert.equal(sql.rows("SELECT used,busy FROM paid_counter")[0]!.busy, 0);
  } finally { close(); }
});
test("transport failure does not trigger a fallback or paid retry", async () => {
  const { sql, close } = sqliteFixture(); let calls = 0;
  try {
    const fake: typeof fetch = async url => { calls++;
      return String(url).endsWith("input_tokens") ? Response.json({ input_tokens: 100 }) : new Response("fixture", { status: 429 }); };
    const model = new TerraTestAdapter("synthetic-a", "fixture-key", vault,
      new SqlitePaidCounter(sql, "synthetic-a", () => "2026-11-29"), fake);
    await assert.rejects(model.generate(request()), /HTTP 429/); assert.equal(calls, 2);
    assert.ok(Number(sql.rows("SELECT used FROM paid_counter")[0]!.used) > 0);
  } finally { close(); }
});
test("unrecognized task or effort is rejected before key resolution or any provider call", async () => {
  const { sql, close } = sqliteFixture(); let keys = 0;
  const calls: Record<string, unknown>[] = [];
  const countingVault: KeyVaultPort = { resolve: async (...args) => { keys++; return vault.resolve(...args); } };
  try {
    const model = new TerraTestAdapter("synthetic-a", "fixture-key", countingVault,
      new SqlitePaidCounter(sql, "synthetic-a", () => "2026-11-29"), transport("synthetic answer", calls));
    for (const invalid of [{ task: "unknown-task", effort: undefined },
      { task: "toString", effort: Object.prototype.toString }, { task: "daily-chat", effort: "ultra" }]) {
      await assert.rejects(model.generate({ ...request(), ...invalid } as unknown as ModelRequest),
        (error: unknown) => error instanceof ModelFault && error.code === "invalid_input");
    }
    assert.equal(keys, 0); assert.equal(calls.length, 0);
    assert.equal(sql.rows("SELECT * FROM paid_counter").length, 0);
  } finally { close(); }
});
test("malformed HTTP JSON has a sanitized typed fault; dispatched generation keeps its full debit", async () => {
  for (const stage of ["count", "generation"] as const) {
    const { sql, close } = sqliteFixture(); let calls = 0, reserved: unknown;
    try {
      const fake: typeof fetch = async url => {
        calls++;
        if (stage === "generation" && String(url).endsWith("input_tokens")) return Response.json({ input_tokens: 100 });
        reserved = sql.rows("SELECT used FROM paid_counter")[0]?.used;
        return new Response("SYNTHETIC_PROVIDER_MARKER is not JSON", { status: 200 });
      };
      const model = new TerraTestAdapter("synthetic-a", "fixture-key", vault,
        new SqlitePaidCounter(sql, "synthetic-a", () => "2026-11-29"), fake);
      await assert.rejects(model.generate(request()), (error: unknown) => error instanceof ModelFault
        && error.code === "invalid_output" && !error.message.includes("SYNTHETIC_PROVIDER_MARKER"));
      assert.equal(calls, stage === "count" ? 1 : 2);
      const row = sql.rows("SELECT used,busy FROM paid_counter")[0];
      if (stage === "count") assert.equal(row, undefined);
      else { assert.ok(Number(reserved) > 0); assert.equal(row!.used, reserved); assert.equal(row!.busy, 0); }
    } finally { close(); }
  }
});
test("response must name the pinned model; missing or different model never produces a claimed Terra receipt", async () => {
  for (const modelName of [undefined, "synthetic-other-model"]) {
    const { sql, close } = sqliteFixture(); let calls = 0, reserved: unknown;
    try {
      const fake: typeof fetch = async url => {
        calls++;
        if (String(url).endsWith("input_tokens")) return Response.json({ input_tokens: 100 });
        reserved = sql.rows("SELECT used FROM paid_counter")[0]!.used;
        return Response.json({ id: "synthetic-receipt", ...(modelName ? { model: modelName } : {}), status: "completed",
          output: [{ type: "message", content: [{ type: "output_text", text: "synthetic answer" }] }],
          usage: { input_tokens: 100, output_tokens: 20 } });
      };
      const model = new TerraTestAdapter("synthetic-a", "fixture-key", vault,
        new SqlitePaidCounter(sql, "synthetic-a", () => "2026-11-29"), fake);
      await assert.rejects(model.generate(request()), (error: unknown) => error instanceof ModelFault && error.code === "invalid_output");
      assert.equal(calls, 2); assert.ok(Number(reserved) > 0);
      assert.equal(sql.rows("SELECT used FROM paid_counter")[0]!.used, reserved);
    } finally { close(); }
  }
});
