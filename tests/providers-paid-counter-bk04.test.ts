import test from "node:test";
import assert from "node:assert/strict";
import { ModelFault } from "../packages/contracts/src/model.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// BK04: BYOK metering on the existing SqlitePaidCounter — route
// sub-budgets partitioning the daily cap, and the receipt sidecar
// (payer, connection/version, native units, settled/unknown status).
// Synthetic amounts only; no provider is contacted.
const budgetWait = (error: unknown) => error instanceof ModelFault && error.code === "budget_wait";
const DAY = "2026-11-29";
function setup(options: { capUSD?: number; staleAfterMs?: number; subBudgetsUSD?: Record<string, number> } = {}) {
  const { sql } = nodeSqlitePort();
  const clock = { day: DAY, now: 1_000_000 };
  // A new instance over the same store stands in for a reconnect or a
  // process restart: neither may reset the counter.
  const open = () => new SqlitePaidCounter(sql, "tenant-a", () => clock.day, { ...options, now: () => clock.now });
  return { sql, clock, open };
}
const gen = { route: "generation" as const, connectionId: "conn-openai", credentialVersion: 1 };
const genSwitched = { route: "generation" as const, connectionId: "conn-openai-2", credentialVersion: 1 };
const lectureStt = { route: "lecture-stt" as const, connectionId: "conn-openrouter", credentialVersion: 3 };

test("a delayed authorization cannot dispatch after its reservation expires or another job takes the slot", async () => {
  for (const replaced of [false, true]) {
    const { open, clock } = setup({ staleAfterMs: 10, subBudgetsUSD: { generation: 1 } });
    const mine = { ...gen, attemptId: "waiting", requestDigest: "body" };
    let sends = 0;
    const transport = async () => { sends++; return { value: "ok", accountedUSD: 0.1 }; };
    await assert.rejects(open().runAuthorizedRoutedAttempt(mine, 0.2, async () => {
      clock.now += 11;
      if (replaced) await open().runRouted(gen, 0.2, async () => ({ value: null, accountedUSD: 0.1 }));
      return true;
    }, transport));
    assert.equal(sends, 0);
    assert.equal((await open().runAuthorizedRoutedAttempt(mine, 0.2, async () => true, transport)).kind, "executed");
    assert.equal(sends, 1);
  }
});

test("a proven-unsent attempt retains its original request, payer and bound across a restart", async () => {
  const { open } = setup({ subBudgetsUSD: { generation: 1 } });
  const mine = { ...gen, attemptId: "pause", requestDigest: "original" };
  let sends = 0;
  const transport = async () => { sends++; return { value: null, accountedUSD: 0 }; };
  await assert.rejects(open().runAuthorizedRoutedAttempt(mine, 0.2, async () => false, transport));
  for (const changed of [{ ...mine, requestDigest: "changed" }, { ...mine, connectionId: "other" }]) {
    await assert.rejects(open().runAuthorizedRoutedAttempt(changed, 0.2, async () => true, transport), budgetWait);
  }
  await assert.rejects(open().runAuthorizedRoutedAttempt(mine, 0.3, async () => true, transport), budgetWait);
  assert.equal(sends, 0);
  assert.equal((await open().runAuthorizedRoutedAttempt(mine, 0.2, async () => true, transport)).kind, "executed");
  assert.equal((await open().runAuthorizedRoutedAttempt(mine, 0.2, async () => true, transport)).kind, "replayed");
  assert.equal(sends, 1);
});

