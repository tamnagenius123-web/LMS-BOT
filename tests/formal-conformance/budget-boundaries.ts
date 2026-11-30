import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { observedNanoUSDBounds } from "../../packages/contracts/src/formal-trace.js";
import { requireListedGap } from "./budget-gap.js";
import { ModelFault } from "../../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";

const inputs = {
  first: 100000000, second: 200000000, decimalCap: 300000000,
  cap: 5000000000, heldBound: 2000000000, lowCap: 1000000000, nextBound: 125000000, actual: 500000000,
};
const usd = (nanos: number) => nanos / 1e9;
const model = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run",
  "BudgetBoundaries.lean", JSON.stringify(inputs)], {
  cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), encoding: "utf8", timeout: 90_000,
}));
assert.deepEqual(model, {
  decimalExposure: "300000000", decimalAfter: "300000000", decimalExtraRefused: true,
  carried: "2000000000", frozen: true, canReserve: false, lateExposure: "0",
  duplicateUnchanged: true, receiptCount: 1, conflictingDuplicateRefused: true,
});

const decimal = nodeSqlitePort();
try {
  const meter = new SqlitePaidCounter(decimal.sql, "decimal", () => "day-1", { capUSD: usd(inputs.decimalCap) });
  await meter.run(usd(inputs.first), async () => ({ value: true, accountedUSD: usd(inputs.first) }));
  const read = () => decimal.sql.rows("SELECT used, used_exact FROM paid_counter WHERE tenant=?", "decimal")[0]!;
  const decimalUSD = (nanoUSD: string) => {
    const amount = BigInt(nanoUSD);
    const fraction = String(amount % 1000000000n).padStart(9, "0").replace(/0+$/, "");
    return String(amount / 1000000000n) + (fraction ? "." + fraction : "");
  };
  await meter.run(usd(inputs.second), async () => {
    assert.equal(read().used_exact, decimalUSD(model.decimalExposure));
    return { value: true, accountedUSD: usd(inputs.second) };
  });
  const row = read();
  assert.equal(row.used_exact, decimalUSD(model.decimalAfter));
  assert.deepEqual(observedNanoUSDBounds(Number(row.used)), { floor: 299999999n, ceiling: 300000000n });
  await assert.rejects(meter.run(usd(1), async () => assert.fail("over-cap call reached dispatch")),
    (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
  assert.deepEqual(read(), row);
  console.log("FM03.1 decimal boundary: both admit 0.1 plus 0.2 USD, settle 300000000 NanoUSD, and refuse one additional NanoUSD.");
} finally { decimal.close(); }

// Open two independent connections to the same file while one provider callback is outstanding.
const dir = mkdtempSync(join(tmpdir(), "lms-fm03-"));
const dbFile = join(dir, "meter.sqlite");
const old = nodeSqlitePort(dbFile);
let reopened: ReturnType<typeof nodeSqlitePort> | undefined;
let day = "day-1", now = 0;
const clock = { now: () => now, staleAfterMs: 10 };
const tenant = "carry";
let finish!: (result: { value: boolean; accountedUSD: number }) => void;
const receipt = new Promise<{ value: boolean; accountedUSD: number }>(resolve => { finish = resolve; });
const original = new SqlitePaidCounter(old.sql, tenant, () => day, { ...clock, capUSD: usd(inputs.cap) });
const pending = original.run(usd(inputs.heldBound), () => receipt);
try {
  const [prior] = original.receipts("day-1");
  assert.equal(prior?.status, "reserved");
  day = "day-2";
  now = 11;
  reopened = nodeSqlitePort(dbFile);
  const { sql } = reopened;
  const current = new SqlitePaidCounter(sql, tenant, () => day, { ...clock, capUSD: usd(inputs.lowCap) });
  let dispatched = 0;
  await current.run(usd(inputs.nextBound), async () => {
    dispatched++;
    return { value: true, accountedUSD: usd(inputs.nextBound) };
  });
  assert.equal(dispatched, 1);
  assert.equal(current.receipts("day-1")[0]?.status, "unknown");
  const currentRow = () => sql.rows("SELECT day, used, frozen FROM paid_counter WHERE tenant=?", tenant)[0]!;
  const expectedDay = { day: "day-2", used: usd(inputs.nextBound), frozen: 0 };
  assert.deepEqual({ ...currentRow() }, expectedDay);
  // This request fits the original cap and exceeds the reopened configuration.
  await assert.rejects(current.run(usd(inputs.lowCap + inputs.nextBound), async () => {
    dispatched++;
    return { value: true, accountedUSD: 0 };
  }), (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
  assert.equal(dispatched, 1, "over-new-cap request must not dispatch");
  assert.deepEqual({ ...currentRow() }, expectedDay);
  assert.ok(prior);
  now++;
  assert.equal(current.settleReceipt(prior.reservationId, usd(inputs.actual)), "settled");
  const afterDelivery = current.receipts("day-1");
  now++;
  finish({ value: true, accountedUSD: usd(inputs.actual) });
  assert.equal(await pending, true);
  const [late] = current.receipts("day-1");
  assert.equal(late?.reservationId, prior?.reservationId);
  assert.equal(late?.status, "settled");
  assert.equal(late?.accountedUSD, usd(inputs.actual));
  assert.deepEqual(current.receipts("day-1"), afterDelivery, "original callback delivered the same receipt");
  assert.equal(current.settleReceipt(prior.reservationId, usd(inputs.actual)), "settled");
  assert.throws(() => current.settleReceipt(prior.reservationId, usd(inputs.actual + 1)),
    (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
  assert.equal(current.receipts("day-1").length, model.receiptCount);
  assert.deepEqual(current.receipts("day-1"), afterDelivery);
  assert.deepEqual({ ...currentRow() }, expectedDay);
  requireListedGap(
    "FM03.1 rollover",
    { frozen: model.frozen, carried: model.carried },
    { frozen: false, carried: "0" },
    "Reopening with a lower configured cap admits a new-day call in SQLite; Lean carries the unresolved bound and freezes.",
  );
  console.log("FM03.1 rollover: reopening with a lower configured cap admits a new-day call in SQLite; Lean carries the unresolved bound and freezes.");
  console.log("Both evaluators retain one receipt on identical settlement and refuse a conflicting amount. SQLite preserves the new-day balance and original settlement timestamp.");
} finally {
  finish({ value: true, accountedUSD: usd(inputs.actual) });
  try { await pending; }
  finally {
    reopened?.close();
    old.close();
    unlinkSync(dbFile);
    rmdirSync(dir);
  }
}
