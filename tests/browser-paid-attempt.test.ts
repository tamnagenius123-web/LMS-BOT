import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const intent = {
  route: "generation" as const, connectionId: "fixture-connection", credentialVersion: 1,
  attemptId: "fixture-job-attempt-1", requestDigest: "fixture-request-signature",
};
const make = (sql: ReturnType<typeof nodeSqlitePort>["sql"], tenant = "fixture-learner") =>
  new SqlitePaidCounter(sql, tenant, () => "fixture-day", { subBudgetsUSD: { generation: 3 } });

test("one browser attempt saves its reservation and returns the original settled receipt on replay", async t => {
  const store = nodeSqlitePort();
  t.after(store.close);
  const meter = make(store.sql);
  const first = await meter.runRoutedAttempt(intent, 2, async () => ({ value: "fixture", accountedUSD: 0.7 }));
  assert.equal(first.kind, "executed");
  assert.equal(first.receipt.status, "settled");
  assert.equal(first.receipt.accountedUSD, 0.7);
  assert.deepEqual(await meter.runRoutedAttempt(intent, 2, async () => assert.fail("replayed callback")), {
    kind: "replayed", receipt: first.receipt,
  });
  assert.deepEqual(meter.receipts(), [first.receipt]);
  assert.equal(meter.routeUsage("fixture-day").generation, 0.7);
});

test("a known attempt returns its committed pending receipt while the first callback is running", async t => {
  const store = nodeSqlitePort();
  t.after(store.close);
  const meter = make(store.sql);
  let complete!: (x: { value: string; accountedUSD: number }) => void;
  const first = meter.runRoutedAttempt(intent, 2, () => new Promise<{ value: string; accountedUSD: number }>(resolve => { complete = resolve; }));
  const pending = await meter.runRoutedAttempt(intent, 2, async () => assert.fail("duplicate callback"));
  assert.equal(pending.kind, "replayed");
  assert.equal(pending.receipt.status, "reserved");
  assert.equal(meter.routeUsage("fixture-day").generation, 2);
  complete({ value: "fixture", accountedUSD: 0.7 });
  assert.equal((await first).receipt.reservationId, pending.receipt.reservationId);
});

test("reopen preserves an unknown attempt and the held bound until its receipt is settled once", async t => {
  const dir = mkdtempSync(join(tmpdir(), "fixture-paid-attempt-"));
  let second: ReturnType<typeof nodeSqlitePort> | undefined;
  t.after(() => {
    second?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const path = join(dir, "meter.sqlite");
  const first = nodeSqlitePort(path);
  const meter = make(first.sql);
  try {
    await assert.rejects(meter.runRoutedAttempt(intent, 2, async () => { throw new Error("fixture unavailable"); }), /fixture unavailable/);
  } finally { first.close(); }
  second = nodeSqlitePort(path);
  const restarted = make(second.sql);
  const stored = await restarted.runRoutedAttempt(intent, 2, async () => assert.fail("unexpected second call"));
  assert.equal(stored.kind, "replayed");
  assert.equal(stored.receipt.status, "unknown");
  assert.equal(restarted.routeUsage("fixture-day").generation, 2);
  const reservation = stored.receipt.reservationId;
  assert.equal(restarted.settleReceipt(reservation, 0.5), "settled");
  assert.equal(restarted.settleReceipt(reservation, 0.5), "settled");
  assert.equal(restarted.routeUsage("fixture-day").generation, 0.5);
});

test("a changed request does not overwrite an existing attempt", async t => {
  const store = nodeSqlitePort();
  t.after(store.close);
  const meter = make(store.sql);
  await meter.runRoutedAttempt(intent, 2, async () => ({ value: "fixture", accountedUSD: 0.7 }));
  await assert.rejects(meter.runRoutedAttempt({ ...intent, requestDigest: "another-fixture-signature" }, 2,
    async () => assert.fail("conflict called provider")), (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
  assert.equal(meter.routeUsage("fixture-day").generation, 0.7);
});

test("a later budget configuration blocks new calls without hiding an existing receipt", async t => {
  const store = nodeSqlitePort();
  t.after(store.close);
  const first = await make(store.sql).runRoutedAttempt(intent, 2, async () => ({ value: "fixture", accountedUSD: 0.6 }));
  const changedMeter = new SqlitePaidCounter(store.sql, "fixture-learner", () => "tomorrow", { capUSD: 1 });
  const replay = await changedMeter.runRoutedAttempt(intent, 2, async () => assert.fail("existing attempt reran"));
  assert.deepEqual(replay, { kind: "replayed", receipt: first.receipt });
  await assert.rejects(changedMeter.runRoutedAttempt({ ...intent, attemptId: "another-attempt" }, 0.5,
    async () => assert.fail("unconfigured route ran")), (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
});
