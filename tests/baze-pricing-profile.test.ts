import assert from "node:assert/strict";
import test from "node:test";
import {
  BazeProfileError, buildBazeAccountPricingProfile, sampleBazeModelCards,
  validateBazeBillingReceipt,
} from "../packages/providers/src/baze-pricing.js";

// BK09.2: BAZE versioned account pricing profile. Fixtures only. The
// profile records daily FX, conversion and fee observations next to the
// BK09.1 model-card sample and validates actual billing receipts
// against those recorded fields. The exact arithmetic order for
// applying credit_conversion_rate / payment_fee_rate is an open blank
// (ASTRA_ROUND3_DELTA §5.2, ROUND3_SUPPLEMENT §4): nothing here
// recomputes a settlement, and the gateway-reported deducted_credit
// stays authoritative. The rejected workshop formula appears nowhere.
const catalog = {
  object: "list",
  data: [
    { id: "fixture-model-b", object: "model", pricing: { currency: "USD", per_tokens: 1_000_000, input: 2, output: 10 } },
    { id: "fixture-model-a", object: "model", pricing: { currency: "USD", per_tokens: 1_000_000, input: 0, output: 0 } },
    { id: "fixture-model-unpriced", object: "model" },
  ],
};
const AT = "2026-11-29T23:40:00+09:00";
const snapshot = sampleBazeModelCards(catalog, AT);

const observation = {
  fxRate: 1470.5, fxObservedAt: "2026-11-29T09:00:00+09:00",
  creditConversionRate: 1, paymentFeeRate: 0,
  sourceRevision: "fixture-pricing-doc-rev-1", observedAt: AT,
};

function build(modelId = "fixture-model-b", profileVersion = 1) {
  return buildBazeAccountPricingProfile({
    profileId: "fixture-profile-1", profileVersion, accountPseudonym: "fixture-account",
    snapshot, modelId, observation,
  });
}

// A receipt whose every recorded field agrees with the profile built
// above. deductedCredit is deliberately NOT derivable from the other
// fields by any formula in this repo: field agreement is what is
// validated, never a locally recomputed settlement.
const receipt = {
  modelId: "fixture-model-b", costUsd: 0.0123, exchangeRate: 1470.5,
  creditConversionRate: 1, paymentFeeRate: 0, deductedCredit: 18.0871,
  billedAt: "2026-11-29T23:41:00+09:00",
};

test("profile binds the snapshot sample verbatim and pins the measured-rule constants", () => {
  const profile = build();
  assert.equal(profile.profileId, "fixture-profile-1");
  assert.equal(profile.profileVersion, 1);
  assert.equal(profile.accountPseudonym, "fixture-account");
  assert.equal(profile.modelCatalogRevision, snapshot.catalogRevision);
  assert.equal(profile.modelId, "fixture-model-b");
  assert.equal(profile.inputPriceUsdPerMillion, 2);
  assert.equal(profile.outputPriceUsdPerMillion, 10);
  assert.equal(profile.fxRate, 1470.5);
  assert.equal(profile.fxObservedAt, observation.fxObservedAt);
  assert.equal(profile.creditConversionRate, 1);
  assert.equal(profile.paymentFeeRate, 0);
  assert.equal(profile.deductionPrecision, 4);
  assert.equal(profile.minimumCharge, 0);
  assert.deepEqual(profile.rateLimit, { requests: 120, windowSeconds: 60 });
  assert.equal(profile.settlementField, "deducted_credit");
  assert.equal(profile.sourceRevision, "fixture-pricing-doc-rev-1");
  assert.equal(profile.observedAt, AT);
  // No locally computed settlement expectation is carried anywhere.
  assert.equal("expectedDeductedCredit" in profile, false);
});

test("profile versions are monotonic positive integers supplied by the caller", () => {
  assert.equal(build("fixture-model-b", 7).profileVersion, 7);
  for (const bad of [0, -1, 1.5, Number.NaN]) {
    assert.throws(() => build("fixture-model-b", bad),
      (e: unknown) => e instanceof BazeProfileError && e.code === "profile_shape");
  }
});

