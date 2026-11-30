import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseFormalBudgetTrace, type FormalBudgetTrace } from "../../packages/contracts/src/formal-trace.js";
import { ModelFault } from "../../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";
import { requireListedGap } from "./budget-gap.js";
import { exactTrace, invalidTraces } from "./trace-controls.js";

type Outcome = "settled" | "refused" | "unknown" | "overrun";
type Observation = [outcome: Outcome, exposureAtDispatch: string | null, exposureAfter: string, frozen: boolean];
type Expected = { lean: Observation; sqlite?: Observation; gap?: string };
type Scenario = { name: string; trace: unknown; expect: Expected[] };

const fixture = JSON.parse(readFileSync(new URL("./budget-traces.json", import.meta.url), "utf8")) as {
  observationColumns: string[]; scenarios: Scenario[];
};
assert.deepEqual(fixture.observationColumns, ["outcome", "exposureAtDispatch", "exposureAfter", "frozen"]);
assert.ok(fixture.scenarios.length > 0, "empty budget replay");

// SQLite's USD column is REAL. For NanoUSD / 10^9 to be exactly binary,
// the numerator must cancel 5^9. Checking the safe range also protects readback.
function sqliteUSD(nanos: bigint): number {
  assert.ok(nanos >= 0n && nanos <= BigInt(Number.MAX_SAFE_INTEGER) && nanos % (5n ** 9n) === 0n,
    "NanoUSD value outside exact SQLite replay domain");
  return Number(nanos) / 1e9;
}
assert.throws(() => sqliteUSD(1n), /outside exact SQLite/);

async function sqliteTrace(sample: FormalBudgetTrace, keyed = false): Promise<Observation[]> {
  const { sql, close } = nodeSqlitePort();
  const tenant = String(sample.initial.tenant);
  let day = sample.initial.day;
  function read() {
    const row = sql.rows("SELECT used, frozen FROM paid_counter WHERE tenant=?", tenant)[0];
    const usd = Number(row?.used ?? 0);
    const nanos = BigInt(usd * 1e9);
    assert.equal(sqliteUSD(nanos), usd, "inexact SQLite exposure");
    const holds = sql.rows("SELECT bound_usd FROM paid_receipts WHERE tenant=? AND day<>? AND status IN ('reserved','unknown')", tenant, String(day));
    let carried = 0n;
    for (const hold of holds) {
      const value = Number(hold.bound_usd);
      const ticks = BigInt(value * 1e9);
      assert.equal(sqliteUSD(ticks), value, "inexact carried receipt");
      carried += ticks;
    }
    return { exposure: String(nanos + carried), frozen: Boolean(row?.frozen) };
  }
  const observed: Observation[] = [];
  try {
    const meter = new SqlitePaidCounter(sql, tenant, () => String(day), { capUSD: sqliteUSD(sample.initial.cap), now: () => 0 });
    for (const call of sample.events) {
      day = call.day;
      const unknown = new Error("synthetic provider outcome unknown");
      const boundUSD = sqliteUSD(call.bound);
      const actualUSD = call.actual === null ? null : sqliteUSD(call.actual);
      let during: string | null = null;
      let outcome: Outcome = "settled";
      try {
        const dispatch = async () => {
          during = read().exposure; // Inside the provider callback, after SQL admission.
          if (actualUSD === null) throw unknown;
          return { value: undefined, accountedUSD: actualUSD };
        };
        if (keyed) {
          const result = await meter.runAttempt({
            attemptId: JSON.stringify([sample.initial.user, sample.initial.task, call.attempt]), requestDigest: String(call.bound),
          }, boundUSD, dispatch);
          if (result.kind === "replayed") outcome = "refused";
        } else await meter.run(boundUSD, dispatch);
      } catch (error) {
        if (error === unknown) outcome = "unknown";
        else if (error instanceof ModelFault && error.code === "budget_wait" && during === null) outcome = "refused";
        else if (error instanceof ModelFault && error.code === "budget_wait" && call.actual !== null &&
            during !== null && call.actual > call.bound) outcome = "overrun";
        else throw error;
      }
      const row = read();
      observed.push([outcome, during, row.exposure, row.frozen]);
    }
    return observed;
  } finally { close(); }
}

