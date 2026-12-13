import type { ModelCatalogEntry, RoutingRoute } from "./model-routing.js";

// Image-modality billing profile and admission (MR06; ROUND5_DELTA sections
// 3.5 and 5.4). An image model bills in provider-native image units, never in
// a text-token price. Admission computes a conservative per-request bound
// before dispatch; when the bound cannot be determined the request is refused,
// and the providers layer reports that refusal as BK04's budget_wait. Owner
// preference never waives a missing price or bound. Proposes only: no calls,
// no credentials, no spend.

export type ImageBillingUnit = "image" | "megapixel";

export type ReferenceImageBilling =
  | { kind: "not-billed" }
  | { kind: "per-image"; unitPrice: number }
  | { kind: "unknown" };

export type ImagePricingSource =
  | { kind: "provider-card"; ref: string }
  | { kind: "measured"; ref: string }
  | { kind: "none" };

export interface ImageBillingProfile {
  modelId: string;
  providerRoute: RoutingRoute;
  catalogRevision: string;
  billingUnit: ImageBillingUnit | null;
  // Quality tiers the price covers (the price is the most expensive covered
  // tier); null when quality is not a billing dimension.
  qualityDimension: readonly string[] | null;
  // The largest output the price covers; null = coverage unknown.
  resolutionDimension: { maxWidth: number; maxHeight: number } | null;
  referenceImageBilling: ReferenceImageBilling;
  unitPrice: number | null; // USD per billing unit
  currency: "USD";
  pricingSource: ImagePricingSource;
  maximumRequestExposure: number | null; // USD cap for one request
  settlementField: string | null;        // receipt field settlement reads
  observedAt: string;
  profileRevision: string;
  status: "priced" | "unpriced" | "verified-zero";
}

export interface ImageExposureRequest {
  modelId: string;
  route: RoutingRoute;
  outputCount: number;
  width: number;
  height: number;
  qualityTier?: string;
  referenceImageCount?: number;
}

export type ImageAdmission =
  | { status: "admitted"; boundUSD: number; profileRevision: string }
  | { status: "refused"; reason: string };

const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const nonnegative = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

export function imageExposureBound(profile: ImageBillingProfile, request: ImageExposureRequest): ImageAdmission {
  const refuse = (reason: string): ImageAdmission => ({ status: "refused", reason });
  if (profile.modelId !== request.modelId || profile.providerRoute !== request.route) {
    return refuse(`profile is for ${profile.providerRoute}/${profile.modelId}`);
  }
  if (!Number.isInteger(request.outputCount) || request.outputCount < 1) return refuse("output count must be a positive integer");
  if (!positive(request.width) || !positive(request.height)) return refuse("request needs positive dimensions");
  const references = request.referenceImageCount ?? 0;
  if (!Number.isInteger(references) || references < 0) return refuse("invalid reference image count");

  if (profile.status === "unpriced" || profile.unitPrice === null) return refuse("unpriced image model");
  if (profile.status === "priced" && !positive(profile.unitPrice)) return refuse("priced profile needs a positive unit price");
  if (profile.status === "verified-zero" && (profile.unitPrice !== 0 || profile.pricingSource.kind !== "measured")) {
    return refuse("a zero price is eligible only when measured");
  }
  if (profile.pricingSource.kind === "none" || !profile.pricingSource.ref.trim()) return refuse("missing pricing source");
  if (profile.billingUnit === null || /token/i.test(profile.billingUnit)) return refuse("missing image-native billing unit");
  if (!profile.settlementField?.trim()) return refuse("missing settlement field");
  if (!positive(profile.maximumRequestExposure)) return refuse("missing maximum request exposure");

  const coverage = profile.resolutionDimension;
  if (!coverage) return refuse("resolution coverage unknown");
  if (request.width > coverage.maxWidth || request.height > coverage.maxHeight) return refuse("resolution beyond the priced coverage");
  if (profile.qualityDimension !== null) {
    if (!request.qualityTier || !profile.qualityDimension.includes(request.qualityTier)) return refuse("quality tier not covered by the price");
  }
  const reference = profile.referenceImageBilling;
  let referenceUSD = 0;
  if (references > 0) {
    if (reference.kind === "unknown") return refuse("reference image billing unknown");
    if (reference.kind === "per-image") {
      if (!nonnegative(reference.unitPrice)) return refuse("invalid reference image price");
      referenceUSD = references * reference.unitPrice;
    }
  }

  const unitsPerImage = profile.billingUnit === "image" ? 1 : (request.width * request.height) / 1_000_000;
  const exposure = Math.round((request.outputCount * unitsPerImage * profile.unitPrice + referenceUSD) * 1e9) / 1e9;
  if (exposure > profile.maximumRequestExposure) return refuse("request exceeds the maximum request exposure");
  // A verified zero price still reserves the profile cap: billing behaviour
  // can drift, and the counter keeps the bound until settlement.
  const boundUSD = profile.status === "verified-zero" ? profile.maximumRequestExposure : exposure;
  return { status: "admitted", boundUSD, profileRevision: profile.profileRevision };
}

