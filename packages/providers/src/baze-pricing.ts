import { createHash } from "node:crypto";
import {
  BAZE_MEASURED_RULE,
  type BazeModelCardSample, type BazePricingSnapshot,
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
