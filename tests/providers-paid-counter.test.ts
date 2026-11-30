import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { Metered } from "../packages/contracts/src/model.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// Synthetic amounts only; no provider is contacted.
const budgetWait = (error: unknown) => error instanceof ModelFault && error.code === "budget_wait";
const ok = (accountedUSD: number) => async () => ({ value: "ok", accountedUSD });
const never = () => new Promise<never>(() => {});
function setup(options: { capUSD?: number; staleAfterMs?: number } = {}) {
  const { sql } = nodeSqlitePort();
  const clock = { day: "2026-11-29", now: 1_000_000 };
  // A new instance over the same store stands in for the process that starts after a crash.
  const open = () => new SqlitePaidCounter(sql, "tenant-a", () => clock.day, { ...options, now: () => clock.now });
  const row = () => sql.rows("SELECT * FROM paid_counter WHERE tenant=?", "tenant-a")[0]!;
  return { clock, open, row };
}

test("an overrun records the actual amount and the excess, and stops spending for that day", async () => {
  const { open, row } = setup();
  await assert.rejects(open().run(0.5, ok(3)), budgetWait);
  assert.equal(row().used, 3);
  assert.equal(row().overrun, 2.5);
  await assert.rejects(open().run(0.1, ok(0)), budgetWait);
});

test("an overrun freeze is day-scoped: the next day starts from zero", async () => {
  const { clock, open, row } = setup();
  await assert.rejects(open().run(0.5, ok(3)), budgetWait);
  clock.day = "2026-11-30";
  assert.equal(await open().run(5, ok(1)), "ok");
  assert.equal(row().used, 1);
  assert.equal(row().overrun, 0);
});

test("a reservation left by a crash blocks until it is stale, then is recovered with its bound kept", async () => {
  const { clock, open } = setup({ staleAfterMs: 60_000 });
  void open().run(2, never);
  clock.now += 59_000;
  await assert.rejects(open().run(1, ok(0)), budgetWait);
  clock.now += 2_000;
  // Recovered, but the unknown outcome still counts: 2.00 kept + 3.50 exceeds the cap, 2.00 + 3.00 fits.
  await assert.rejects(open().run(3.5, ok(0)), budgetWait);
  assert.equal(await open().run(3, ok(0)), "ok");
});

test("a pending prior-day reservation remains funded after its active lock expires", async () => {
  const { clock, open } = setup({ staleAfterMs: 60_000 });
  void open().run(2, never);
  clock.day = "2026-11-30";
  await assert.rejects(open().run(1, ok(0)), budgetWait);
  clock.now += 61_000;
  await assert.rejects(open().run(3.000000001, ok(0)), budgetWait);
  assert.equal(await open().run(3, ok(0)), "ok");
});

test("a recovered call that finishes late settles its own debit without releasing the newer reservation", async () => {
  const { clock, open, row } = setup({ staleAfterMs: 60_000 });
  let finishFirst!: () => void, finishSecond!: () => void;
  const first = open().run(2, () => new Promise<Metered<string>>(resolve => { finishFirst = () => resolve({ value: "first", accountedUSD: 0.5 }); }));
  clock.now += 61_000;
  const second = open().run(1, () => new Promise<Metered<string>>(resolve => { finishSecond = () => resolve({ value: "second", accountedUSD: 1 }); }));
  finishFirst();
  assert.equal(await first, "first");
  await assert.rejects(open().run(1, ok(0)), budgetWait);
  finishSecond();
  assert.equal(await second, "second");
  assert.equal(row().used, 1.5);
});

test("the daily cap is a setting with US$5 as the default", async () => {
  await assert.rejects(setup({ capUSD: 1 }).open().run(1.5, ok(0)), budgetWait);
  assert.equal(await setup({ capUSD: 8 }).open().run(7, ok(0)), "ok");
  await assert.rejects(setup().open().run(5.01, ok(0)), budgetWait);
  assert.throws(() => setup({ capUSD: Number.NaN }).open(), budgetWait);
});
