import { ModelFault, type PaidMeter } from "../../contracts/src/model.js";
import { resolveRoute, type ProviderConnection } from "../../contracts/src/provider-connection.js";
import { sameEmbeddingProfile, type EmbeddingProfile } from "../../contracts/src/retrieval.js";
import { hashValue } from "../../core/src/collection.js";
import type { SqlitePaidCounter } from "../../vault/src/paid-counter.js";
import type { ConnectionService } from "./connection-service.js";
import { hostedEmbeddingProfile, prepareEmbeddingBatch, readEmbeddingVectors, type EmbeddingInput,
  type EmbeddingTokenizer, type EncoderPins } from "./embedding-batch.js";

export interface EmbeddingTerms extends Pick<EncoderPins, "model" | "modelRevision" | "priceSnapshot"> {
  billing: "openrouter-credits" | "direct-openai";
  endpoint: string; providerName?: string; startsAtMs: number; endsAtMs: number;
  /** The selected endpoint's verified rate and maximum accepted rate, in USD per million input tokens. */
  usdPerMillion: number; upperUSDPerMillion: number; tokenizer: EmbeddingTokenizer;
}
export interface EmbeddingOptions {
  connections: Pick<ConnectionService, "selectedConnection">;
  /** Server-owned catalog of verified model/endpoint and billing terms for this payer. */
  termsFor(connection: ProviderConnection): EmbeddingTerms | null;
  now?: () => number;
}
export interface EmbeddingRequest {
  attemptId: string; index: EmbeddingProfile; items: readonly EmbeddingInput[];
}
export type EmbeddingCheckPhase = "dispatch" | "readback";
export type EmbeddingAuthority = Pick<ProviderConnection, "tenantId" | "userId"> & { current(phase?: EmbeddingCheckPhase): Promise<boolean> };
export type EmbeddingResult =
  | { mode: "dense"; profile: EmbeddingProfile; vectors: number[][]; requestId: string; provider: string; reservationId: string }
  | { mode: "lexical"; reason: "unavailable" | "profile-or-input" | "budget" | "unverified-response" | "prior-attempt" };
const lexical = (reason: Extract<EmbeddingResult, {mode: "lexical"}>["reason"]) => ({ mode: "lexical" as const, reason });
type BatchValue = { vectors: number[][]; provider: string; requestId: string } | null;

