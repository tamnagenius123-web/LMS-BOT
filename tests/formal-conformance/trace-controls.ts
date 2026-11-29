import type { FormalBudgetTraceV1 } from "../../packages/contracts/src/formal-trace.js";

const call = { kind: "paid.call" as const, day: 2, attempt: 9, bound: "9007199254740993", actual: "1" };
const initial = { tenant: 4, user: 5, task: 6, day: 2, cap: "9007199254740994" };
export const exactTrace = { version: 1, unit: "NanoUSD", initial, events: [call] } satisfies FormalBudgetTraceV1;

export const invalidTraces = [
  { ...exactTrace, version: 2 }, { ...exactTrace, unit: "native-credit" },
  { ...exactTrace, events: [{ ...call, kind: "assume-paid" }] },
  { ...exactTrace, events: [{ ...call, unit: "USD" }] },
  ...["01", "0.1", "1e9", "-1", 2, null].map(bound => ({ ...exactTrace, events: [{ ...call, bound }] })),
  { ...exactTrace, events: [{ kind: call.kind, day: call.day, attempt: call.attempt, bound: call.bound }] },
  { ...exactTrace, events: [{ ...call, day: 1 }] },
  { ...exactTrace, initial: { ...initial, user: Number.MAX_SAFE_INTEGER + 1 } },
  { ...exactTrace, unit: "USD", events: [{ ...call, bound: "0.0000000001" }] },
];
