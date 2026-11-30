import assert from "node:assert/strict";
import test from "node:test";
import type { DecisionPort, Metered, PaidMeter } from "../packages/contracts/src/model.js";
import { consultDecider } from "../tools/tracker/src/decider.js";
import type { ResidualPacket } from "../tools/tracker/src/decider.js";

const packet: ResidualPacket = {
  residualClass: "collaborator_ranking",
  question: "Which collaborator should be offered the split branch first?",
  candidates: [
    { id: "a", label: "Agent A" },
    { id: "b", label: "Agent B" },
  ],
  snapshotHash: "hash-1",
};

function fakeMeter(bounds: number[]): PaidMeter {
  return {
    async run<T>(boundUSD: number, call: () => Promise<Metered<T>>): Promise<T> {
      bounds.push(boundUSD);
      const metered = await call();
      return metered.value;
    },
  };
}

const goodPort: DecisionPort = {
  choose: async () => ({
    choiceId: "b",
    rationale: "lower load",
    receipt: { providerRequestId: "req-1", inputTokens: 10, outputTokens: 0, accountedUSD: 0.004, accounting: "conservative-upper-bound" },
  }),
};

test("no port wired: NOT_RUN receipt, deterministic core unaffected", async () => {
  const result = await consultDecider(packet, { port: null, meter: null, monthToDateUSD: null, currentSnapshotHash: "hash-1" });
  assert.equal(result.status, "not_run");
  if (result.status === "not_run") assert.equal(result.reason, "decider_unconfigured");
});

test("a packet for a different snapshot abstains as stale before any call", async () => {
  const result = await consultDecider(packet, { port: goodPort, meter: fakeMeter([]), monthToDateUSD: 0, currentSnapshotHash: "hash-2" });
  assert.equal(result.status, "abstained");
  if (result.status === "abstained") assert.equal(result.reason, "STALE_SNAPSHOT");
});

test("D4: when the monthly sub-cap cannot be verified the Decider stays disabled", async () => {
  const noMeter = await consultDecider(packet, { port: goodPort, meter: null, monthToDateUSD: 0, currentSnapshotHash: "hash-1" });
  assert.equal(noMeter.status, "not_run");
  if (noMeter.status === "not_run") assert.equal(noMeter.reason, "cap_unverifiable");
  const noFigure = await consultDecider(packet, { port: goodPort, meter: fakeMeter([]), monthToDateUSD: null, currentSnapshotHash: "hash-1" });
  assert.equal(noFigure.status, "not_run");
  if (noFigure.status === "not_run") assert.equal(noFigure.reason, "cap_unverifiable");
});

test("D4: an exhausted US$1/month sub-cap abstains without calling", async () => {
  const bounds: number[] = [];
  const result = await consultDecider(packet, { port: goodPort, meter: fakeMeter(bounds), monthToDateUSD: 1, currentSnapshotHash: "hash-1" });
  assert.equal(result.status, "abstained");
  if (result.status === "abstained") assert.equal(result.reason, "DECIDER_BUDGET_EXHAUSTED");
  assert.deepEqual(bounds, []);
});

test("happy path: the call is metered at the remaining sub-cap and advised from the receipt", async () => {
  const bounds: number[] = [];
  const result = await consultDecider(packet, { port: goodPort, meter: fakeMeter(bounds), monthToDateUSD: 0.25, currentSnapshotHash: "hash-1" });
  assert.deepEqual(bounds, [0.75]);
  assert.equal(result.status, "advised");
  if (result.status === "advised") {
    assert.equal(result.choiceId, "b");
    assert.equal(result.model, "perplexity/pplx-decider-v1.3");
    assert.equal(result.accountedUSD, 0.004);
    assert.equal(result.receipt, "req-1");
  }
});

test("a choice outside the candidate allowlist fails closed through the facade", async () => {
  const roguePort: DecisionPort = {
    choose: async () => ({
      choiceId: "zzz",
      rationale: "invented",
      receipt: { providerRequestId: "req-2", inputTokens: 1, outputTokens: 0, accountedUSD: 0.001, accounting: "conservative-upper-bound" },
    }),
  };
  const result = await consultDecider(packet, { port: roguePort, meter: fakeMeter([]), monthToDateUSD: 0, currentSnapshotHash: "hash-1" });
  assert.equal(result.status, "abstained");
  if (result.status === "abstained") assert.equal(result.reason, "invalid_choice");
});
