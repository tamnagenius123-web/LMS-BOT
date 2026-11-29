import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFormalBudgetTrace } from "../packages/contracts/src/formal-trace.js";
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