test("builder refuses unknown or unpriced models and unusable observations", () => {
  for (const modelId of ["fixture-model-absent", "fixture-model-unpriced"]) {
    assert.throws(() => build(modelId),
      (e: unknown) => e instanceof BazeProfileError && e.code === "profile_model");
  }
  const badObservations = [
    { ...observation, fxRate: 0 },
    { ...observation, fxRate: -3 },
    { ...observation, creditConversionRate: 0 },
    { ...observation, paymentFeeRate: -0.1 },
    { ...observation, sourceRevision: "" },
  ];
  for (const bad of badObservations) {
    assert.throws(() => buildBazeAccountPricingProfile({
      profileId: "fixture-profile-1", profileVersion: 1, accountPseudonym: "fixture-account",
      snapshot, modelId: "fixture-model-b", observation: bad,
    }), (e: unknown) => e instanceof BazeProfileError && e.code === "profile_shape");
  }
});

test("a receipt agreeing with every recorded profile field validates consistent", () => {
  const result = validateBazeBillingReceipt(build(), receipt);
  assert.equal(result.consistent, true);
  assert.deepEqual(result.findings, []);
  assert.equal(result.profileId, "fixture-profile-1");
  assert.equal(result.profileVersion, 1);
  assert.equal(result.modelId, "fixture-model-b");
  // Validation reports agreement only; it never invents an expected charge.
  assert.equal("expectedDeductedCredit" in result, false);
});

test("field disagreements are reported per field, not collapsed into one failure", () => {
  const result = validateBazeBillingReceipt(build(), {
    ...receipt, modelId: "fixture-model-a", exchangeRate: 1400,
    creditConversionRate: 0.9, paymentFeeRate: 0.03,
  });
  assert.equal(result.consistent, false);
  assert.deepEqual(result.findings.map(f => f.code), [
    "model_mismatch", "fx_mismatch", "conversion_rate_mismatch", "fee_rate_mismatch",
  ]);
});

test("deducted_credit beyond 4 decimal places and negative amounts are findings", () => {
  const precise = validateBazeBillingReceipt(build(), { ...receipt, deductedCredit: 1.23456 });
  assert.deepEqual(precise.findings.map(f => f.code), ["deduction_precision_exceeded"]);
  const exact = validateBazeBillingReceipt(build(), { ...receipt, deductedCredit: 1.2345 });
  assert.equal(exact.consistent, true);
  const negative = validateBazeBillingReceipt(build(), { ...receipt, deductedCredit: -1 });
  assert.deepEqual(negative.findings.map(f => f.code), ["negative_amount"]);
});

test("a free model deducts zero: a positive deduction on a zero-cost receipt is a finding", () => {
  const freeProfile = build("fixture-model-a");
  const ok = validateBazeBillingReceipt(freeProfile, {
    ...receipt, modelId: "fixture-model-a", costUsd: 0, deductedCredit: 0,
  });
  assert.equal(ok.consistent, true);
  const charged = validateBazeBillingReceipt(freeProfile, {
    ...receipt, modelId: "fixture-model-a", costUsd: 0, deductedCredit: 0.5,
  });
  assert.deepEqual(charged.findings.map(f => f.code), ["free_model_charged"]);
});

test("malformed receipts are refused as a whole, never partially validated", () => {
  const badReceipts: unknown[] = [
    null, {}, { ...receipt, costUsd: "0.0123" }, { ...receipt, deductedCredit: undefined },
    { ...receipt, modelId: "" }, { ...receipt, exchangeRate: Number.POSITIVE_INFINITY },
  ];
  for (const bad of badReceipts) {
    assert.throws(() => validateBazeBillingReceipt(build(), bad),
      (e: unknown) => e instanceof BazeProfileError && e.code === "receipt_shape");
  }
});
