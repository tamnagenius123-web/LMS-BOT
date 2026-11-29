import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const refused = (error: unknown) => error instanceof ModelFault && error.code === "budget_wait";
const route = { route: "generation" as const };
const native = { amount: 37, unit: "credit" };

test("a persisted unknown receipt reconciles once across meter instances, including exact native units", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let now = 10;
  const open = (tenant = "learner") => new SqlitePaidCounter(sql, tenant, () => "day", {
    subBudgetsUSD: { generation: 5 }, now: () => now,
  });
  const failed = new Error("unknown provider outcome");
  await assert.rejects(open().runRouted(route, 2, async () => { throw failed; }), e => e === failed);
  const [before] = open().receipts();
  assert.equal(before?.status, "unknown");
  const id = before!.reservationId;
  assert.throws(() => open("peer").settleReceipt(id, 0.5, native), refused);
  assert.throws(() => open().settleReceipt("missing", 0.5, native), refused);
  assert.throws(() => open().settleReceipt(id, NaN, native), refused);
  assert.equal(open().routeUsage("day").generation, 2);
  now++;
  assert.equal(open().settleReceipt(id, 0.5, native), "settled");
  const settled = open().receipts();
  assert.equal(settled[0]?.settledAt, now);
  assert.equal(settled[0]?.nativeAmount, 37);
  now++;
  assert.equal(open().settleReceipt(id, 0.5, native), "settled");
  assert.throws(() => open().settleReceipt(id, 0.25, native), refused);
  assert.throws(() => open().settleReceipt(id, 0.5, { ...native, unit: "USD" }), refused);
  assert.throws(() => open().settleReceipt(id, 0.5, { ...native, amount: 38 }), refused);
  assert.throws(() => open().settleReceipt(id, 0.5), refused);
  assert.deepEqual(open().receipts(), settled);
  assert.equal(open().routeUsage("day").generation, 0.5);
  assert.equal(sql.rows("SELECT used FROM paid_counter")[0]?.used, 0.5);
});

test("settlement rollback retains the whole bound and an overrun is applied once", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const meter = new SqlitePaidCounter(sql, "learner", () => "day", { subBudgetsUSD: { generation: 5 } });
  sql.run("CREATE TRIGGER reject_settlement BEFORE UPDATE ON paid_receipts WHEN NEW.status='overrun' BEGIN SELECT RAISE(ABORT,'fixture disk error'); END");
  await assert.rejects(meter.runRouted(route, 1, async () => ({ value: 1, accountedUSD: 2 })), /fixture disk error/);
  const [unknown] = meter.receipts();
  assert.equal(unknown?.status, "unknown");
  const row = () => ({ ...sql.rows("SELECT used,overrun,frozen,busy FROM paid_counter")[0] });
  assert.deepEqual(row(), { used: 1, overrun: 0, frozen: 0, busy: 0 });
  assert.equal(meter.routeUsage("day").generation, 1);
  sql.run("DROP TRIGGER reject_settlement");
  const id = unknown!.reservationId;
  assert.equal(meter.settleReceipt(id, 2), "overrun");
  assert.equal(meter.settleReceipt(id, 2), "overrun");
  assert.deepEqual(row(), { used: 2, overrun: 1, frozen: 1, busy: 0 });
  assert.equal(meter.routeUsage("day").generation, 2);
  await assert.rejects(meter.run(1, async () => ({ value: 1, accountedUSD: 0 })), refused);
});

test("pre-replay terminal rows retain native-null identity; a legacy debit without a receipt stays untouched", t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const meter = new SqlitePaidCounter(sql, "legacy", () => "day");
  sql.run("INSERT INTO paid_counter(tenant,day,used,busy,frozen,overrun) VALUES('legacy','day',1.25,0,0,0)");
  sql.run("INSERT INTO paid_receipts(reservation,tenant,day,payer,bound_usd,accounted_usd,status,created_at,settled_at) VALUES('old','legacy','day','user',1,0.25,'settled',1,2)");
  const rows = meter.receipts();
  assert.equal(meter.settleReceipt("old", 0.25), "settled");
  assert.throws(() => meter.settleReceipt("old", 0.25, { amount: 0, unit: "credit" }), refused);
  assert.throws(() => meter.settleReceipt("", 1), refused);
  assert.deepEqual(meter.receipts(), rows);
  assert.deepEqual({ ...sql.rows("SELECT used,reservation FROM paid_counter")[0] }, { used: 1.25, reservation: null });
});

test("a partially settled legacy reservation never refunds twice after the schema upgrade", t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  // Old callback crashed after the balance write and before finalizing the receipt.
  sql.run("CREATE TABLE paid_receipts (reservation TEXT PRIMARY KEY, tenant TEXT NOT NULL, day TEXT NOT NULL, route TEXT, connection_id TEXT, credential_version INTEGER, payer TEXT NOT NULL, bound_usd REAL NOT NULL, accounted_usd REAL, native_amount REAL, native_unit TEXT, status TEXT NOT NULL, created_at INTEGER NOT NULL, settled_at INTEGER)");
  sql.run("INSERT INTO paid_receipts(reservation,tenant,day,route,payer,bound_usd,status,created_at) VALUES('ambiguous','legacy','day','generation','user',2,'reserved',1)");
  const meter = new SqlitePaidCounter(sql, "legacy", () => "day");
  sql.run("INSERT INTO paid_counter(tenant,day,used,busy,frozen,overrun) VALUES('legacy','day',0.5,0,0,0)");
  sql.run("INSERT INTO paid_counter_routes(tenant,day,route,used,frozen) VALUES('legacy','day','generation',0.5,0)");
  for (const status of ["reserved", "unknown"]) {
    sql.run("UPDATE paid_receipts SET status=?", status);
    assert.throws(() => meter.settleReceipt("ambiguous", 0.5), refused);
    assert.equal(sql.rows("SELECT used FROM paid_counter")[0]?.used, 0.5);
    assert.equal(meter.routeUsage("day").generation, 0.5);
    assert.equal(meter.receipts()[0]?.status, status);
  }
});

test("an invalid late callback preserves an independently settled receipt and its active lock", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const meter = new SqlitePaidCounter(sql, "learner", () => "day");
  let finish!: () => void;
  const completed = new Promise<void>(r => { finish = r; });
  const pending = meter.run(2, async () => { await completed; return { value: true, accountedUSD: NaN }; });
  try {
    const id = meter.receipts()[0]!.reservationId;
    assert.equal(meter.settleReceipt(id, 0.5), "settled");
    assert.equal(sql.rows("SELECT busy FROM paid_counter")[0]?.busy, 1);
  } finally { finish(); }
  await assert.rejects(pending, refused);
  assert.deepEqual({ ...sql.rows("SELECT used,frozen,busy FROM paid_counter")[0] }, { used: 0.5, frozen: 0, busy: 0 });
  assert.equal(meter.receipts()[0]?.status, "settled");
});
