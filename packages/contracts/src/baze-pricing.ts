// BAZE model-card pricing snapshot contract (BK09.1).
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
// Pinned catalog revision (BK09.2): a profile's
// `modelCatalogRevision` must name the pinned revision unless a
// re-pin row supersedes it. The pin is
// d7defae3f674ec55f4e10bef3baeddce1c0f7a935efd7ff574153120db6f2286
// — the 2026-11-30 full re-measurement (per-model detail records
// for all 145 ids; sha256 of the sampler's canonical JSON over
// the records sorted by model id; 85 models carry a pricing
// block, 69 carry complete USD input+output cards, 60 carry
// none). It supersedes the list-response revisions b6e62d9b… and
// ef0641d8…. Re-pin cadence: re-measure monthly, and immediately
// whenever a routing decision depends on exact catalog
// membership; a re-pin updates this note and BK10's
// BAZE_CATALOG_REVISION (packages/contracts/src/model-routing.ts)
// together in one PR with a decisions.tsv row.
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

// The settlement rule for an account whose chat-completions responses
// carry NO billing block. The gateway's pricing page states that only
// accounts with a registered credit unit price receive one; the owner's
// SSU account has none. Measured live on 2026-12-13 (BK11,
// docs/design/BAZE_BK11_LIVE_EVIDENCE.md): every call's /credits/ delta
// equalled round4(creditsPerUsd x card USD) + maskingCreditsPerCall,
// with usage.completion_tokens (reasoning tokens included) billed at
// the card output price and prompt_tokens at the card input price. The
// masking charge is a per-call account-level fee (usage row
// "mindlogic-masking"), independent of tokens. This rule is a measured
// account fact, not the rejected workshop formula applied universally:
// it binds only where a deployment pins it, and a billing block, when
// present, still wins.
export interface BazeUnbilledSettlementRule {
  creditsPerUsd: number;
  maskingCreditsPerCall: number;
  measuredAt: string;
  evidence: string;
}

export const BAZE_SSU_UNBILLED_RULE: BazeUnbilledSettlementRule = {
  creditsPerUsd: 1000,
  maskingCreditsPerCall: 5,
  measuredAt: "2026-12-13",
  evidence: "docs/design/BAZE_BK11_LIVE_EVIDENCE.md",
};
