import { createHash } from "node:crypto";
import {
  BAZE_MEASURED_RULE,
  type BazeAccountPricingProfile, type BazeBillingReceipt,
  type BazeModelCardSample, type BazePricingSnapshot,
  type BazeReceiptFinding, type BazeReceiptValidation,
} from "../../contracts/src/baze-pricing.js";

// BAZE model-card pricing sampler (unit BK09.1). Samples the gateway's
// model catalog into a versioned BazePricingSnapshot: every card's USD
// list prices preserved verbatim, the catalog revision captured as the
// sha256 of the canonical response. The sampler applies NO conversion
// formula — FX/conversion/fee application is BK09.2's profile scope,
// and the gateway-reported `deducted_credit` stays authoritative for
// settlement (ROUND3_SUPPLEMENT §4). A malformed catalog is refused as
// a whole: a partial sample would silently misprice every later profile.

export const BAZE_CATALOG_URL = "https://factchat-cloud.mindlogic.ai/v1/gateway/models/";

export type BazePricingErrorCode = "catalog_shape" | "catalog_http";

export class BazePricingError extends Error {
  constructor(public readonly code: BazePricingErrorCode, message: string) {
    super(message);
  }
}

// Canonical JSON: object keys sorted recursively, so the revision names
// catalog content, not serialization order.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function catalogRevisionOf(catalog: unknown): string {
  return createHash("sha256").update(canonical(catalog)).digest("hex");
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function priceOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

function sampleCard(entry: unknown): BazeModelCardSample {
  if (!isRecord(entry) || typeof entry.id !== "string" || entry.id === "")
    throw new BazePricingError("catalog_shape", "catalog entry without a model id; refusing a partial sample");
  const base: BazeModelCardSample = {
    modelId: entry.id, priced: false, currency: null, perTokens: null,
    inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
  };
  if (entry.pricing === undefined || entry.pricing === null) return base;
  if (!isRecord(entry.pricing))
    throw new BazePricingError("catalog_shape", `model ${entry.id} carries a non-object pricing block`);
  const currency = typeof entry.pricing.currency === "string" ? entry.pricing.currency : null;
  const perTokens = typeof entry.pricing.per_tokens === "number" ? entry.pricing.per_tokens : null;
  const input = priceOrNull(entry.pricing.input);
  const output = priceOrNull(entry.pricing.output);
  // Only a USD price per 1M tokens is a usable USD-per-million sample;
  // anything else stays recorded as an unpriced card rather than being
  // rescaled by an invented formula.
  if (currency !== "USD" || perTokens !== 1_000_000 || input === null || output === null)
    return { ...base, currency, perTokens };
  return {
    modelId: entry.id, priced: true, currency, perTokens,
    inputPriceUsdPerMillion: input, outputPriceUsdPerMillion: output,
  };
}

export function sampleBazeModelCards(catalog: unknown, sampledAt: string): BazePricingSnapshot {
  if (!isRecord(catalog) || !Array.isArray(catalog.data))
    throw new BazePricingError("catalog_shape", "catalog response has no data array; refusing a partial sample");
  const samples = catalog.data.map(sampleCard)
    .sort((a, b) => (a.modelId < b.modelId ? -1 : a.modelId > b.modelId ? 1 : 0));
  for (let i = 1; i < samples.length; i++)
    if (samples[i]!.modelId === samples[i - 1]!.modelId)
      throw new BazePricingError("catalog_shape", `duplicate model id ${samples[i]!.modelId} in catalog`);
  return {
    source: "GET /v1/gateway/models/",
    catalogRevision: catalogRevisionOf(catalog),
    sampledAt,
    sampleCount: samples.length,
    pricedCount: samples.filter(s => s.priced).length,
    samples,
    measuredRule: BAZE_MEASURED_RULE,
  };
}

