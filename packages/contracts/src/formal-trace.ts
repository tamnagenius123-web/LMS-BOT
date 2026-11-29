import { z } from "zod";

// Serialized natural numbers used for model IDs/days are exact in both JSON readers.
// Money has its own representation because valid NanoUSD values can exceed 2^53.
const id = z.number().int().nonnegative();
const trace = z.strictObject({
  version: z.literal(1),
  unit: z.enum(["NanoUSD", "USD"]),
  initial: z.strictObject({ tenant: id, user: id, task: id, day: id, cap: z.string() }),
  events: z.array(z.strictObject({
    kind: z.literal("paid.call"), day: id, attempt: id, bound: z.string(), actual: z.string().nullable(),
  })),
});

export type FormalBudgetTraceV1 = z.input<typeof trace>;

/** Abstraction of sequential billing observations. A null actual keeps the bound outstanding. */
export function parseFormalBudgetTrace(raw: unknown) {
  const parsed = trace.parse(raw);
  function toNanoUSD(amount: string): bigint {
    const digits = /^(0|[1-9][0-9]*)(?:\.([0-9]{1,9}))?$/.exec(amount);
    if (!digits || (parsed.unit === "NanoUSD" && digits[2] !== undefined))
      throw new RangeError("inexact or invalid formal trace amount");
    if (parsed.unit === "NanoUSD") return BigInt(amount);
    return BigInt(digits[1]!) * 1000000000n + BigInt((digits[2] ?? "").padEnd(9, "0"));
  }
  let day = parsed.initial.day;
  const events = parsed.events.map(event => {
    if (event.day < day) throw new RangeError("formal trace day moved backwards");
    day = event.day;
    return { ...event, bound: toNanoUSD(event.bound), actual: event.actual === null ? null : toNanoUSD(event.actual) };
  });
  const initial = { ...parsed.initial, cap: toNanoUSD(parsed.initial.cap) };
  return { version: parsed.version, unit: "NanoUSD" as const, initial, events };
}

export type FormalBudgetTrace = ReturnType<typeof parseFormalBudgetTrace>;

/** Exact boundaries of a binary64 USD observation, expressed in whole NanoUSD. */
export function observedNanoUSDBounds(usd: number): { floor: bigint; ceiling: bigint } {
  if (!Number.isFinite(usd) || usd < 0) throw new RangeError("expected finite nonnegative USD");
  if (usd === 0) return { floor: 0n, ceiling: 0n };
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, usd);
  const bits = view.getBigUint64(0);
  // Normal values have an implicit leading 1. Subnormal values use the
  // smallest normal exponent and omit that leading bit.
  const exponent = Number(bits >> 52n);
  const fraction = bits & ((1n << 52n) - 1n);
  const significand = exponent === 0 ? fraction : (1n << 52n) + fraction;
  const power = (exponent === 0 ? 1 : exponent) - 1023 - 52;
  const scaled = significand * 1000000000n;
  if (power >= 0) {
    const exact = scaled << BigInt(power);
    return { floor: exact, ceiling: exact };
  }
  const denominator = 1n << BigInt(-power);
  return { floor: scaled / denominator, ceiling: (scaled + denominator - 1n) / denominator };
}