// Run from any directory after building LmsBot.Budget in formal/. Both
// evaluators start fresh for each scenario; each sees the same ordered calls.
const samples = fixture.scenarios.map(s => s.trace);
const job = spawnSync("lake", ["env", "lean", "-DwarningAsError=true", "--run", "BudgetReplay.lean"], {
  cwd: fileURLToPath(new URL("../../formal/", import.meta.url)),
  encoding: "utf8", input: JSON.stringify([...samples, exactTrace, ...invalidTraces]) + "\n", timeout: 90_000,
});
if (job.error) throw job.error;
assert.equal(job.status, 0, job.stderr || job.stdout || "Lean budget replay failed");
const results: { observations?: Observation[]; error?: string }[] = JSON.parse(job.stdout);
assert.equal(results.length, samples.length + 1 + invalidTraces.length);
assert.deepEqual(results[samples.length], { observations: [["settled", "9007199254740993", "1", false]] });
for (const [i, invalid] of invalidTraces.entries()) {
  assert.throws(() => parseFormalBudgetTrace(invalid));
  assert.equal(typeof results[samples.length + 1 + i]?.error, "string", "Lean accepted invalid trace " + i);
}
let agreements = 0;
let differences = 0;
let keyedAgreements = 0;
let matchedTraces = 0;
let mismatchedTraces = 0;
const knownDifferences = new Set<string>();
for (const [i, sample] of fixture.scenarios.entries()) {
  const parsed = parseFormalBudgetTrace(sample.trace);
  assert.ok(parsed.events.length > 0, sample.name);
  const actual = await sqliteTrace(parsed);
  const modeled = results[i]?.observations;
  assert.ok(modeled, results[i]?.error);
  const keyed = await sqliteTrace(parsed, true);
  assert.deepEqual(keyed, modeled, "tenant-wide stable-ID admission: " + sample.name);
  keyedAgreements += keyed.length;
  matchedTraces++; // Entire keyed run matched the modeled trace.
  let legacyDiffers = false;
  assert.equal(modeled.length, parsed.events.length);
  assert.equal(sample.expect.length, parsed.events.length);
  for (const [j, call] of sample.expect.entries()) {
    const label = sample.name + ", call " + (j + 1);
    assert.deepEqual(modeled[j], call.lean, "Lean: " + label);
    assert.deepEqual(actual[j], call.sqlite ?? call.lean, "SQLite: " + label);
    const kind = requireListedGap(label, modeled[j], actual[j], call.gap);
    if (kind === "listed") {
      console.log("Observed difference: " + label + ". " + call.gap);
      differences++;
      legacyDiffers = true;
      knownDifferences.add(call.gap!);
    } else agreements++;
  }
  if (legacyDiffers) mismatchedTraces++;
  else matchedTraces++;
}
assert.ok(agreements > 0 && differences > 0, "the observed-with-gaps label requires both matches and differences");
console.log("Budget replay: " + agreements + " matching calls, documented differences: " + differences + ".");
console.log("Tenant-wide stable-ID budget replay: " + keyedAgreements + " matching calls.");
console.log("Trace v1: both readers rejected " + invalidTraces.length + " invalid traces; Lean preserved 9007199254740993 NanoUSD.");
console.log("Coverage: sequential synthetic billing calls in exact binary USD. Authorization, quote authenticity, " +
  "concurrent calls, receipt redelivery and arbitrary native-currency conversion are outside this replay.");
console.log("FM07_FIXTURE " + JSON.stringify({
  claimId: "governed_execution_preserves_exposure",
  productionModulePaths: ["packages/vault/src/paid-counter.ts"],
  observedTraceCount: matchedTraces + mismatchedTraces, matchedTraceCount: matchedTraces,
  mismatchCount: mismatchedTraces, excludedTraceCount: invalidTraces.length + 1,
  knownGaps: [...knownDifferences,
    "Each trace is one scenario run against one of the two SQLite admission paths. Malformed inputs and the precision control have no SQLite comparison.",
    "This fixture covers sequential synthetic calls in exact binary USD. Authorization, quote authenticity, concurrency, receipt redelivery and arbitrary currency conversion are outside its comparisons."],
  status: "observed-with-gaps",
}));
