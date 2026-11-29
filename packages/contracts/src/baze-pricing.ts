// BAZE model-card pricing snapshot contract (BK09.1).
// Design source: ASTRA_ROUND3_DELTA §§5.2–5.3 (memo labels "BK05.1/BK05.2",
// registered as BK09.1/BK09.2 per ROUND3_SUPPLEMENT §4) over the measured
// rule in BAZE_GATEWAY_EVIDENCE.md: model-card prices come from
// GET /v1/gateway/models/, the base is the provider's USD list price,
// conversion uses a daily-updated FX rate, deduction is to 4 decimal
// places with no minimum charge, and the gateway-reported
// `deducted_credit` stays authoritative for settlement.
//
// This contract is the SAMPLING side only: verbatim model-card samples
// plus the catalog revision they were taken from. The versioned account
// pricing profile (BK09.2) consumes these snapshots; nothing here
// converts currency, applies conversion/fee rates, or claims local
// settlement equivalence — and the rejected workshop formula
// (5 credits base + USD×1000 per 1M tokens) appears nowhere.

// One sampled model card. Prices are the card's own USD list prices per
// `perTokens` tokens, preserved verbatim. A card without a usable USD
// price block is still sampled, with `priced: false` and null prices —
// an unpriced card is evidence, not an error. A zero price is a priced
// free model, distinct from a missing price.
export interface BazeModelCardSample {
  modelId: string;
  priced: boolean;
  currency: string | null;
  perTokens: number | null;
  inputPriceUsdPerMillion: number | null;
  outputPriceUsdPerMillion: number | null;
}

// The measured-rule constants a BK09.2 profile is built from, recorded
// on every snapshot so a profile never silently outlives the rule it
// sampled under.
export interface BazeMeasuredRule {
  priceBasis: "usd-list-price";
  fxConversion: "daily-updated";
  deductionPrecisionDecimals: 4;
  minimumCharge: 0;
  rateLimitRequests: 120;
  rateLimitWindowSeconds: 60;
}

export const BAZE_MEASURED_RULE: BazeMeasuredRule = {
  priceBasis: "usd-list-price",
  fxConversion: "daily-updated",
  deductionPrecisionDecimals: 4,
  minimumCharge: 0,
  rateLimitRequests: 120,
  rateLimitWindowSeconds: 60,
};

// One versioned sampling of the whole catalog. `catalogRevision` is the
// sha256 of the canonical catalog response: identical catalog content
// yields the identical revision regardless of key order, and any price
// change yields a new revision. Samples are sorted by model id so two
// snapshots of the same catalog diff cleanly.
export interface BazePricingSnapshot {
  source: "GET /v1/gateway/models/";
  catalogRevision: string;
  sampledAt: string;
  sampleCount: number;
  pricedCount: number;
  samples: BazeModelCardSample[];
  measuredRule: BazeMeasuredRule;
}

// The versioned account pricing profile (BK09.2; ASTRA_ROUND3_DELTA
// §5.2, memo label "BK05.2"). One profile binds ONE priced model-card
// sample from a BK09.1 snapshot to the account's observed daily FX,
// conversion and fee fields, under a monotonic `profileVersion`: a new
// day's FX observation is a new version, never an in-place edit. The
// profile RECORDS the gateway's billing fields; it does not apply them.
// The exact unit/rounding order for creditConversionRate and
// paymentFeeRate is an open arithmetic blank (§5.2), so no local
// settlement equivalence is claimed and `settlementField` names the
// gateway-reported value that stays authoritative: `deducted_credit`.
export interface BazeAccountPricingProfile {
  profileId: string;
  profileVersion: number;
  accountPseudonym: string;
  modelCatalogRevision: string;
  modelId: string;
  inputPriceUsdPerMillion: number;
  outputPriceUsdPerMillion: number;
  fxRate: number;
  fxObservedAt: string;
  creditConversionRate: number;
  paymentFeeRate: number;
  deductionPrecision: 4;
  minimumCharge: 0;
  rateLimit: { requests: 120; windowSeconds: 60 };
  settlementField: "deducted_credit";
  sourceRevision: string;
  observedAt: string;
}

// One actual gateway billing block, normalized field-for-field from the
// billing fields the gateway reports (BAZE_GATEWAY_EVIDENCE.md:
// cost_usd, exchange_rate, credit_conversion_rate, payment_fee_rate,
// deducted_credit), plus the model it billed and when.
export interface BazeBillingReceipt {
  modelId: string;
  costUsd: number;
  exchangeRate: number;
  creditConversionRate: number;
  paymentFeeRate: number;
  deductedCredit: number;
  billedAt: string;
}

// Receipt validation is field agreement against the profile's recorded
// snapshots — never a recomputed settlement (see the blank above).
// Each disagreement is its own finding so a stale FX snapshot is
// distinguishable from a fee change.
export type BazeReceiptFindingCode =
  | "model_mismatch"
  | "fx_mismatch"
  | "conversion_rate_mismatch"
  | "fee_rate_mismatch"
  | "deduction_precision_exceeded"
  | "negative_amount"
  | "free_model_charged";

export interface BazeReceiptFinding {
  code: BazeReceiptFindingCode;
  detail: string;
}

export interface BazeReceiptValidation {
  profileId: string;
  profileVersion: number;
  modelId: string;
  consistent: boolean;
  findings: BazeReceiptFinding[];
}
