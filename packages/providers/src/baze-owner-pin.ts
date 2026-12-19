import type { BazeAccountPricingProfile } from "../../contracts/src/baze-pricing.js";
import { BAZE_MEASURED_RULE, BAZE_SSU_UNBILLED_RULE } from "../../contracts/src/baze-pricing.js";
import { BAZE_CATALOG_REVISION, BAZE_OWNER_PIN, MODEL_CATALOG } from "../../contracts/src/model-routing.js";
import { PLAN_TIERS, type StudentModelPlan } from "../../contracts/src/student-model-plan.js";
import { BazeRateLimiter } from "./baze.js";
import type { TenantProviderFactoryDeps } from "./provider-factory.js";

// The BAZE composition binding under the BK11 owner pin, for one key's
// own account (a student's personal key):
// the pinned models per tier, one BK09.2 profile per pinned model priced
// from the model card at the pinned catalog revision, the measured
// settlement rule for this account (no billing block), and the card
// output ceiling for models whose gateway route ignores max_tokens.
// The account has no registered credit unit price, so no billing block
// arrives to compare FX/conversion/fee against; those profile fields are
// the identity values, and a billing block that ever does arrive is
// reported as drift rather than silently trusted.
// The binding for the student's own model plan (the owner pin's models and
// level until they choose): the plan's model and reasoning level per tier, priced from each model's card. The output
// ceiling of a model measured to ignore max_tokens (the pin's
// requestCapHonored) stays its card maximum; other models are bounded by
// the request cap.
export function bazePlanBinding(accountPseudonym: string, rateLimiter: BazeRateLimiter,
  plan: StudentModelPlan): NonNullable<TenantProviderFactoryDeps["baze"]> {
  const rule = BAZE_SSU_UNBILLED_RULE;
  const profiles = new Map<string, BazeAccountPricingProfile>();
  for (const modelId of new Set(PLAN_TIERS.map(t => plan[t].modelId))) {
    const card = MODEL_CATALOG.find(e => e.route === "ssu-baze" && e.modelId === modelId);
    if (!card?.priced || card.inputPriceUsdPerMillion === null || card.outputPriceUsdPerMillion === null)
      throw new Error(`planned BAZE model ${modelId} has no priced card at ${BAZE_CATALOG_REVISION}`);
    profiles.set(modelId, {
      profileId: `student-plan/${modelId}`, profileVersion: 1, accountPseudonym,
      modelCatalogRevision: BAZE_CATALOG_REVISION, modelId,
      inputPriceUsdPerMillion: card.inputPriceUsdPerMillion, outputPriceUsdPerMillion: card.outputPriceUsdPerMillion,
      fxRate: 1, fxObservedAt: rule.measuredAt, creditConversionRate: 1, paymentFeeRate: 0,
      deductionPrecision: BAZE_MEASURED_RULE.deductionPrecisionDecimals, minimumCharge: BAZE_MEASURED_RULE.minimumCharge,
      rateLimit: { requests: BAZE_MEASURED_RULE.rateLimitRequests, windowSeconds: BAZE_MEASURED_RULE.rateLimitWindowSeconds },
      settlementField: "deducted_credit", sourceRevision: rule.evidence, observedAt: rule.measuredAt,
    });
  }
  return {
    models: { low: plan.low.modelId, medium: plan.medium.modelId, high: plan.high.modelId },
    reasoning: { low: plan.low.reasoning, medium: plan.medium.reasoning, high: plan.high.reasoning },
    profiles: { profileFor: modelId => profiles.get(modelId) ?? null },
    settlement: rule,
    uncappedOutputTokens: Object.fromEntries(BAZE_OWNER_PIN.models
      .filter(m => !m.requestCapHonored).map(m => [m.modelId, m.cardMaxOutputTokens])),
    reasoningHeadroomTokens: BAZE_OWNER_PIN.reasoningHeadroomTokens,
    rateLimiter,
  };
}
