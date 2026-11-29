import assert from "node:assert/strict";
import { test } from "node:test";
import { observedNanoUSDBounds, parseFormalBudgetTrace } from "../packages/contracts/src/formal-trace.js";
import { exactTrace, invalidTraces } from "./formal-conformance/trace-controls.js";

test("formal budget trace preserves one NanoUSD above the JS safe-integer boundary", () => {
  const trace = parseFormalBudgetTrace(JSON.parse(JSON.stringify(exactTrace)));
  assert.equal(trace.initial.cap, 9007199254740994n);
  assert.equal(trace.events[0]?.bound, 9007199254740993n);
  assert.equal(trace.events[0]?.actual, 1n);
});

test("formal budget trace rejects unknown events, versions, mixed units and lossy conversions", () => {
  for (const bad of invalidTraces) assert.throws(() => parseFormalBudgetTrace(bad));
});

test("USD decimal input normalizes to integer NanoUSD before comparison", () => {
  const call = { kind: "paid.call", day: 2, attempt: 1, bound: "0.000000003", actual: "0.000000001" };
  const wire = { ...exactTrace, unit: "USD", initial: { ...exactTrace.initial, cap: "9007199.254740993" }, events: [call] };
  const parsed = parseFormalBudgetTrace(wire);
  assert.equal(parsed.initial.cap, 9007199254740993n);
  assert.equal(parsed.events[0]?.bound, 3n);
  assert.equal(parsed.events[0]?.actual, 1n);
  assert.throws(() => parseFormalBudgetTrace({ ...wire, events: [{ ...call, bound: "0.0000000001" }] }));
});

test("observed binary64 USD has conservative whole NanoUSD bounds at the SQLite boundary", () => {
  assert.deepEqual(observedNanoUSDBounds(0.1), { floor: 100000000n, ceiling: 100000001n });
  assert.deepEqual(observedNanoUSDBounds(0.3), { floor: 299999999n, ceiling: 300000000n });
  assert.deepEqual(observedNanoUSDBounds(0.1 + 0.2), { floor: 300000000n, ceiling: 300000001n });
  assert.deepEqual(observedNanoUSDBounds(0.125), { floor: 125000000n, ceiling: 125000000n });
  const large = (2n ** 60n) * 1000000000n;
  assert.deepEqual(observedNanoUSDBounds(2 ** 60), { floor: large, ceiling: large });
  assert.deepEqual(observedNanoUSDBounds(Number.MIN_VALUE), { floor: 0n, ceiling: 1n });
  assert.deepEqual(observedNanoUSDBounds(-0), { floor: 0n, ceiling: 0n });
  for (const value of [-1, NaN, Infinity]) assert.throws(() => observedNanoUSDBounds(value));
});
