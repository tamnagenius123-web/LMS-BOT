import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runConsult } from "../tools/tracker/src/consult.js";
import type { ResidualPacket } from "../tools/tracker/src/decider.js";
import { DeciderResponseError, OpenRouterDecisionsPort, belongsToPinLine } from "../tools/tracker/src/decider-openrouter.js";
import { boardSnapshotHash } from "../tools/tracker/src/regenerate.js";
import { SpendLedgerMeter, loadSpendRecords, maxChargeNano, remainingNano, replay, usdToNano } from "../tools/tracker/src/spend-ledger.js";
import type { SpendPolicy, SpendRecord } from "../tools/tracker/src/spend-ledger.js";
import type { Board } from "../tools/tracker/src/types.js";

const parameters = JSON.parse(readFileSync(new URL("../tools/orchestration/parameters.json", import.meta.url), "utf8")) as unknown;
const policy: SpendPolicy = { capUsd: 3, reserveUsdPerMillionInput: 0.02, maxInputBytes: 24_000 };
const route = { endpoint: "https://example.invalid/decisions", route: "perplexity/pplx-decider-v1.3:free", pinLine: "perplexity/pplx-decider-v1.3", minChoiceProbability: 0.7, timeoutMs: 1000 };
const request = { tenantId: "tracker", requestId: "r1", state: { units: "synthetic" }, question: "Which first?", choices: [{ id: "a", description: "A" }, { id: "b", description: "B" }] };