function routeFor(options: EmbeddingOptions, tenantId: string, userId: string) {
  const c = options.connections.selectedConnection(tenantId, userId, "embedding");
  if (!c || c.tenantId !== tenantId || c.userId !== userId || (c.provider !== "openai" && c.provider !== "openrouter")) return null;
  const route = resolveRoute(c, "embedding");
  const terms = options.termsFor(c);
  const now = (options.now ?? Date.now)();
  if (route.status !== "resolved" || !terms || route.modelPin !== terms.model || c.pricingRevision !== terms.priceSnapshot ||
      terms.billing !== (c.provider === "openrouter" ? "openrouter-credits" : "direct-openai") ||
      ![now, terms.startsAtMs, terms.endsAtMs, terms.usdPerMillion, terms.upperUSDPerMillion].every(Number.isFinite) ||
      now < terms.startsAtMs || now >= terms.endsAtMs || terms.usdPerMillion <= 0 || terms.upperUSDPerMillion < terms.usdPerMillion ||
      !(c.provider === "openai" ? terms.endpoint === "openai" : /^[a-z0-9-]+(?:\/[a-z0-9.-]+)?$/.test(terms.endpoint))) return null;
  const profile = hostedEmbeddingProfile({ ...terms, payerRef: c.connectionId, tokenizerRevision: terms.tokenizer.revision });
  // Include rate and endpoint in replay/last-moment checks even if a catalog revision was erroneously reused.
  const binding = JSON.stringify([profile, c.routeRevision, c.credentialVersion, c.secretRef, terms.endpoint,
    terms.providerName, terms.usdPerMillion, terms.upperUSDPerMillion, terms.startsAtMs, terms.endsAtMs]);
  return { c, terms, profile, binding };
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function selectedEmbeddingProfile(tenantId: string, userId: string, options: EmbeddingOptions): EmbeddingProfile | null {
  return routeFor(options, tenantId, userId)?.profile ?? null;
}

export function selectedIndexTokenizer(tenantId: string, userId: string, options: EmbeddingOptions | undefined,
  index: EmbeddingProfile): EmbeddingTokenizer | null {
  const route = options && routeFor(options, tenantId, userId);
  return route && sameEmbeddingProfile(route.profile, index) ? route.terms.tokenizer : null;
}
function nonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
async function send(http: typeof fetch, secret: string, router: boolean, terms: EmbeddingTerms,
  batch: ReturnType<typeof prepareEmbeddingBatch>, stillAuthorized: () => Promise<boolean>) {
  const { input, inputTokens } = batch;
  const headers = { authorization: "Bearer " + secret, "content-type": "application/json" };
  const response = await http(router ? "https://openrouter.ai/api/v1/embeddings" : "https://api.openai.com/v1/embeddings", {
    method: "POST", headers, redirect: "error", body: JSON.stringify({ input, model: terms.model, dimensions: 1024, encoding_format: "float",
      ...(router ? { provider: { only: [terms.endpoint], allow_fallbacks: false, max_price: { prompt: terms.upperUSDPerMillion } } } : {}) }) });
  const body = object(await response.json());
  const usage = object(body.usage);
  const requestId = router ? body.id ?? response.headers.get("x-generation-id") : response.headers.get("x-request-id");
  let provider = router ? body.provider : "openai";
  let tokens = usage.prompt_tokens;
  let cost = usage.cost;
  let byok = usage.is_byok;
  let consistent = true;
  // The normal embeddings response may omit provider metadata. This read cannot purchase more vectors.
  if (router && typeof requestId === "string" && /^gen-[A-Za-z0-9-]{1,124}$/.test(requestId) &&
      (!provider || !nonnegative(cost) || !Number.isSafeInteger(tokens) || typeof byok !== "boolean") && await stillAuthorized()) {
    try {
      const receipt = await http("https://openrouter.ai/api/v1/generation?id=" + encodeURIComponent(requestId), { headers, redirect: "error" });
      if (receipt.ok) {
        const detail = object(object(await receipt.json()).data);
        if (detail.id === requestId) {
          consistent = (detail.model == null || detail.model === body.model) && (provider == null || detail.provider_name == null ||
            String(provider).toLowerCase() === String(detail.provider_name).toLowerCase());
          if (typeof detail.is_byok === "boolean") byok = byok == null || byok === detail.is_byok ? detail.is_byok : null;
          provider ??= detail.provider_name;
          if (!nonnegative(cost)) cost = detail.total_cost;
          else if (nonnegative(detail.total_cost) && cost !== detail.total_cost) cost = null;
          // Only the provider-native count can corroborate the pinned tokenizer.
          if (detail.native_tokens_prompt != null) {
            consistent = consistent && (tokens == null || tokens === detail.native_tokens_prompt);
            tokens = detail.native_tokens_prompt;
          }
        }
      }
    } catch { /* A failed receipt read preserves any independently reported charge. */ }
  }
  const measured = typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens > 0;
  // Provider-key charges can be invoiced outside OpenRouter. A router fee alone cannot settle them.
  const accountedUSD = router ? (byok === false ? cost : null)
    : measured && body.model === terms.model ? Number(tokens) * terms.usdPerMillion / 1_000_000 : null;
  if (!nonnegative(accountedUSD)) throw new ModelFault("provider_failed", "embedding charge unknown");
  const vectors = response.ok && consistent && body.model === terms.model && typeof provider === "string" &&
    provider.toLowerCase() === (terms.providerName ?? terms.endpoint).toLowerCase() && typeof requestId === "string" &&
    (router ? /^gen-[A-Za-z0-9-]{1,124}$/ : /^[A-Za-z0-9_-]{1,128}$/).test(requestId) && measured && tokens === inputTokens
    ? readEmbeddingVectors(body.data, input.length) : null;
  const value: BatchValue = vectors ? { vectors, provider: String(provider), requestId: String(requestId) } : null;
  return { value, accountedUSD, ...(measured ? { native: { amount: Number(tokens), unit: "input_tokens" } } : {}) };
}

export async function embedSelectedBatch(tenantId: string, userId: string, request: EmbeddingRequest, options: EmbeddingOptions | undefined,
  meter: PaidMeter, keyFor: (c: ProviderConnection) => Promise<string>, http: typeof fetch,
  authority?: EmbeddingAuthority): Promise<EmbeddingResult> {
  const routed = meter as PaidMeter & Partial<Pick<SqlitePaidCounter, "runAuthorizedRoutedAttempt">>;
  if (!options || typeof routed.runAuthorizedRoutedAttempt !== "function") return lexical("unavailable");
  if (authority && (authority.tenantId !== tenantId || authority.userId !== userId)) return lexical("unavailable");
  if (typeof request.attemptId !== "string" || !request.attemptId.trim() || request.attemptId.length > 256) return lexical("profile-or-input");
  try {
    const route = routeFor(options, tenantId, userId);
    if (!route) return lexical("unavailable");
    const { c, terms, profile, binding } = route;
    let batch;
    try { batch = prepareEmbeddingBatch(profile, request.index, request.items, terms.tokenizer); }
    catch { return lexical("profile-or-input"); }
    const [attemptId, requestDigest] = await Promise.all([hashValue(["embedding", userId, request.attemptId]),
      hashValue([binding, request.items.map(i => i.role), batch.input])]);
    const key = await keyFor(c);
    if (!key) return lexical("unavailable");
    const bound = batch.inputTokens * terms.upperUSDPerMillion / 1_000_000;
    const stillAuthorized = async (phase: EmbeddingCheckPhase) => {
      try { return (!authority || await authority.current(phase)) && routeFor(options, tenantId, userId)?.binding === binding; }
      catch { return false; }
    };
    const mayReadBack = () => stillAuthorized("readback");
    const result = await routed.runAuthorizedRoutedAttempt({ route: "embedding", connectionId: c.connectionId,
      credentialVersion: c.credentialVersion, attemptId, requestDigest }, bound, () => stillAuthorized("dispatch"),
      () => send(http, key, c.provider === "openrouter", terms, batch, mayReadBack));
    if (result.kind === "replayed") return lexical("prior-attempt");
    if (!result.value || !await mayReadBack() ||
        !sameEmbeddingProfile(profile, request.index)) return lexical("unverified-response");
    return { mode: "dense", profile, ...result.value, reservationId: result.receipt.reservationId };
  } catch (e) {
    return lexical(e instanceof ModelFault && e.code === "budget_wait" ? "budget" : "unavailable");
  }
}
