import assert from "node:assert/strict";
import test from "node:test";
import type { ComputedClaim } from "../tools/tracker/src/claims.js";
import { classDistribution, evaluateOverrun, pertExpected, pertSigma } from "../tools/tracker/src/overrun.js";
import { DEFAULT_PARAMS } from "../tools/tracker/src/types.js";

const T0 = Date.parse("2026-11-30T00:00:00.000Z");

function claim(ageMinutes: number, lastProgressAt: string | null = null): ComputedClaim {
  return {
    unitId: "B",
    agentId: "agent:m",
    role: "primary",
    epoch: 1,
    source: "events",
    state: "Active",
    claimedAt: new Date(T0).toISOString(),
    ageMinutes,
    lastHeartbeatAt: null,
    lastProgressAt,
    heartbeatEvidence: "absent",
  };
}

const estimate = { optimistic: 1, mostLikely: 2, pessimistic: 3 }; // PERT mean 2h

test("PERT: expected value and sigma from the three-point estimate", () => {
  assert.equal(pertExpected(estimate), 2);
  assert.equal(pertExpected({ optimistic: 1, mostLikely: 2, pessimistic: 9 }), 3);
  assert.equal(pertSigma({ optimistic: 1, mostLikely: 2, pessimistic: 9 }), 8 / 6);
});

test("quantile governance: below 5 samples no p80 is published; 5-9 is provisional", () => {
  const few = classDistribution("dev", [1, 1, 1, 1].map((ratio) => ({ workClass: "dev", ratio })));
  assert.equal(few.p80, null);
  assert.equal(few.status, "insufficient");
  const six = classDistribution("dev", [1, 1, 1, 1, 1, 2].map((ratio) => ({ workClass: "dev", ratio })));
  assert.equal(six.p80, 1); // nearest-rank: ceil(0.8 * 6) = 5th of [1,1,1,1,1,2]
  assert.equal(six.status, "provisional");
});

test("precedence 1: an open external wait clears the signal even when help is also open", () => {
  const dist = classDistribution("dev", [1, 1, 1, 1, 1, 2].map((ratio) => ({ workClass: "dev", ratio })));
  const verdict = evaluateOverrun(
    { claim: claim(600), workClass: "dev", estimate, externalWaitOpen: true, manualHelpOpen: true, distribution: dist, nowMs: T0 + 600 * 60_000 },
    DEFAULT_PARAMS,
  );
  assert.equal(verdict.kind, "no_overrun_external_wait");
});

test("precedence 2: a manual help request opens unconditionally", () => {
  const dist = classDistribution("dev", []);
  const verdict = evaluateOverrun(
    { claim: claim(30), workClass: "dev", estimate, externalWaitOpen: false, manualHelpOpen: true, distribution: dist, nowMs: T0 + 30 * 60_000 },
    DEFAULT_PARAMS,
  );
  assert.equal(verdict.kind, "help_opened_manual");
});

test("precedence 3: elapsed beyond the class p80 with no recent progress opens help", () => {
  const dist = classDistribution("dev", [1, 1, 1, 1, 1, 2].map((ratio) => ({ workClass: "dev", ratio })));
  // 5h elapsed on a 2h PERT mean = ratio 2.5 > p80 1.0.
  const verdict = evaluateOverrun(
    { claim: claim(300), workClass: "dev", estimate, externalWaitOpen: false, manualHelpOpen: false, distribution: dist, nowMs: T0 + 300 * 60_000 },
    DEFAULT_PARAMS,
  );
  assert.equal(verdict.kind, "help_opened_overrun");
  if (verdict.kind === "help_opened_overrun") assert.equal(verdict.basis, "p80");
});

test("precedence 3b: recent progress inside the window suppresses the overrun signal", () => {
  const dist = classDistribution("dev", [1, 1, 1, 1, 1, 2].map((ratio) => ({ workClass: "dev", ratio })));
  const withProgress = claim(300, new Date(T0 + 290 * 60_000).toISOString());
  const verdict = evaluateOverrun(
    { claim: withProgress, workClass: "dev", estimate, externalWaitOpen: false, manualHelpOpen: false, distribution: dist, nowMs: T0 + 300 * 60_000 },
    DEFAULT_PARAMS,
  );
  assert.equal(verdict.kind, "no_overrun");
});

test("precedence 3c: with too few samples for a p80, the class mean x 1.5 threshold applies", () => {
  const dist = classDistribution("dev", [1, 1, 1].map((ratio) => ({ workClass: "dev", ratio })));
  assert.equal(dist.p80, null);
  const verdict = evaluateOverrun(
    { claim: claim(300), workClass: "dev", estimate, externalWaitOpen: false, manualHelpOpen: false, distribution: dist, nowMs: T0 + 300 * 60_000 },
    DEFAULT_PARAMS,
  );
  assert.equal(verdict.kind, "help_opened_overrun");
  if (verdict.kind === "help_opened_overrun") assert.equal(verdict.basis, "class_mean");
});

test("precedence 4: insufficient evidence abstains to PM review instead of guessing", () => {
  const dist = classDistribution("dev", [1, 1].map((ratio) => ({ workClass: "dev", ratio })));
  const verdict = evaluateOverrun(
    { claim: claim(300), workClass: "dev", estimate, externalWaitOpen: false, manualHelpOpen: false, distribution: dist, nowMs: T0 + 300 * 60_000 },
    DEFAULT_PARAMS,
  );
  assert.equal(verdict.kind, "estimate_insufficient");
  const noEstimate = evaluateOverrun(
    { claim: claim(300), workClass: "dev", estimate: null, externalWaitOpen: false, manualHelpOpen: false, distribution: dist, nowMs: T0 + 300 * 60_000 },
    DEFAULT_PARAMS,
  );
  assert.equal(noEstimate.kind, "estimate_insufficient");
});
