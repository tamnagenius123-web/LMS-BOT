import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const refused = (e: unknown) => e instanceof ModelFault && e.code === "budget_wait";
const charge = (n: number) => async () => ({ value: true, accountedUSD: n });
const generation = { route: "generation" as const };
const unknown = async (): Promise<never> => { throw new Error("outcome pending"); };

test("prior-day holds count once across successive days and across routes until original settlement", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let day = "one";
  const open = (tenant = "student") => new SqlitePaidCounter(sql, tenant, () => day, {
    capUSD: 1.5, subBudgetsUSD: { generation: 0.8, transcription: 0.7 },
  });
  await assert.rejects(open().runRouted(generation, 0.7, unknown), /outcome pending/);
  const prior = open().receipts()[0]!;
  day = "two";
  await assert.rejects(open().runRouted(generation, 0.100000001, charge(0)), refused);
  await open().runRouted(generation, 0.1, charge(0.1));
  await open().runRouted({ route: "transcription" }, 0.7, charge(0.7));
  await assert.rejects(open().run(1e-9, charge(0)), refused);
  await open("other").run(1.5, charge(0));
  day = "three";
  await open().run(0.8, charge(0.8));
  await assert.rejects(open().run(1e-9, charge(0)), refused);
  open().settleReceipt(prior.reservationId, 0.3);
  open().settleReceipt(prior.reservationId, 0.3);
  assert.equal(open().routeUsage("one").generation, 0.3);
  await open().run(0.7, charge(0.7));
  await assert.rejects(open().run(1e-9, charge(0)), refused);
});

test("lower configured cap freezes the day on refused admission and stays frozen after a late receipt", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let day = "one";
  const open = (capUSD: number) => new SqlitePaidCounter(sql, "student", () => day, { capUSD });
  await assert.rejects(open(5).run(2, unknown), /outcome pending/);
  const prior = open(5).receipts()[0]!;
  day = "two";
  await assert.rejects(open(1).run(0.1, async () => assert.fail("over-cap dispatch")), refused);
  assert.deepEqual({ ...sql.rows("SELECT day,frozen FROM paid_counter")[0] }, { day, frozen: 1 });
  open(1).settleReceipt(prior.reservationId, 0.5);
  await assert.rejects(open(1).run(0.1, async () => assert.fail("frozen dispatch")), refused);
  assert.deepEqual(open(1).receipts("two"), []);
});

test("a late prior-day overrun blocks new calls in the current bucket", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let day = "one";
  const meter = new SqlitePaidCounter(sql, "student", () => day, { capUSD: 5 });
  await assert.rejects(meter.run(1, unknown), /outcome pending/);
  const prior = meter.receipts()[0]!;
  day = "two";
  await meter.run(1, charge(1));
  assert.equal(meter.settleReceipt(prior.reservationId, 1.5), "overrun");
  await assert.rejects(meter.run(1, async () => assert.fail("unfrozen late overrun")), refused);
});

test("an old callback clock cannot rewind a newer day or change its settled usage", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let now = 0;
  const options = { now: () => now, staleAfterMs: 1, capUSD: 2 };
  const first = new SqlitePaidCounter(sql, "student", () => "old", options);
  const next = new SqlitePaidCounter(sql, "student", () => "new", options);
  let finish!: () => void;
  const pending = first.run(1, async () => { await new Promise<void>(resolve => { finish = resolve; }); return { value: true, accountedUSD: 0.5 }; });
  try {
    now = 2;
    await next.run(1, charge(0.5));
    finish();
    await pending;
    assert.deepEqual({ ...sql.rows("SELECT day,used FROM paid_counter")[0] }, { day: "new", used: 0.5 });
    await next.run(1.5, charge(0));
  } finally { finish(); await pending; }
});

test("an unresolved legacy lock without a receipt stays held for reconciliation", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let day = "old";
  const meter = new SqlitePaidCounter(sql, "student", () => day, { now: () => 100, staleAfterMs: 1 });
  sql.run("INSERT INTO paid_counter(tenant,day,used,busy,frozen,overrun,reservation,bound,since) VALUES('student','old',2,1,0,0,'legacy',2,0)");
  await assert.rejects(meter.run(1, async () => assert.fail("unreceipted lock")), refused);
  day = "new";
  await assert.rejects(meter.run(1, async () => assert.fail("unreceipted rollover")), refused);
  assert.deepEqual({ ...sql.rows("SELECT day,used,busy FROM paid_counter")[0] }, { day: "old", used: 2, busy: 1 });
  assert.deepEqual(meter.receipts(), []);
});

test("a stale admission clock cannot reopen an earlier budget day", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let day = "2026-01-20";
  const open = () => new SqlitePaidCounter(sql, "clock", () => day, { capUSD: 1 });
  await open().run(1, charge(1));
  day = "2026-01-19";
  await assert.rejects(open().run(1, async () => assert.fail("clock rewound")), refused);
  day = "2026-01-20";
  await assert.rejects(open().run(1e-9, async () => assert.fail("current exposure erased")), refused);
  assert.deepEqual({ ...sql.rows("SELECT day,used FROM paid_counter")[0] }, { day, used: 1 });
});