// One read of the documented catalog endpoint. The secret is used only
// as the Authorization header and never appears in errors or output.
export async function fetchBazePricingSnapshot(
  http: typeof fetch, secret: string, sampledAt: string,
): Promise<BazePricingSnapshot> {
  let response: { status: number; json(): Promise<unknown> };
  try {
    response = await http(BAZE_CATALOG_URL, { headers: { authorization: `Bearer ${secret}` } });
  } catch {
    throw new BazePricingError("catalog_http", "BAZE catalog request could not be completed (transport failure)");
  }
  if (response.status < 200 || response.status >= 300)
    throw new BazePricingError("catalog_http", `BAZE catalog returned HTTP ${response.status}`);
  let body: unknown;
  try { body = await response.json(); } catch {
    throw new BazePricingError("catalog_shape", "BAZE catalog response was not readable JSON");
  }
  return sampleBazeModelCards(body, sampledAt);
}

// ---------------------------------------------------------------------------
// BK09.2 — versioned account pricing profile (ASTRA_ROUND3_DELTA §5.2).
// The builder binds one priced sample from a BK09.1 snapshot to the
// account's observed daily FX / conversion / fee fields. It RECORDS
// those fields; it never applies them. The exact unit/rounding order
// for applying credit_conversion_rate and payment_fee_rate is an open
// arithmetic blank (§5.2, ROUND3_SUPPLEMENT §4), so nothing here
// computes an expected charge: the gateway-reported `deducted_credit`
// stays authoritative, and receipt validation below checks field
// agreement only.

export type BazeProfileErrorCode = "profile_shape" | "profile_model" | "receipt_shape";

export class BazeProfileError extends Error {
  constructor(public readonly code: BazeProfileErrorCode, message: string) {
    super(message);
  }
}

// The account-side observations a profile version is built from: the
// daily USD→KRW rate as observed, the gateway-provided conversion and
// fee fields, and the pricing-document revision they were read under.
export interface BazeProfileObservation {
  fxRate: number;
  fxObservedAt: string;
  creditConversionRate: number;
  paymentFeeRate: number;
  sourceRevision: string;
  observedAt: string;
}

function positiveFinite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}

function nonNegativeFinite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

function nonEmpty(v: unknown): v is string {
  return typeof v === "string" && v !== "";
}

export function buildBazeAccountPricingProfile(input: {
  profileId: string;
  profileVersion: number;
  accountPseudonym: string;
  snapshot: BazePricingSnapshot;
  modelId: string;
  observation: BazeProfileObservation;
}): BazeAccountPricingProfile {
  const { profileId, profileVersion, accountPseudonym, snapshot, modelId, observation } = input;
  if (!nonEmpty(profileId) || !nonEmpty(accountPseudonym))
    throw new BazeProfileError("profile_shape", "profile id and account pseudonym must be non-empty");
  if (!Number.isInteger(profileVersion) || profileVersion < 1)
    throw new BazeProfileError("profile_shape", "profile version must be a positive integer");
  const sample = snapshot.samples.find(s => s.modelId === modelId);
  if (!sample)
    throw new BazeProfileError("profile_model", `model ${modelId} is absent from snapshot ${snapshot.catalogRevision}`);
  if (!sample.priced || sample.inputPriceUsdPerMillion === null || sample.outputPriceUsdPerMillion === null)
    throw new BazeProfileError("profile_model", `model ${modelId} carries no USD price in snapshot ${snapshot.catalogRevision}`);
  if (!positiveFinite(observation.fxRate) || !positiveFinite(observation.creditConversionRate)
    || !nonNegativeFinite(observation.paymentFeeRate))
    throw new BazeProfileError("profile_shape", "fx and conversion rates must be positive; the fee rate must be non-negative");
  if (!nonEmpty(observation.fxObservedAt) || !nonEmpty(observation.observedAt) || !nonEmpty(observation.sourceRevision))
    throw new BazeProfileError("profile_shape", "observation timestamps and source revision must be non-empty");
  const rule = snapshot.measuredRule;
  return {
    profileId, profileVersion, accountPseudonym,
    modelCatalogRevision: snapshot.catalogRevision,
    modelId,
    inputPriceUsdPerMillion: sample.inputPriceUsdPerMillion,
    outputPriceUsdPerMillion: sample.outputPriceUsdPerMillion,
    fxRate: observation.fxRate,
    fxObservedAt: observation.fxObservedAt,
    creditConversionRate: observation.creditConversionRate,
    paymentFeeRate: observation.paymentFeeRate,
    deductionPrecision: rule.deductionPrecisionDecimals,
    minimumCharge: rule.minimumCharge,
    rateLimit: { requests: rule.rateLimitRequests, windowSeconds: rule.rateLimitWindowSeconds },
    settlementField: "deducted_credit",
    sourceRevision: observation.sourceRevision,
    observedAt: observation.observedAt,
  };
}

