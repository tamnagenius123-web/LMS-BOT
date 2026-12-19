import { ModelFault, OwnKeyLimited, ROUTES } from "../../contracts/src/model.js";
import type {
  KeyVaultPort, ModelPort, ModelRequest, ModelResult, ReasoningEffort,
} from "../../contracts/src/model.js";
import {
  BAZE_MEASURED_RULE,
  type BazeAccountPricingProfile, type BazeBillingReceipt,
  type BazeReceiptFindingCode, type BazeReceiptValidation, type BazeUnbilledSettlementRule,
} from "../../contracts/src/baze-pricing.js";
import { BAZE_OWNER_PIN } from "../../contracts/src/model-routing.js";
import { hashValue } from "../../core/src/collection.js";
import type { SqlitePaidCounter } from "../../vault/src/paid-counter.js";
import { validateBazeBillingReceipt } from "./baze-pricing.js";

export const BAZE_CHAT_URL = "https://factchat-cloud.mindlogic.ai/v1/gateway/chat/completions";

// The current BK09.2 pricing profile for one model, or null when the
// model is not on the connection's catalog allowlist. The composition
// root serves the profiles of the bound connection's own account.
export interface BazeProfilePort {
  profileFor(modelId: string): BazeAccountPricingProfile | null;
}

// The routed slice of the shared paid counter (BK04): BAZE calls are
// billed to the generation route of one connection, with the credit
// amount recorded as native usage beside the USD accounting.
export type BazeRoutedMeter = Pick<SqlitePaidCounter, "runRoutedAttempt">;

export interface BazeAdapterOptions {
  userId: string;
  // The catalog model per request effort (BK11 owner pin: low ->
  // glm-5.3-flash, medium/high -> deepseek-v4.1-flash).
  models: Readonly<Record<ReasoningEffort, string>>;
  profiles: BazeProfilePort;
  // How a response WITHOUT a billing block settles (BK11 measured rule).
  // Absent, such a response keeps its charge unknown (bound retained).
  settlement?: BazeUnbilledSettlementRule;
  // Models whose gateway route ignores max_tokens, mapped to the output
  // token ceiling the admission bound uses instead (the card maximum).
  uncappedOutputTokens?: Readonly<Record<string, number>>;
  // Tokens added to the caller's max_tokens for reasoning (BK11 owner
  // pin); counted in the admission bound. Absent: zero.
  reasoningHeadroomTokens?: number;
  // The reasoning_effort sent per request effort (the student's model
  // plan); null omits the field for a model without reasoning control.
  // Absent: the owner pin's level on every request.
  reasoning?: Readonly<Record<ReasoningEffort, ReasoningEffort | null>>;
  rateLimiter: BazeRateLimiter;
  connectionId: string;
  credentialVersion: number;
  // Field drift between the gateway's billing and the profile snapshot
  // (stale FX / conversion / fee observations) is reported here; the
  // settlement itself always uses the gateway-reported values.
  onBillingDrift?: (validation: BazeReceiptValidation) => void;
  now?: () => Date;
}

// The documented per-member rate limit (BAZE_MEASURED_RULE: 120
// requests / 60 s), enforced as a sliding window over dispatch times.
// One limiter instance serves one member account (one connection);
// slots are taken before dispatch and are never returned, so retries
// or refusals downstream can only under-use the window, never exceed it.
export class BazeRateLimiter {
  private dispatched: number[] = [];
  private readonly limit = BAZE_MEASURED_RULE.rateLimitRequests;
  private readonly windowMs = BAZE_MEASURED_RULE.rateLimitWindowSeconds * 1000;
  constructor(private readonly now: () => number = Date.now) {}
  tryAcquire(at: number = this.now()): boolean {
    const cutoff = at - this.windowMs;
    this.dispatched = this.dispatched.filter(t => t > cutoff);
    if (this.dispatched.length >= this.limit) return false;
    this.dispatched.push(at);
    return true;
  }
}

// Statuses where the gateway rejected the request before billable work;
// like the Terra route, a definite non-charge settles at $0 and the
// fault is rethrown after settlement. Anything else that is not a
// success (5xx, transport failure) has an unknown billing outcome and
// keeps its debit.
const NOT_CHARGED: readonly number[] = [400, 401, 402, 403, 404, 422, 429];
// A fault is carried out of the metered call as its value, so it is
// rethrown only after its known charge (zero for NOT_CHARGED, the
// settled amount for a billed but unusable reply) has settled.
// BK11.1: 402 and 429 keep their own typed reason (OwnKeyLimited).
const refusalOf = (status: number): ModelFault =>
  status === 401 ? new ModelFault("reauth_required", `BAZE HTTP 401: key revoked or invalid; reconnect required`)
  : status === 402 ? new OwnKeyLimited("credits_exhausted")
  : status === 429 ? new OwnKeyLimited("rate_limited")
  : new ModelFault("provider_failed", `BAZE HTTP ${status}`);