test("route sub-budgets must partition the daily cap, never multiply it", () => {
  const { open } = setup({ capUSD: 5 });
  assert.throws(() => new SqlitePaidCounter(nodeSqlitePort().sql, "t", () => DAY,
    { capUSD: 5, subBudgetsUSD: { generation: 3, "lecture-stt": 3 } }), budgetWait);
  assert.throws(() => new SqlitePaidCounter(nodeSqlitePort().sql, "t", () => DAY,
    { capUSD: 5, subBudgetsUSD: { generation: 6 } }), budgetWait);
  assert.throws(() => new SqlitePaidCounter(nodeSqlitePort().sql, "t", () => DAY,
    { capUSD: 5, subBudgetsUSD: { generation: 0 } }), budgetWait);
  assert.throws(() => new SqlitePaidCounter(nodeSqlitePort().sql, "t", () => DAY,
    { capUSD: 5, subBudgetsUSD: { generation: Number.NaN } }), budgetWait);
  assert.doesNotThrow(() => open());
});

test("a routed call refuses when its route has no sub-budget configured", async () => {
  const { open } = setup({ subBudgetsUSD: { generation: 2 } });
  await assert.rejects(open().runRouted(lectureStt, 0.5, async () => ({ value: "x", accountedUSD: 0.1 })), budgetWait);
});

const transcription = { route: "transcription" as const, connectionId: "conn-openai", credentialVersion: 1 };

test("the transcription route joins the same partition — opening it does not raise the cap", async () => {
  // A partition that funds general transcription alongside generation
  // and the pinned lecture route sums inside the cap: accepted.
  const { open } = setup({
    capUSD: 5, subBudgetsUSD: { generation: 2, "lecture-stt": 2, transcription: 1 },
  });
  assert.equal(await open().runRouted(transcription, 0.5, async () => ({ value: "t", accountedUSD: 0.5 })), "t");
  // The same three routes with transcription funded ON TOP of a full
  // partition (2 + 2 + 2 > 5) multiply the cap: the constructor refuses.
  assert.throws(() => new SqlitePaidCounter(nodeSqlitePort().sql, "t", () => DAY,
    { capUSD: 5, subBudgetsUSD: { generation: 2, "lecture-stt": 2, transcription: 2 } }), budgetWait);
  // And a counter whose partition does not name transcription refuses
  // a transcription call outright instead of spending unbudgeted.
  const { open: openWithout } = setup({ subBudgetsUSD: { generation: 2, "lecture-stt": 2 } });
  await assert.rejects(
    openWithout().runRouted(transcription, 0.5, async () => ({ value: "x", accountedUSD: 0.1 })), budgetWait);
});

test("a route sub-budget binds independently of the remaining total", async () => {
  const { open } = setup({ subBudgetsUSD: { generation: 1, "lecture-stt": 2 } });
  assert.equal(await open().runRouted(gen, 0.6, async () => ({ value: "a", accountedUSD: 0.6 })), "a");
  // Total still has 4.40 of room, but the generation partition is spent.
  await assert.rejects(open().runRouted(gen, 0.5, async () => ({ value: "b", accountedUSD: 0 })), budgetWait);
  // The lecture-stt partition is untouched.
  assert.equal(await open().runRouted(lectureStt, 0.5, async () => ({ value: "c", accountedUSD: 0.5 })), "c");
  assert.deepEqual(open().routeUsage(DAY), { generation: 0.6, "lecture-stt": 0.5 });
});

test("switching connections mid-day never resets the counter or the route partition", async () => {
  const { open } = setup({ subBudgetsUSD: { generation: 1 } });
  await open().runRouted(gen, 0.7, async () => ({ value: "a", accountedUSD: 0.7 }));
  // A fresh counter instance (reconnect / key switch / restart) over the
  // same store, spending through a different connection on the same route.
  await assert.rejects(open().runRouted(genSwitched, 0.4, async () => ({ value: "b", accountedUSD: 0 })), budgetWait);
  assert.equal(await open().runRouted(genSwitched, 0.3, async () => ({ value: "b", accountedUSD: 0.3 })), "b");
});