function parseReceipt(receipt: unknown): BazeBillingReceipt {
  if (!isRecord(receipt) || !nonEmpty(receipt.modelId) || !nonEmpty(receipt.billedAt))
    throw new BazeProfileError("receipt_shape", "billing receipt lacks a model id or billing time");
  const numeric = ["costUsd", "exchangeRate", "creditConversionRate", "paymentFeeRate", "deductedCredit"] as const;
  for (const field of numeric)
    if (typeof receipt[field] !== "number" || !Number.isFinite(receipt[field]))
      throw new BazeProfileError("receipt_shape", `billing receipt field ${field} is not a finite number`);
  return receipt as unknown as BazeBillingReceipt;
}

// Validates one actual billing receipt against the profile it should
// have been billed under: every recorded gateway field must agree with
// the profile's snapshot of that field. This deliberately does NOT
// recompute deducted_credit from cost_usd and the rates — the
// arithmetic blank (§5.2) means the gateway's reported value is the
// only authoritative settlement, and a local formula would be invented.
export function validateBazeBillingReceipt(
  profile: BazeAccountPricingProfile, receipt: unknown,
): BazeReceiptValidation {
  const parsed = parseReceipt(receipt);
  const findings: BazeReceiptFinding[] = [];
  if (parsed.modelId !== profile.modelId)
    findings.push({ code: "model_mismatch", detail: `receipt bills ${parsed.modelId}, profile covers ${profile.modelId}` });
  if (parsed.exchangeRate !== profile.fxRate)
    findings.push({ code: "fx_mismatch", detail: `receipt exchange_rate ${parsed.exchangeRate} differs from profile fxRate ${profile.fxRate}` });
  if (parsed.creditConversionRate !== profile.creditConversionRate)
    findings.push({ code: "conversion_rate_mismatch", detail: `receipt credit_conversion_rate ${parsed.creditConversionRate} differs from profile ${profile.creditConversionRate}` });
  if (parsed.paymentFeeRate !== profile.paymentFeeRate)
    findings.push({ code: "fee_rate_mismatch", detail: `receipt payment_fee_rate ${parsed.paymentFeeRate} differs from profile ${profile.paymentFeeRate}` });
  const scaled = parsed.deductedCredit * 10 ** profile.deductionPrecision;
  if (Math.abs(scaled - Math.round(scaled)) > 1e-6)
    findings.push({ code: "deduction_precision_exceeded", detail: `deducted_credit ${parsed.deductedCredit} exceeds ${profile.deductionPrecision} decimal places` });
  if (parsed.costUsd < 0 || parsed.deductedCredit < 0)
    findings.push({ code: "negative_amount", detail: "receipt carries a negative cost or deduction" });
  const freeModel = profile.inputPriceUsdPerMillion === 0 && profile.outputPriceUsdPerMillion === 0;
  if (freeModel && parsed.costUsd === 0 && parsed.deductedCredit > 0)
    findings.push({ code: "free_model_charged", detail: `free model ${profile.modelId} deducted ${parsed.deductedCredit} on a zero-cost receipt` });
  return {
    profileId: profile.profileId, profileVersion: profile.profileVersion,
    modelId: parsed.modelId, consistent: findings.length === 0, findings,
  };
}