const CHAT_TEMPLATE_TOKENS = 64;
const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;

const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new ModelFault("invalid_output", "expected object");
  return v as Record<string, unknown>;
};
const tokenCount = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0)
    throw new ModelFault("invalid_output", "invalid usage");
  return v;
};
// Findings that make a billing block impossible or unattributable — a
// different model than dispatched, negative amounts, precision beyond
// the documented 4 places, a free model charged. Field drift against
// the profile snapshot (fx / conversion / fee) is NOT here: it settles
// on the gateway's numbers and is reported as drift instead.
const HARD_FINDINGS: ReadonlySet<BazeReceiptFindingCode> = new Set([
  "model_mismatch", "negative_amount", "deduction_precision_exceeded", "free_model_charged",
]);

export class BazeGatewayAdapter implements ModelPort {
  constructor(
    private readonly tenantId: string,
    private readonly keyRef: string,
    private readonly vault: KeyVaultPort,
    private readonly meter: BazeRoutedMeter,
    private readonly http: typeof fetch = fetch,
    private readonly options: BazeAdapterOptions,
  ) {}

  async generate(request: ModelRequest): Promise<ModelResult> {
    const r = { ...request }; // The digest and outbound payload must use the same values across awaits.
    if (r.tenantId !== this.tenantId || !Object.hasOwn(ROUTES, r.task)
      || !["low", "medium", "high"].includes(r.effort) || ROUTES[r.task] !== r.effort
      || typeof r.requestId !== "string" || !r.requestId.trim()
      || !Number.isInteger(r.maxOutputTokens) || r.maxOutputTokens < 1 || r.maxOutputTokens > 4096
      || !r.input || new TextEncoder().encode(r.input + r.instructions).byteLength > 96_000)
      throw new ModelFault("invalid_input", "invalid scope, route or request bound");
    const { profiles, settlement } = this.options;
    const modelId = this.options.models[r.effort];
    const reasoning = this.options.reasoning ? this.options.reasoning[r.effort] : BAZE_OWNER_PIN.reasoningEffort;
    const profile = profiles.profileFor(modelId);
    if (!profile || profile.modelId !== modelId)
      throw new ModelFault("invalid_input",
        `model ${modelId} is not on this connection's BAZE catalog allowlist: no current pricing profile covers it`);
    // Conservative admission bound from the profile's USD list prices:
    // a token count never exceeds the UTF-8 byte length of its text, so
    // bytes are a sound input-token ceiling. The floor of one
    // micro-dollar keeps a free model's bound positive for the counter;
    // it is an admission bound, not a charge — free models settle at
    // the gateway-reported zero.
    // A model whose route ignores max_tokens is bounded by its card
    // ceiling instead; the per-call masking fee is added in USD terms.
    // The chat template adds role/turn tokens the UTF-8 bytes do not
    // carry; the allowance covers them for tiny inputs.
    const inputCeiling = new TextEncoder().encode(r.input + r.instructions).byteLength + CHAT_TEMPLATE_TOKENS;
    const headroom = this.options.reasoningHeadroomTokens ?? 0;
    if (!Number.isSafeInteger(headroom) || headroom < 0) throw new ModelFault("invalid_input", "invalid reasoning headroom");
    const requestCap = r.maxOutputTokens + headroom;
    const outputCeiling = this.options.uncappedOutputTokens?.[modelId] ?? requestCap;
    const maskingUSD = settlement ? settlement.maskingCreditsPerCall / settlement.creditsPerUsd : 0;
    const boundUSD = Math.max(1, Math.ceil(
      inputCeiling * profile.inputPriceUsdPerMillion
      + outputCeiling * profile.outputPriceUsdPerMillion + maskingUSD * 1_000_000)
      + (settlement ? 1 : 0)) / 1_000_000; // one micro-dollar covers the rule's 4-place credit rounding
    const [memberRequest, requestDigest] = await Promise.all([
      hashValue([this.options.userId, r.requestId]),
      hashValue([modelId, reasoning, r.task, r.effort, r.instructions, r.input, r.maxOutputTokens]),
    ]);
    const key = await this.vault.resolve(this.tenantId, this.keyRef, "ssu-baze");
    // The member window (BAZE_MEASURED_RULE) is full: nothing dispatched; the student waits as on the gateway's 429.
    if (!this.options.rateLimiter.tryAcquire()) throw new OwnKeyLimited("rate_limited");
    const attempt = await this.meter.runRoutedAttempt<ModelResult | ModelFault>({
      route: "generation", connectionId: this.options.connectionId, credentialVersion: this.options.credentialVersion,
      attemptId: "baze-generation:" + memberRequest, requestDigest,
    }, boundUSD, async () => {
      let response: Response;
      try {
        response = await this.http(BAZE_CHAT_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: modelId,
            messages: [
              { role: "system", content: r.instructions },
              { role: "user", content: r.input },
            ],
            max_tokens: requestCap,
            ...(reasoning ? { reasoning_effort: reasoning } : {}),
          }),
          signal: AbortSignal.timeout(120_000),
        });
      } catch { throw new ModelFault("provider_failed", "transport outcome unknown; no automatic retry"); }
      if (!response.ok) {
        if (NOT_CHARGED.includes(response.status))
          return { accountedUSD: 0, value: refusalOf(response.status) };
        throw new ModelFault("provider_failed", `BAZE HTTP ${response.status}`);
      }
      let parsed: unknown;
      try { parsed = await response.json(); }
      catch { throw new ModelFault("invalid_output", "invalid provider JSON"); }
      const body = record(parsed);
      if (typeof body.id !== "string" || !body.id)
        throw new ModelFault("invalid_output", "response carries no request id");
      if (body.model !== modelId)
        throw new ModelFault("invalid_output", "model mismatch; no automatic fallback");
      const choices = Array.isArray(body.choices) ? body.choices : [];
      const message = choices.length > 0 ? record(record(choices[0]).message ?? null) : null;
      const text = message && typeof message.content === "string" ? message.content : "";
      const usage = record(body.usage ?? null);
      const inputTokens = tokenCount(usage.prompt_tokens);
      const outputTokens = tokenCount(usage.completion_tokens);
      if (outputTokens > outputCeiling)
        throw new ModelFault("invalid_output", "provider reported more output tokens than the admission bound");
      if (body.billing === undefined && settlement) {
        // No billing block (an account without a registered credit unit
        // price): settle by the measured rule. completion_tokens already
        // includes reasoning tokens, billed at the output price.
        const tokenUSD = (inputTokens * profile.inputPriceUsdPerMillion
          + outputTokens * profile.outputPriceUsdPerMillion) / 1_000_000;
        const credits = round4(round4(tokenUSD * settlement.creditsPerUsd) + settlement.maskingCreditsPerCall);
        const accountedUSD = credits / settlement.creditsPerUsd;
        const native = { amount: credits, unit: "credits" };
        // A reply whose budget went entirely to reasoning was still billed.
        if (!text.trim()) return { accountedUSD, native,
          value: new ModelFault("invalid_output", "empty response (output budget spent on reasoning); charge settled") };
        return { accountedUSD, native, value: this.resultOf(modelId, r.effort, text, body.id, inputTokens, outputTokens, accountedUSD) };
      }
      if (!text.trim()) throw new ModelFault("invalid_output", "empty response");
      const billing = this.billingOf(body, modelId);
      const validation = validateBazeBillingReceipt(profile, billing);
      const hard = validation.findings.filter(f => HARD_FINDINGS.has(f.code));
      if (hard.length > 0)
        throw new ModelFault("invalid_output",
          `gateway billing block failed validation: ${hard.map(f => f.code).join(", ")}`);
      if (!validation.consistent) this.options.onBillingDrift?.(validation);
      const accountedUSD = billing.costUsd; // gateway-reported; never recomputed locally
      return {
        accountedUSD,
        native: { amount: billing.deductedCredit, unit: "credits" },
        value: this.resultOf(modelId, r.effort, text, body.id, inputTokens, outputTokens, accountedUSD),
      };
    });
    if (attempt.kind === "replayed")
      throw new ModelFault("provider_failed", `BAZE generation already admitted (${attempt.receipt.status}); no saved output`);
    if (attempt.value instanceof ModelFault) throw attempt.value;
    return attempt.value;
  }

  private resultOf(model: string, effort: ReasoningEffort, text: string, providerRequestId: string,
    inputTokens: number, outputTokens: number, accountedUSD: number): ModelResult {
    return {
      provider: "ssu-baze", model, effort, text,
      receipt: { providerRequestId, inputTokens, outputTokens, accountedUSD, accounting: "conservative-upper-bound" },
    };
  }

  // Normalizes the gateway's billing block into the BK09.2 receipt
  // shape, field for field. A missing or malformed block means the
  // charge outcome cannot be known from this response: provider_failed
  // inside the metered call, so the bound stays debited as unknown.
  private billingOf(body: Record<string, unknown>, modelId: string): BazeBillingReceipt {
    const raw = body.billing;
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new ModelFault("provider_failed", "gateway response carried no billing block; charge outcome unknown");
    const block = raw as Record<string, unknown>;
    const fields = ["cost_usd", "exchange_rate", "credit_conversion_rate", "payment_fee_rate", "deducted_credit"] as const;
    for (const field of fields)
      if (typeof block[field] !== "number" || !Number.isFinite(block[field] as number))
        throw new ModelFault("provider_failed", `gateway billing block field ${field} is not a finite number; charge outcome unknown`);
    return {
      modelId,
      costUsd: block.cost_usd as number,
      exchangeRate: block.exchange_rate as number,
      creditConversionRate: block.credit_conversion_rate as number,
      paymentFeeRate: block.payment_fee_rate as number,
      deductedCredit: block.deducted_credit as number,
      billedAt: (this.options.now?.() ?? new Date()).toISOString(),
    };
  }
}
