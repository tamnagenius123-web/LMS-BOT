// BK04.1: the usage report states the daily cap the counter actually enforces (the US$5 default or a writer's explicit
// cap) and whether today's paid calls stopped at it. Only the counter's own ledger is used; the paid call is a fake.
import assert from "node:assert/strict";
import test from "node:test";
import { parseStudentUsage } from "../packages/contracts/src/student-usage.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { DEFAULT_DAILY_CAP_USD, readPaidUsage, SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const owner = "app:" + "a".repeat(32);
const day = "2026-12-13";
const fake = (accountedUSD: number) => async () => ({ value: null, accountedUSD });

test("a ledger with no explicit cap reports the enforced US$5 default, before and after a paid call", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  assert.equal(DEFAULT_DAILY_CAP_USD, 5);
  assert.deepEqual(readPaidUsage(sql, owner, day),
    { day, metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} });
  await new SqlitePaidCounter(sql, owner, () => day).run(1, fake(0.5));
  const usage = readPaidUsage(sql, owner, day);
  assert.deepEqual(usage,
    { day, metered: true, spentUSD: 0.5, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} });
  assert.deepEqual(parseStudentUsage(usage), usage);
});

test("a writer's explicit cap is reported as explicit, and the next default admission reports the default again", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  await new SqlitePaidCounter(sql, owner, () => day, { capUSD: 0.93 }).run(0.2, fake(0.1));
  assert.deepEqual([readPaidUsage(sql, owner, day).capUSD, readPaidUsage(sql, owner, day).capSource], [0.93, "explicit"]);
  await new SqlitePaidCounter(sql, owner, () => day).run(0.2, fake(0.1));
  assert.deepEqual([readPaidUsage(sql, owner, day).capUSD, readPaidUsage(sql, owner, day).capSource], [5, "default"]);
});

test("a paid call refused at the daily cap is reported as capReached until the next Seoul day", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  let today = day;
  const meter = new SqlitePaidCounter(sql, owner, () => today);
  await meter.run(4.8, fake(4.6));
  assert.equal(readPaidUsage(sql, owner, day).capReached, false, "below the cap nothing has stopped");
  let dispatched = false;
  await assert.rejects(meter.run(0.5, async () => { dispatched = true; return { value: null, accountedUSD: 0.5 }; }),
    /daily model plus STT cap reached/);
  assert.equal(dispatched, false);
  const stopped = readPaidUsage(sql, owner, day);
  assert.deepEqual(stopped,
    { day, metered: true, spentUSD: 4.6, heldUSD: 0, capUSD: 5, capSource: "default", capReached: true, byRoute: {} });
  assert.deepEqual(parseStudentUsage(stopped), stopped);
  today = "2026-12-14";
  await meter.run(0.1, fake(0.1));
  assert.equal(readPaidUsage(sql, owner, today).capReached, false, "a new Seoul day reopens paid calls");
});

test("the contract carries the cap source and refuses a cap-reached or explicit reading with no ledger", () => {
  const base = { day, metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} };
  assert.deepEqual(parseStudentUsage(base), base);
  assert.equal(parseStudentUsage({ ...base, capUSD: null }), null);
  assert.equal(parseStudentUsage({ ...base, capSource: undefined }), null);
  assert.equal(parseStudentUsage({ ...base, capReached: true }), null);
  assert.equal(parseStudentUsage({ ...base, capSource: "explicit" }), null);
  assert.equal(parseStudentUsage({ ...base, capSource: "guessed", metered: true }), null);
});
