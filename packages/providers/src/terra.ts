import { ModelFault, ROUTES } from "../../contracts/src/model.js";
import type { KeyVaultPort, ModelPort, ModelRequest, ModelResult } from "../../contracts/src/model.js";
import type { ProviderConnection } from "../../contracts/src/provider-connection.js";
import { hashValue } from "../../core/src/collection.js";
import type { SqlitePaidCounter } from "../../vault/src/paid-counter.js";

export const TERRA_MODEL = "gpt-6.1-terra";
// Standard text-only demo profile. Reverify rates before a paid run; no tools, image/audio, Fast or regional route.
// The input upper rate includes the documented 12-hour cache-write rate, not a claimed exact invoice price.
export const TERRA_PRICING = { verifiedAt: "2026-11-29", inputUpperPerMillion: 2.5, outputPerMillion: 5 } as const;
const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ModelFault("invalid_output", "expected object");
  return v as Record<string, unknown>;
};
const integer = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) throw new ModelFault("invalid_output", "invalid usage");
  return v;
};
const charge = (input: number, output: number): number =>
  Math.ceil((input * TERRA_PRICING.inputUpperPerMillion + output * TERRA_PRICING.outputPerMillion)) / 1_000_000;
// Statuses where the provider rejected the request before doing billable work. Anything else that is
// not a success (5xx, timeouts, transport errors) has an unknown billing outcome and keeps its debit.
const NOT_CHARGED: readonly number[] = [400, 401, 403, 404, 422, 429];
class NotCharged extends ModelFault {}
// DESIGN §7.3: only a rate limit is retried, a bounded number of times, same model and effort.
const BACKOFF_MS: readonly number[] = [250, 1000];
export type TerraAttemptMeter = Pick<SqlitePaidCounter, "runAttempt">;