// The BK10 catalog carries text-token card prices only, so a catalog entry
// never yields an image price: the profile is unpriced until a separate
// image-native profile is measured or sourced.
export function catalogImageProfile(entry: ModelCatalogEntry, observedAt: string): ImageBillingProfile {
  return {
    modelId: entry.modelId, providerRoute: entry.route,
    catalogRevision: entry.priceBasis.kind === "baze-model-card" ? entry.priceBasis.catalogRevision : "",
    billingUnit: null, qualityDimension: null, resolutionDimension: null,
    referenceImageBilling: { kind: "unknown" }, unitPrice: null, currency: "USD",
    pricingSource: { kind: "none" }, maximumRequestExposure: null, settlementField: null,
    observedAt, profileRevision: `catalog:${entry.modelId}`, status: "unpriced",
  };
}

// Image quality is ranked by an image evaluation suite, never by a text index.
export const IMAGE_QUALITY_DIMENSIONS = [
  "prompt-adherence", "composition", "text-rendering",
  "artifact-resolution", "visual-consistency", "target-usability",
] as const;
export type ImageQualityDimension = (typeof IMAGE_QUALITY_DIMENSIONS)[number];

export interface ImageQualityEvidence {
  modelId: string;
  suite: "image-eval";
  scores: Partial<Record<ImageQualityDimension, number>>;
  observedAt: string;
  sourceRef: string;
}

export interface ImageAssignmentRequirement {
  minScore: number;
  dimensions: readonly ImageQualityDimension[]; // text-rendering only where applicable
  ownerPinnedModelId?: string;                  // narrows the choice; never waives billing evidence
}

export interface ImageCandidate { profile: ImageBillingProfile; quality: ImageQualityEvidence | null }

export type ImageAssignment =
  | { status: "assigned"; modelId: string; route: RoutingRoute; boundUSD: number; profileRevision: string;
      rejections: readonly { modelId: string; reason: string }[] }
  | { status: "unassigned"; rejections: readonly { modelId: string; reason: string }[] };

export function assignImageModel(
  request: Omit<ImageExposureRequest, "modelId" | "route">,
  candidates: readonly ImageCandidate[],
  requirement: ImageAssignmentRequirement,
): ImageAssignment {
  const rejections: { modelId: string; reason: string }[] = [];
  let best: Extract<ImageAssignment, { status: "assigned" }> | null = null;
  for (const { profile, quality } of candidates) {
    if (requirement.ownerPinnedModelId !== undefined && profile.modelId !== requirement.ownerPinnedModelId) continue;
    const reject = (reason: string) => { rejections.push({ modelId: profile.modelId, reason }); };
    const admission = imageExposureBound(profile, { ...request, modelId: profile.modelId, route: profile.providerRoute });
    if (admission.status === "refused") { reject(admission.reason); continue; }
    if (!quality || quality.suite !== "image-eval" || quality.modelId !== profile.modelId) {
      reject("no image evaluation evidence for this model"); continue;
    }
    const missing = requirement.dimensions.find(d => !Number.isFinite(quality.scores[d]));
    if (missing) { reject(`no image evaluation score for ${missing}`); continue; }
    const low = requirement.dimensions.find(d => quality.scores[d]! < requirement.minScore);
    if (low) { reject(`${low} ${quality.scores[low]} is below ${requirement.minScore}`); continue; }
    if (!best || admission.boundUSD < best.boundUSD || (admission.boundUSD === best.boundUSD && profile.modelId < best.modelId)) {
      best = { status: "assigned", modelId: profile.modelId, route: profile.providerRoute,
        boundUSD: admission.boundUSD, profileRevision: admission.profileRevision, rejections };
    }
  }
  return best ?? { status: "unassigned", rejections };
}