function reply(body: unknown, status = 200) {
  const calls: { body: string; headers: Record<string, string> }[] = [];
  const impl = async (_url: string, init: { headers: Record<string, string>; body: string }) => {
    calls.push({ body: init.body, headers: init.headers });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { impl, calls };
}
const good = (over: Record<string, unknown> = {}) => ({
  id: "gen-1", model: "perplexity/pplx-decider-v1.3-20261112",
  answers: { choice: { type: "choice", choice: "a", probabilities: { a: 0.93, b: 0.07 }, confidence: 0.86 } },
  usage: { input_tokens: 120, output_tokens: 1, cost: 0 }, ...over,
});

test("the live port sends the approved route with a criteria map and reads the provider's usage", async () => {
  const t = reply(good());
  const port = new OpenRouterDecisionsPort(route, "surrogate-key", t.impl);
  const d = await port.choose(request);
  assert.equal(d.choiceId, "a");
  assert.equal(d.receipt.accountedUSD, 0);
  assert.equal(port.lastResolvedModel, "perplexity/pplx-decider-v1.3-20261112");
  const sent = JSON.parse(t.calls[0]?.body ?? "{}") as { model: string; questions: { choice: { criteria: unknown } } };
  assert.equal(sent.model, "perplexity/pplx-decider-v1.3:free");
  assert.deepEqual(sent.questions.choice.criteria, { a: "A", b: "B" });
  assert.match(d.rationale, /^Decider chose a with probability 0\.930/, "the rationale is written by code, not the model");
});

test("the live port rejects every answer it cannot act on, by typed code", async () => {
  const cases: [unknown, number, string][] = [
    [good({ model: "perplexity/pplx-decider-v1.2-20261016" }), 200, "MODEL_MISMATCH"],
    [good({ model: "perplexity/pplx-decider-v1.31" }), 200, "MODEL_MISMATCH"],
    [good({ answers: { choice: { type: "choice", choice: "z", probabilities: { a: 0.5, b: 0.5 } } } }), 200, "UNKNOWN_CHOICE"],
    [good({ answers: { choice: { type: "choice", choice: "a", probabilities: { a: 0.6, b: 0.4 } } } }), 200, "UNSETTLED"],
    [good({ answers: { choice: { type: "choice", choice: "a", probabilities: { a: 1.5, b: 0 } } } }), 200, "INVALID_PROBABILITY"],
    [good({ usage: { input_tokens: 1, output_tokens: 1 } }), 200, "INCOMPLETE_RECEIPT"],
    [{ error: { message: "No endpoints found", code: 404 } }, 404, "HTTP_ERROR"],
  ];
  for (const [body, status, code] of cases) {
    const port = new OpenRouterDecisionsPort(route, "k", reply(body, status).impl);
    await assert.rejects(port.choose(request), (e: unknown) => e instanceof DeciderResponseError && e.code === code, code);
  }
  assert.equal(belongsToPinLine("perplexity/pplx-decider-v1.3", "perplexity/pplx-decider-v1.3"), true);
});

test("the spend ledger reserves at the paid price before the call, settles from usage, and never refunds an unknown outcome", async () => {
  const dir = mkdtempSync(join(tmpdir(), "spend-"));
  const meterFor = (id: string) => new SpendLedgerMeter(dir, policy, { receiptId: id, route: route.route, packetHash: "h", inputBytes: 10_000, now: () => new Date("2026-11-30T13:00:00Z"), resolvedModel: () => "perplexity/pplx-decider-v1.3-20261112" });
  assert.equal(maxChargeNano(10_000, policy), 200_000n, "10,000 bytes at US$0.02/M is 200,000 nano-USD");
  assert.equal(await meterFor("c1").run(3, async () => ({ value: "ok", accountedUSD: 0 })), "ok");
  await assert.rejects(meterFor("c2").run(3, async () => { throw new Error("timeout"); }));
  const recs = await loadSpendRecords(dir);
  assert.deepEqual(recs.map((r) => [r.receiptId, r.status, r.actualNano]), [["c1", "settled", "0"], ["c2", "unknown", null]]);
  const left = remainingNano(replay(recs, policy));
  assert.equal(left, usdToNano(3) - 200_000n, "the unknown call keeps its full maximum; the settled free call costs 0");
});

test("the US$3 total cap refuses a call that would exceed it, before any record or request", async () => {
  const dir = mkdtempSync(join(tmpdir(), "spend-"));
  mkdirSync(dir, { recursive: true });
  const prior: SpendRecord = { receiptId: "old", at: "2026-11-30T12:00:00Z", route: route.route, packetHash: "h", maxChargeNano: usdToNano(2.9999999).toString(), status: "settled", actualNano: usdToNano(2.9999999).toString(), resolvedModel: null };
  writeFileSync(join(dir, "old.json"), JSON.stringify(prior));
  let called = false;
  const meter = new SpendLedgerMeter(dir, policy, { receiptId: "new", route: route.route, packetHash: "h", inputBytes: 24_000, now: () => new Date(), resolvedModel: () => null });
  await assert.rejects(meter.run(3, async () => { called = true; return { value: 1, accountedUSD: 0 }; }), /BUDGET_EXCEEDED/);
  assert.equal(called, false);
  assert.deepEqual(readdirSync(dir), ["old.json"]);
});

const board: Board = { revision: 1, units: [{ unit_id: "A", version: "1", title: "a", predecessors: [], lane: "core", state: "unclaimed", claim: null, block: null }] };
const packet = (): ResidualPacket => ({ residualClass: "collaborator_ranking", question: "Who first?", candidates: [{ id: "a", label: "A" }, { id: "b", label: "B" }], snapshotHash: boardSnapshotHash(board) });

test("consult stays NOT_RUN unless every live switch is on", async () => {
  const dir = mkdtempSync(join(tmpdir(), "spend-"));
  const base = { spendDir: dir, now: () => new Date(), fetchImpl: reply(good()).impl };
  assert.equal((await runConsult(board, packet(), parameters, { ...base, live: false, env: { OPENROUTER_API_KEY: "k", LMS_BOT_LIVE_PAID: "1" } })).status, "not_run");
  assert.equal((await runConsult(board, packet(), parameters, { ...base, live: true, env: { OPENROUTER_API_KEY: "k" } })).status, "not_run");
  assert.equal((await runConsult(board, packet(), parameters, { ...base, live: true, env: { LMS_BOT_LIVE_PAID: "1" } })).status, "not_run");
  assert.deepEqual(readdirSync(dir), []);
});

test("consult live: advised by the pinned line, metered and recorded in the spend ledger", async () => {
  const dir = mkdtempSync(join(tmpdir(), "spend-"));
  const t = reply(good());
  const result = await runConsult(board, packet(), parameters, { live: true, env: { OPENROUTER_API_KEY: "surrogate", LMS_BOT_LIVE_PAID: "1" }, spendDir: dir, now: () => new Date("2026-11-30T13:05:00Z"), fetchImpl: t.impl });
  assert.equal(result.status, "advised");
  const recs = await loadSpendRecords(dir);
  assert.equal(recs.length, 1);
  assert.equal(recs[0]?.status, "settled");
  assert.equal(recs[0]?.resolvedModel, "perplexity/pplx-decider-v1.3-20261112");
  assert.ok(!JSON.stringify(recs).includes("surrogate"), "the key never reaches the ledger");
});
