import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const denied = (e: unknown) => e instanceof ModelFault && e.code === "budget_wait";
const result = (accountedUSD: number) => async () => ({ value: true, accountedUSD });
const generation = { route: "generation" as const };

test("decimal tenant and route caps admit exactly 0.1 plus 0.2 and refuse one more NanoUSD", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const open = () => new SqlitePaidCounter(sql, "learner", () => "day", { capUSD: 0.3, subBudgetsUSD: { generation: 0.3 } });
  await open().runRouted(generation, 0.1, result(0.1));
  await open().runRouted(generation, 0.2, result(0.2));
  const meter = open();
  assert.equal(meter.routeUsage("day").generation, 0.3);
  assert.equal(sql.rows("SELECT used FROM paid_counter")[0]?.used, 0.3);
  let dispatched = 0;
  await assert.rejects(meter.runRouted(generation, 1e-9, async () => {
    dispatched++; return { value: true, accountedUSD: 0 };
  }), denied);
  assert.equal(dispatched, 0);
  assert.equal(meter.receipts().length, 2);
});

test("configured route partitions and refunds use exact monetary ticks", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const subset = { generation: 0.1, transcription: 0.2 };
  assert.doesNotThrow(() => new SqlitePaidCounter(sql, "learner", () => "day", { capUSD: 0.3, subBudgetsUSD: subset }));
  assert.throws(() => new SqlitePaidCounter(sql, "learner", () => "day", {
    capUSD: 0.3, subBudgetsUSD: { generation: 0.100000001, transcription: 0.2 },
  }), denied);
  const meter = new SqlitePaidCounter(sql, "learner", () => "day", { capUSD: 1, subBudgetsUSD: { generation: 1 } });
  await meter.runRouted(generation, 0.3, result(0.1));
  await meter.runRouted(generation, 0.2, result(0.1));
  assert.equal(sql.rows("SELECT used FROM paid_counter")[0]?.used, 0.2);
  assert.equal(meter.routeUsage("day").generation, 0.2);
});

test("legacy fractional balances retain precision and a large REAL projection cannot erase one NanoUSD", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const legacy = new SqlitePaidCounter(sql, "legacy", () => "day", { capUSD: 0.4 });
  const used = 0.30000000000000004;
  sql.run("INSERT INTO paid_counter(tenant,day,used,busy,frozen,overrun) VALUES('legacy','day',?,0,0,0)", used);
  await assert.rejects(legacy.run(0.1, result(0)), denied);
  assert.equal(sql.rows("SELECT used FROM paid_counter WHERE tenant='legacy'")[0]?.used, used);
  await legacy.run(0.01, result(0));
  assert.equal(sql.rows("SELECT used FROM paid_counter WHERE tenant='legacy'")[0]?.used, used);
  const huge = new SqlitePaidCounter(sql, "huge", () => "day", { capUSD: 16777217 });
  await huge.run(16777216, result(16777216));
  await huge.run(1e-9, result(1e-9));
  const stored = sql.rows("SELECT used, used_exact FROM paid_counter WHERE tenant='huge'")[0]!;
  assert.equal(stored.used, 16777216);
  assert.equal(stored.used_exact, "16777216.000000001");
  await assert.rejects(huge.run(1, result(0)), denied);
  assert.equal(huge.receipts().length, 2);
});

test("a legacy writer's REAL-only settlement is visible to later tenant and route admissions", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const meter = new SqlitePaidCounter(sql, "legacy", () => "day", { capUSD: 1, subBudgetsUSD: { generation: 0.5 } });
  await meter.runRouted(generation, 0.1, result(0.1));
  sql.run("UPDATE paid_counter SET used=0.8 WHERE tenant='legacy'");
  sql.run("UPDATE paid_counter_routes SET used=0.4 WHERE tenant='legacy'");
  await assert.rejects(meter.run(0.3, async () => assert.fail("stale tenant balance")), denied);
  await assert.rejects(meter.runRouted(generation, 0.2, async () => assert.fail("stale route balance")), denied);
  await meter.runRouted(generation, 0.1, result(0.1));
  assert.equal(meter.routeUsage("day").generation, 0.5);
  assert.equal(sql.rows("SELECT used_exact FROM paid_counter")[0]?.used_exact, "0.9");
});
