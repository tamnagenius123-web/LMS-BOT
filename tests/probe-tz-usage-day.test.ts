import assert from "node:assert/strict";
import test from "node:test";
import { bindUsageDay } from "../apps/web/src/live/source.js";

// Probe (not for merge): U75 re-reads usage just after 00:00 KST. On a device clock 7 minutes fast, does that read land
// after the server's (real) Seoul midnight, so the card shows the new day's usage?
test("probe: a clock 7 minutes fast re-reads usage before the real Seoul midnight, then not again for a day", () => {
  const SKEW = 7 * 60_000;
  const realNow = Date.parse("2026-09-15T23:50:00+09:00"), midnight = Date.parse("2026-09-16T00:00:00+09:00");
  let real = realNow;
  const waits: number[] = [];
  let fire: (() => void) | null = null;
  const win = { setTimeout: ((fn: () => void, ms: number) => { waits.push(ms); fire = fn; return 1; }) as unknown as Window["setTimeout"], clearTimeout: () => {} };
  const reads: number[] = [];
  bindUsageDay(win, { refreshUsage: async () => { reads.push(real); } }, () => real + SKEW);
  real += waits[0]!; fire!();
  assert.ok(reads[0]! >= midnight, `the usage re-read happens at real ${new Date(reads[0]!).toISOString()}, before Seoul midnight ${new Date(midnight).toISOString()}; the next one is ${Math.round(waits[1]! / 3_600_000)} h later`);
});
