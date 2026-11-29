import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ModelFault } from "../../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";

type Outcome = "settled" | "refused" | "unknown" | "overrun";
type Observation = [outcome: Outcome, exposureAtDispatch: number | null, exposureAfter: number, frozen: boolean];
type Call = { day: number; id: number; bound: number; actual: number | null;
  expect: Observation; sqlite?: Observation; gap?: string };
type Scenario = { name: string; cap: number; calls: Call[] };

// One quarter USD equals 250,000,000 NanoUSD and is exactly representable in binary64.
const fixture = JSON.parse(readFileSync(new URL("./budget-traces.json", import.meta.url), "utf8")) as {
  version: number; unit: string; observationColumns: string[]; scenarios: Scenario[];
};
assert.equal(fixture.version, 1);
assert.equal(fixture.unit, "quarter-USD");
assert.deepEqual(fixture.observationColumns, ["outcome", "exposureAtDispatch", "exposureAfter", "frozen"]);
assert.ok(fixture.scenarios.length > 0, "empty budget replay");
const samples = fixture.scenarios.map(sample => {
  // Bound the fixture domain before either evaluator runs; their arithmetic
  // agrees on these small dyadic amounts. No decision/expected output goes to Lean.
  assert.ok(sample.calls.length > 0, sample.name);
  for (const n of [sample.cap, ...sample.calls.flatMap(c => [c.day, c.id, c.bound, c.actual ?? 0])])
    assert.ok(Number.isSafeInteger(n) && n >= 0 && n <= 1000);
  return { cap: sample.cap, calls: sample.calls.map(({ day, id, bound, actual }) => ({ day, id, bound, actual })) };
});

async function sqliteTrace(sample: Scenario): Promise<Observation[]> {
  const { sql, close } = nodeSqlitePort();
  const tenant = "budget-replay";
  let day = 1;
  const meter = new SqlitePaidCounter(sql, tenant, () => String(day), { capUSD: sample.cap / 4, now: () => 0 });
  function read() {
    const row = sql.rows("SELECT used, frozen FROM paid_counter WHERE tenant=?", tenant)[0];
    return { exposure: Number(row?.used ?? 0) * 4, frozen: Boolean(row?.frozen) };
  }
  const observed: Observation[] = [];
  try {
    for (const call of sample.calls) {
      day = call.day;
      const unknown = new Error("synthetic provider outcome unknown");
      let during: number | null = null;
      let outcome: Outcome = "settled";
      try {
        await meter.run(call.bound / 4, async () => {
          during = read().exposure; // Inside the provider callback, after SQL admission.
          if (call.actual === null) throw unknown;
          return { value: undefined, accountedUSD: call.actual / 4 };
        });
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
const job = spawnSync("lake", ["env", "lean", "--run", "BudgetReplay.lean"], {
  cwd: fileURLToPath(new URL("../../formal/", import.meta.url)),
  encoding: "utf8", input: JSON.stringify(samples) + "\n", timeout: 90_000,
});
if (job.error) throw job.error;
assert.equal(job.status, 0, job.stderr || job.stdout || "Lean budget replay failed");
const modeled: Observation[][] = JSON.parse(job.stdout);
assert.equal(modeled.length, fixture.scenarios.length);
let agreements = 0;
let differences = 0;
for (const [i, sample] of fixture.scenarios.entries()) {
  const actual = await sqliteTrace(sample);
  assert.equal(modeled[i]?.length, sample.calls.length);
  for (const [j, call] of sample.calls.entries()) {
    const label = sample.name + ", call " + (j + 1);
    assert.deepEqual(modeled[i]![j], call.expect, "Lean: " + label);
    assert.deepEqual(actual[j], call.sqlite ?? call.expect, "SQLite: " + label);
    if (call.sqlite) {
      assert.ok(call.gap);
      assert.notDeepEqual(actual[j], modeled[i]![j], label);
      console.log("Observed difference: " + label + ". " + call.gap);
      differences++;
    } else {
      assert.deepEqual(actual[j], modeled[i]![j], label);
      agreements++;
    }
  }
}
assert.ok(agreements > 0 && differences > 0, "the observed-with-gaps label requires both matches and differences");
console.log("Budget replay: " + agreements + " matching calls, " + differences + " documented differences.");
console.log("Coverage: sequential synthetic billing calls in quarter USD. Authorization, quote authenticity, " +
  "concurrent calls, receipt redelivery and arbitrary native-currency conversion are outside this replay.");
