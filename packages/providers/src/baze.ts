import { ModelFault, ROUTES } from "../../contracts/src/model.js";
import type {
  KeyVaultPort, ModelPort, ModelRequest, ModelResult,
} from "../../contracts/src/model.js";
import {
  BAZE_MEASURED_RULE,
  type BazeAccountPricingProfile, type BazeBillingReceipt,
  type BazeReceiptFindingCode, type BazeReceiptValidation,
} from "../../contracts/src/baze-pricing.js";
import type { MeteredNative, PaidCallContext } from "../../vault/src/paid-counter.js";
import { validateBazeBillingReceipt } from "./baze-pricing.js";

// SSU BAZE gateway adapter (unit BK06). Design sources:
// ASTRA_ROUND3_DELTA §5, ROUND3_SUPPLEMENT §4, BAZE_GATEWAY_EVIDENCE.md,
// LMS_BOT_DELTA_BYOK_DECIDER_MEMO §4. The adapter serves generation for
// one ssu-baze connection through the user's OWN gateway key (read from
// the BK02 envelope by BK03's scoped KeyVaultPort — never a shared or
// operator key, never an implicit subsidy), for exactly one catalog
// model, under four hard boundaries:
//
// - Catalog allowlist: a model is dispatchable only while a current
//   BK09.2 pricing profile covers it. Profiles bind priced samples of
//   the gateway's LLM catalog (BK09.1), so surfaces the gateway does
//   not sell through this API — unlimited models, Super Agent — can
//   never acquire a profile and stay excluded by construction.
// - Credit normalization without invention: settlement is the gateway's
//   own reported billing. `deducted_credit` is authoritative and is
//   recorded as the native usage beside the gateway-reported `cost_usd`
//   used for USD accounting. No charge is ever recomputed from cost
//   and rates: the exact application order of credit_conversion_rate /
//   payment_fee_rate is an open arithmetic blank (§5.2), so this module
//   claims no local settlement equivalence, and the rejected workshop
//   formula (5 credits base + USD×1000 per 1M tokens) appears nowhere.
// - Rate limit by construction: every dispatch first takes a slot from
//   a per-member limiter enforcing the documented 120 requests / 60 s;
//   a full window refuses before anything is sent. There are no
//   automatic retries, so one generate() is at most one gateway request.
// - No Jev fallback: this is a ModelPort only. There is deliberately no
//   DecisionPort here — the Decider stays the pinned Perplexity model
//   via OpenRouter (BK01), and Jev is a different model that never
//   substitutes for it or for a missing generation route.
//
// Entitlement and price observations stay separate (registered scope):
// the profile's price snapshot feeds only the admission bound and the
// BK09.2 field-agreement validation; what the user is actually charged
// is whatever the gateway reports for the call.
//
// The gateway's per-model effort parameter is not in the measured
// evidence, so none is invented: `effort` keeps its ROUTES discipline
// (the request's effort must match its task's route) and no effort
// field is sent. A response without a readable billing block has an
// unknown charge outcome: the fault propagates inside the metered call
// and the reservation's full bound stays debited (DESIGN §7.4).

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
export interface BazeRoutedMeter {
  runRouted<T>(context: PaidCallContext, boundUSD: number,
    call: () => Promise<MeteredNative<T>>): Promise<T>;
}

export interface BazeAdapterOptions {
  modelId: string;
  profiles: BazeProfilePort;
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
const NOT_CHARGED: readonly number[] = [400, 401, 403, 404, 422, 429];
class NotCharged extends ModelFault {}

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

  async generate(r: ModelRequest): Promise<ModelResult> {
    if (r.tenantId !== this.tenantId || !Object.hasOwn(ROUTES, r.task)
      || !["low", "medium", "high"].includes(r.effort) || ROUTES[r.task] !== r.effort || !r.requestId
      || !Number.isInteger(r.maxOutputTokens) || r.maxOutputTokens < 1 || r.maxOutputTokens > 4096
      || !r.input || new TextEncoder().encode(r.input + r.instructions).byteLength > 96_000)
      throw new ModelFault("invalid_input", "invalid scope, route or request bound");
    const { modelId, profiles } = this.options;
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
    const inputCeiling = new TextEncoder().encode(r.input + r.instructions).byteLength;
    const boundUSD = Math.max(1, Math.ceil(
      inputCeiling * profile.inputPriceUsdPerMillion
      + r.maxOutputTokens * profile.outputPriceUsdPerMillion)) / 1_000_000;
    const key = await this.vault.resolve(this.tenantId, this.keyRef, "ssu-baze");
    if (!this.options.rateLimiter.tryAcquire())
      throw new ModelFault("budget_wait",
        `BAZE gateway rate limit (${BAZE_MEASURED_RULE.rateLimitRequests} requests / ${BAZE_MEASURED_RULE.rateLimitWindowSeconds} s per member) reached; nothing dispatched`);
    const context: PaidCallContext = {
      route: "generation", connectionId: this.options.connectionId,
      credentialVersion: this.options.credentialVersion,
    };
    const settled = await this.meter.runRouted<ModelResult | NotCharged>(context, boundUSD, async () => {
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
            max_tokens: r.maxOutputTokens,
          }),
          signal: AbortSignal.timeout(120_000),
        });
      } catch { throw new ModelFault("provider_failed", "transport outcome unknown; no automatic retry"); }
      if (!response.ok) {
        if (NOT_CHARGED.includes(response.status))
          return { accountedUSD: 0, value: new NotCharged(
            response.status === 401 ? "reauth_required" : "provider_failed", `BAZE HTTP ${response.status}`) };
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
      if (!text.trim()) throw new ModelFault("invalid_output", "empty response");
      const usage = record(body.usage ?? null);
      const inputTokens = tokenCount(usage.prompt_tokens);
      const outputTokens = tokenCount(usage.completion_tokens);
      if (outputTokens > r.maxOutputTokens)
        throw new ModelFault("invalid_output", "provider reported more output tokens than the request bound");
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
        value: {
          provider: "ssu-baze", model: modelId, effort: r.effort, text,
          receipt: {
            providerRequestId: body.id, inputTokens, outputTokens, accountedUSD,
            accounting: "conservative-upper-bound",
          },
        },
      };
    });
    if (settled instanceof NotCharged) throw settled;
    return settled;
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
