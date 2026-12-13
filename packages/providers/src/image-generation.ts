import { imageExposureBound, type ImageBillingProfile } from "../../contracts/src/image-billing.js";
import { ModelFault } from "../../contracts/src/model.js";
import { BAZE_IMAGE_MODEL, resolveRoute, type ProviderConnection } from "../../contracts/src/provider-connection.js";
import type { SqlitePaidCounter } from "../../vault/src/paid-counter.js";

// Image generation broker (IM01). Charges settle from the image billing
// receipt on the shared daily ceiling. A text-token price is never a
// substitute, and the listed exact representations stay deterministic.
// MR06: the reservation bound comes from the model's ImageBillingProfile;
// when the exposure cannot be bounded, BK04 refuses with budget_wait before
// any reservation or provider call. Owner preference never waives this.

export const FORBIDDEN_IMAGE_USES = [
  "syntax-tree", "math-notation", "financial-formula", "data-table", "exact-chart",
] as const;

export interface ImageGenerationRequest {
  tenantId: string;
  taskId: string;
  promptRevision: string;
  sourceHashes: readonly string[];
  width: number;
  height: number;
  outputCount: number;
  modelId: string;
  route: "ssu-baze";
  artifactUse: string;
  authorizedByUserId: string;
  qualityTier?: string;
  referenceImageCount?: number;
}

export interface ImageBilling {
  accountedUSD: number;
  nativeAmount: number;
  nativeUnit: string;
}

export interface ImageGenerationResult {
  outputHashes: readonly string[];
  promptHash: string;
  billing: ImageBilling;
}

export interface ImageGenerationPort {
  generate(request: ImageGenerationRequest): Promise<ImageGenerationResult>;
}

function assertBilling(billing: ImageBilling, outputCount: number, hashes: readonly string[], unit: string | null): void {
  if (!Number.isFinite(billing.accountedUSD) || billing.accountedUSD < 0) throw new Error("image billing needs an accounted amount");
  if (!Number.isFinite(billing.nativeAmount) || billing.nativeAmount < 0) throw new Error("image billing needs a native amount");
  if (!billing.nativeUnit.trim() || /token/i.test(billing.nativeUnit)) throw new Error("image billing does not use a text-token price");
  if (billing.nativeUnit !== unit) throw new Error("image billing must settle in the profile's billing unit");
  if (hashes.length !== outputCount || hashes.some(hash => !hash.trim())) throw new Error("image outputs must match the requested count");
}

export async function generateImage(
  request: ImageGenerationRequest,
  connection: ProviderConnection,
  port: ImageGenerationPort,
  counter: SqlitePaidCounter,
  profile: ImageBillingProfile,
): Promise<ImageGenerationResult> {
  if (connection.tenantId !== request.tenantId) throw new Error("image request crosses tenants");
  if (!request.authorizedByUserId.trim()) throw new Error("image generation needs the user's authorization");
  if (!request.taskId.trim() || !request.promptRevision.trim()) throw new Error("image request needs a task and a prompt revision");
  if (!(request.width > 0) || !(request.height > 0) || !Number.isInteger(request.outputCount) || request.outputCount < 1) {
    throw new Error("image request needs dimensions and a positive output count");
  }
  if ((FORBIDDEN_IMAGE_USES as readonly string[]).includes(request.artifactUse)) {
    throw new Error("that representation is not generated as an image");
  }
  if (request.route !== "ssu-baze" || request.modelId !== BAZE_IMAGE_MODEL) throw new Error("image generation uses the BAZE image route");
  const route = resolveRoute(connection, "image");
  if (route.status !== "resolved" || route.modelPin !== BAZE_IMAGE_MODEL) throw new Error("the connection cannot serve the BAZE image route");
  const admission = imageExposureBound(profile, {
    modelId: request.modelId, route: request.route, outputCount: request.outputCount,
    width: request.width, height: request.height, qualityTier: request.qualityTier,
    referenceImageCount: request.referenceImageCount,
  });
  if (admission.status === "refused") throw new ModelFault("budget_wait", `image admission refused: ${admission.reason}`);
  return counter.runRouted({
    route: "image",
    connectionId: connection.connectionId,
    credentialVersion: connection.credentialVersion,
  }, admission.boundUSD, async () => {
    const result = await port.generate(request);
    assertBilling(result.billing, request.outputCount, result.outputHashes, profile.billingUnit);
    if (!result.promptHash.trim()) throw new Error("image artifact needs a prompt hash");
    return {
      value: result,
      accountedUSD: result.billing.accountedUSD,
      native: { amount: result.billing.nativeAmount, unit: result.billing.nativeUnit },
    };
  });
}
