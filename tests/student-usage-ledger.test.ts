import assert from "node:assert/strict";
import test from "node:test";
import { parseStudentUsage } from "../packages/contracts/src/student-usage.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";

const owner = "app:" + "a".repeat(32);
const other = "app:" + "b".repeat(32);
const day = "2026-12-02";

test("usage authorizes the app owner and a read without a ledger creates no tables", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const secret = new UserSecretAuthority(sql, {}, async id => id === owner);
  const tables = () => sql.rows("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name");
  const before = tables();
  assert.deepEqual(await secret.usage(owner, owner, day),
    { day, metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} });
  assert.deepEqual(tables(), before);
  await assert.rejects(secret.usage(owner, other, day), /scope/);
  await assert.rejects(secret.usage(other, other, day), /scope/);
  const foreign = new SqlitePaidCounter(sql, other, () => day, { capUSD: 1.1 });
  await foreign.run(1, async () => ({ value: null, accountedUSD: 0.9 }));
  assert.equal((await secret.usage(owner, owner, day)).metered, false);
});

test("usage separates settled receipt amounts from holds and reports a writer-supplied cap as explicit", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const secret = new UserSecretAuthority(sql, {}, async id => id === owner);
  let admissionDay = day;
  const meter = new SqlitePaidCounter(sql, owner, () => admissionDay,
    { capUSD: 0.93, subBudgetsUSD: { embedding: 0.91 } });
  await meter.runRouted({ route: "embedding" }, 0.2, async () => ({ value: null, accountedUSD: 0.1 }));
  await meter.runRouted({ route: "embedding" }, 0.3, async () => ({ value: null, accountedUSD: 0.2 }));
  await assert.rejects(meter.runRouted({ route: "embedding" }, 0.4, async () => {
    const reserved = await secret.usage(owner, owner, day);
    assert.equal(reserved.heldUSD, 0.4);
    throw new Error("synthetic unresolved charge");
  }), /synthetic unresolved/);
  const usage = await secret.usage(owner, owner, day);
  assert.deepEqual(usage, { day, metered: true, spentUSD: 0.3, heldUSD: 0.4, capUSD: 0.93, capSource: "explicit", capReached: false, byRoute: { embedding: 0.3 } });
  assert.deepEqual(parseStudentUsage(usage), usage);
  assert.equal(parseStudentUsage({ ...usage, connectionId: "synthetic" }), null);
  assert.equal(parseStudentUsage({ ...usage, metered: false }), null);
  const unknown = meter.receipts(day).find(receipt => receipt.status === "unknown")!;
  meter.settleReceipt(unknown.reservationId, 0.45);
  const overrun = await secret.usage(owner, owner, day);
  assert.equal(overrun.spentUSD, 0.75);
  assert.deepEqual(overrun.byRoute, meter.routeUsage(day));
  assert.equal(overrun.heldUSD, 0);
  admissionDay = "2026-12-03";
  const next = new SqlitePaidCounter(sql, owner, () => admissionDay);
  await next.run(1, async () => ({ value: null, accountedUSD: 0.5 }));
  assert.deepEqual(await secret.usage(owner, owner, admissionDay),
    { day: admissionDay, metered: true, spentUSD: 0.5, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} });
});