test("a settled routed call writes a receipt: payer, connection, native units, status", async () => {
  const { open } = setup({ subBudgetsUSD: { "lecture-stt": 2 } });
  await open().runRouted(lectureStt, 0.02, async () => ({
    value: "ok", accountedUSD: 0.011, native: { amount: 601, unit: "seconds" },
  }));
  const receipts = open().receipts(DAY);
  assert.equal(receipts.length, 1);
  const r = receipts[0]!;
  assert.equal(r.payer, "user");
  assert.equal(r.route, "lecture-stt");
  assert.equal(r.connectionId, "conn-openrouter");
  assert.equal(r.credentialVersion, 3);
  assert.equal(r.boundUSD, 0.02);
  assert.equal(r.accountedUSD, 0.011);
  assert.equal(r.nativeAmount, 601);
  assert.equal(r.nativeUnit, "seconds");
  assert.equal(r.status, "settled");
});

test("an unknown outcome keeps the full bound in total and route, receipt marked unknown", async () => {
  const { open } = setup({ subBudgetsUSD: { generation: 2 } });
  await assert.rejects(open().runRouted(gen, 1.5, async () => { throw new Error("network down"); }));
  assert.deepEqual(open().routeUsage(DAY), { generation: 1.5 });
  const r = open().receipts(DAY)[0]!;
  assert.equal(r.status, "unknown");
  assert.equal(r.accountedUSD, null);
  // The kept bound still counts against the partition: 1.5 + 0.6 > 2.
  await assert.rejects(open().runRouted(gen, 0.6, async () => ({ value: "x", accountedUSD: 0 })), budgetWait);
});

test("an unaccountable charge freezes the day and its route; the receipt stays unknown", async () => {
  const { open } = setup({ subBudgetsUSD: { generation: 2, "lecture-stt": 1 } });
  await assert.rejects(open().runRouted(gen, 0.5, async () => ({ value: "x", accountedUSD: Number.NaN })), budgetWait);
  assert.equal(open().receipts(DAY)[0]!.status, "unknown");
  await assert.rejects(open().runRouted(lectureStt, 0.1, async () => ({ value: "y", accountedUSD: 0 })), budgetWait);
});

test("an overrun records the actual charge, freezes the route for the day, and recovers next day", async () => {
  const { clock, open } = setup({ subBudgetsUSD: { generation: 2 } });
  await assert.rejects(open().runRouted(gen, 0.5, async () => ({ value: "x", accountedUSD: 1.5 })), budgetWait);
  const r = open().receipts(DAY)[0]!;
  assert.equal(r.status, "overrun");
  assert.equal(r.accountedUSD, 1.5);
  clock.day = "2026-11-30";
  assert.equal(await open().runRouted(gen, 0.5, async () => ({ value: "y", accountedUSD: 0.25 })), "y");
  assert.deepEqual(open().routeUsage("2026-11-30"), { generation: 0.25 });
});

test("a crashed routed reservation is recovered stale with its bound kept and receipt unknown", async () => {
  const { clock, open } = setup({ staleAfterMs: 60_000, subBudgetsUSD: { generation: 2 } });
  void open().runRouted(gen, 1.25, () => new Promise<never>(() => {}));
  clock.now += 61_000;
  assert.equal(await open().runRouted(gen, 0.75, async () => ({ value: "ok", accountedUSD: 0.75 })), "ok");
  const receipts = open().receipts(DAY);
  assert.equal(receipts[0]!.status, "unknown");
  assert.equal(receipts[1]!.status, "settled");
  assert.deepEqual(open().routeUsage(DAY), { generation: 2 });
});

test("unrouted run() keeps working and writes a route-less receipt", async () => {
  const { open } = setup();
  assert.equal(await open().run(0.5, async () => ({ value: "ok", accountedUSD: 0.25 })), "ok");
  const r = open().receipts(DAY)[0]!;
  assert.equal(r.route, null);
  assert.equal(r.payer, "user");
  assert.equal(r.status, "settled");
  assert.equal(r.accountedUSD, 0.25);
});