export class TerraTestAdapter implements ModelPort {
  constructor(private readonly tenantId: string, private readonly keyRef: string,
    private readonly vault: KeyVaultPort, private readonly meter: TerraAttemptMeter,
    private readonly http: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
    private readonly binding?: Pick<ProviderConnection, "userId" | "connectionId" | "credentialVersion">,
    private readonly maySend?: () => boolean,
    private readonly sessionCurrent?: () => Promise<boolean>) {}
  async generate(request: ModelRequest): Promise<ModelResult> {
    const r = { ...request };
    if (r.tenantId !== this.tenantId || !Object.hasOwn(ROUTES, r.task)
      || !["low", "medium", "high"].includes(r.effort) || ROUTES[r.task] !== r.effort
      || typeof r.requestId !== "string" || !r.requestId.trim()
      || !Number.isInteger(r.maxOutputTokens) || r.maxOutputTokens < 1 || r.maxOutputTokens > 4096
      || !r.input || new TextEncoder().encode(r.input + r.instructions).byteLength > 96_000)
      throw new ModelFault("invalid_input", "invalid scope, route or request bound");
    const member = this.binding ? ["member", this.binding.userId] : ["key-ref", this.keyRef];
    const [memberRequest, requestDigest] = await Promise.all([
      hashValue([member, r.requestId]),
      hashValue([TERRA_MODEL, r.task, r.effort, r.instructions, r.input, r.maxOutputTokens]),
    ]);
    const post = async (key: string, path: string, payload: object): Promise<Record<string, unknown>> => {
      let response: Response;
      for (let attempt = 0; ; attempt += 1) {
        if ((this.sessionCurrent && !await this.sessionCurrent()) || (this.maySend && !this.maySend()))
          throw new NotCharged("reauth_required", "generation authorization changed");
        try {
          response = await this.http(`https://api.openai.com/v1/${path}`, { method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify(payload), signal: AbortSignal.timeout(120_000) });
        } catch { throw new ModelFault("provider_failed", "transport outcome unknown; no automatic retry"); }
        const wait = response.status === 429 ? BACKOFF_MS[attempt] : undefined;
        if (wait === undefined) break;
        await this.sleep(wait);
        // Every preceding response was a definite 429 non-charge. If the
        // pinned credential was withdrawn while waiting, settle zero.
        try { key = await this.vault.resolve(this.tenantId, this.keyRef, "openai"); }
        catch (error) {
          if (error instanceof ModelFault) throw new NotCharged(error.code, error.message);
          throw new NotCharged("provider_failed", "could not verify the credential before retry");
        }
      }
      if (!response.ok) throw new (NOT_CHARGED.includes(response.status) ? NotCharged : ModelFault)(
        response.status === 401 ? "reauth_required" : "provider_failed", `OpenAI HTTP ${response.status}`);
      let parsed: unknown;
      try { parsed = await response.json(); }
      catch { throw new ModelFault("invalid_output", "invalid provider JSON"); }
      return object(parsed);
    };
    const input = { model: TERRA_MODEL, instructions: r.instructions, input: r.input };
    // Count the exact request first; do not estimate tokens from characters or use a client supplied cost.
    const preflightKey = await this.vault.resolve(this.tenantId, this.keyRef, "openai");
    const count = integer((await post(preflightKey, "responses/input_tokens", input)).input_tokens);
    if (count > 24_000) throw new ModelFault("invalid_input", "demo input token limit exceeded");
    const key = await this.vault.resolve(this.tenantId, this.keyRef, "openai");
    const attempt = await this.meter.runAttempt<ModelResult | NotCharged>({
      attemptId: "openai-generation:" + memberRequest, requestDigest,
      connectionId: this.binding?.connectionId, credentialVersion: this.binding?.credentialVersion,
    }, charge(count, r.maxOutputTokens), async () => {
      let result: Record<string, unknown>;
      try {
        result = await post(key, "responses", { ...input, reasoning: { effort: r.effort },
          max_output_tokens: r.maxOutputTokens, store: false, tools: [], service_tier: "default" });
      } catch (fault) {
        // A definite non-charge settles at $0 so the reservation is released; the fault is rethrown below.
        if (fault instanceof NotCharged) return { accountedUSD: 0, value: fault };
        throw fault;
      }
      if (result.status !== "completed" || result.error || typeof result.id !== "string")
        throw new ModelFault("provider_failed", "response did not complete");
      if (result.model !== TERRA_MODEL)
        throw new ModelFault("invalid_output", "model mismatch; no automatic fallback");
      const parts: string[] = [];
      if (!Array.isArray(result.output)) throw new ModelFault("invalid_output", "missing output");
      for (const item of result.output) {
        const message = object(item);
        if (message.type !== "message") continue;
        if (!Array.isArray(message.content)) throw new ModelFault("invalid_output", "invalid message");
        for (const entry of message.content) {
          const content = object(entry);
          if (content.type === "refusal") throw new ModelFault("invalid_output", "provider refused");
          if (content.type === "output_text" && typeof content.text === "string") parts.push(content.text);
        }
      }
      const text = parts.join("\n");
      if (!text.trim()) throw new ModelFault("invalid_output", "empty response");
      const usage = object(result.usage), inputTokens = integer(usage.input_tokens), outputTokens = integer(usage.output_tokens);
      const accountedUSD = charge(inputTokens, outputTokens);
      return { accountedUSD, value: { provider: "openai", model: TERRA_MODEL, effort: r.effort, text,
        receipt: { providerRequestId: result.id, inputTokens, outputTokens, accountedUSD, accounting: "conservative-upper-bound" } } };
    });
    if (attempt.kind === "replayed")
      throw new ModelFault("provider_failed", `OpenAI generation already admitted (${attempt.receipt.status}); no saved output`);
    if (attempt.value instanceof NotCharged) throw attempt.value;
    return attempt.value;
  }
}

// No DecisionPort implementation lives in this file. The Decider's backend is
// Perplexity `perplexity/pplx-decider-v1.3` via the OpenRouter Decisions API
// (docs/design/DECIDER_SKILL.md §0; decisions.tsv 2026-11-29 20:17 KST). A chat
// model route such as Terra must never be presented as the Decider: the former
// TerraDecisionAdapter (prompt imitation over ModelPort) was removed for that
// reason. Terra remains a general ModelPort route (TerraTestAdapter above).
