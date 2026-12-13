import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFormalBudgetTrace } from "../../packages/contracts/src/formal-trace.js";
import { ModelFault } from "../../packages/contracts/src/model.js";
import { BazeGatewayAdapter, BazeRateLimiter } from "../../packages/providers/src/baze.js";
import { buildBazeAccountPricingProfile, sampleBazeModelCards } from "../../packages/providers/src/baze-pricing.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";

const fixture = JSON.parse(readFileSync(new URL("./baze-replay.json", import.meta.url), "utf8"));
const trace = parseFormalBudgetTrace(fixture);
const restartAfter = 2;

async function observe(dbFile: string, phase: string) {
  const { sql, close } = nodeSqlitePort(dbFile);
  const tenant = String(trace.initial.tenant);
  const modelId = "fixture-generation";
  const observedAt = "2026-11-29T00:00:00Z";
  const profile = buildBazeAccountPricingProfile({
    profileId: "fixture", profileVersion: 1, accountPseudonym: "synthetic", modelId,
    observation: { fxRate: 1, fxObservedAt: observedAt, creditConversionRate: 1,
      paymentFeeRate: 0, sourceRevision: "synthetic", observedAt },
    snapshot: sampleBazeModelCards({ data: [{ id: modelId,
      pricing: { currency: "USD", per_tokens: 1_000_000, input: 0, output: 500_000 } }] }, observedAt),
  });
  const capUSD = Number(trace.initial.cap) / 1e9;
  const meter = new SqlitePaidCounter(sql, tenant, () => String(trace.initial.day), {
    capUSD, subBudgetsUSD: { generation: capUSD },
  });
  const exposure = () => sql.rows("SELECT used, frozen FROM paid_counter WHERE tenant=?", tenant)[0]!;
  const nano = (usd: unknown) => String(BigInt(Number(usd) * 1e9));
  const observations = [];
  try {
    const calls = phase === "first" ? trace.events.slice(0, restartAfter)
      : phase === "restarted" ? trace.events.slice(restartAfter) : trace.events.slice(0, 1);
    for (const call of calls) {
      let during: string | null = null;
      const port = new BazeGatewayAdapter(tenant, "fixture-ref", { resolve: async () => "fixture" },
        meter, async () => {
          during = nano(exposure().used);
          if (phase === "crash") process.exit(73); // Lose the callback after SQLite committed admission.
          if (call.actual === null) throw new Error("synthetic transport interruption");
          const usd = Number(call.actual) / 1e9;
          return Response.json({ id: "fixture-response", model: modelId,
            choices: [{ message: { content: "fixture output" } }], usage: { prompt_tokens: 1, completion_tokens: 1 },
            billing: { cost_usd: usd, deducted_credit: usd, exchange_rate: 1, credit_conversion_rate: 1, payment_fee_rate: 0 } });
        }, { models: { low: modelId, medium: modelId, high: modelId }, profiles: { profileFor: () => profile }, rateLimiter: new BazeRateLimiter(),
          userId: String(trace.initial.user), connectionId: "fixture", credentialVersion: 1 });
      let outcome = "settled";
      try {
        const result = await port.generate({ tenantId: tenant, requestId: "fixture-run/unit/" + call.attempt,
          task: "study-unit", effort: "medium", instructions: "fixture", input: "fixture", maxOutputTokens: 1 });
        assert.equal(result.text, "fixture output");
      } catch (e) {
        assert.ok(e instanceof ModelFault && e.code === "provider_failed");
        outcome = during === null ? "refused" : "unknown";
      }
      const after = exposure();
      observations.push([outcome, during, nano(after.used), Boolean(after.frozen)]);
    }
    const receipts = meter.receipts(String(trace.initial.day));
    return { observations, statuses: receipts.map(r => r.status).sort(), receiptIds: receipts.map(r => r.reservationId).sort() };
  } finally { close(); }
}

export function replayBazeGeneration(): void {
  const [lean] = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run", "BudgetReplay.lean"], {
    cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), input: JSON.stringify([fixture]) + "\n", encoding: "utf8",
    timeout: 90_000,
  }));
  const dir = mkdtempSync(join(tmpdir(), "lms-baze-replay-"));
  const db = join(dir, "ledger.sqlite");
  const crashDb = join(dir, "interrupted.sqlite");
  const childArgs = (file: string, phase: string) => ["--import", "tsx", fileURLToPath(import.meta.url), "observe", file, phase];
  const child = (file: string, phase: string): Awaited<ReturnType<typeof observe>> => JSON.parse(execFileSync(process.execPath,
    childArgs(file, phase), { encoding: "utf8", timeout: 30_000 }));
  try {
    const first = child(db, "first");
    const second = child(db, "restarted");
    const observations = [...first.observations, ...second.observations];
    assert.deepEqual(observations, lean.observations);
    assert.deepEqual(observations.map(row => row[0]), ["settled", "unknown", "refused", "refused", "settled"]);
    assert.deepEqual(first.statuses, ["settled", "unknown"]);
    assert.deepEqual(second.statuses, ["settled", "settled", "unknown"]);
    assert.ok(first.receiptIds.every(id => second.receiptIds.includes(id)));
    assert.equal(observations.at(-1)?.[2], "750000000");
    console.log("BAZE generation: 5 Lean/SQLite admissions agree across a Node process restart; 3 dispatches, 3 receipts, 750000000 NanoUSD exposure.");
    const interrupted = spawnSync(process.execPath, childArgs(crashDb, "crash"), { encoding: "utf8", timeout: 30_000 });
    assert.equal(interrupted.status, 73, interrupted.error?.message || interrupted.stderr);
    const recovered = child(crashDb, "after-crash");
    assert.deepEqual(recovered.statuses, ["reserved"]);
    assert.deepEqual(recovered.observations, [["refused", null, "500000000", false]]);
    console.log("BAZE crash control: process exit inside transport leaves one reservation; reopening and replaying dispatches zero calls.");
  } finally {
    rmSync(db, { force: true });
    rmSync(crashDb, { force: true });
    rmdirSync(dir);
  }
}

if (process.argv[2] === "observe" && process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await observe(process.argv[3]!, process.argv[4]!)));
