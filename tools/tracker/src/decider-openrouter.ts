import type { Decision, DecisionPort, DecisionRequest } from "../../../packages/contracts/src/model.js";

// Live DecisionPort for the tracker's residual Decider: the OpenRouter
// Decisions API (POST /api/alpha/decisions). The model is pinned to the
// perplexity/pplx-decider-v1.3 line; the owner approved the `:free` route
// on 2026-11-30 because the unsuffixed route returns 404 on this account
// (both measured that day; the :free route resolved to
// perplexity/pplx-decider-v1.3-20261112). Nothing here substitutes another
// model: a resolved model outside the pinned line is a rejection, not a
// fallback (DECIDER_SKILL §2.4, §4).
//
// The response is validated before anything acts on it: the choice must be
// one of the request's candidates, probabilities must be finite in [0, 1],
// the chosen option must clear the probability floor (otherwise unsettled,
// i.e. no action), and the provider's usage must be present — the spend
// ledger settles from that usage, never from an estimate. The rationale is
// written by this code from the typed answer; the model writes none.
// The API key is supplied by the caller (a surrogate the egress proxy
// swaps, as in scripts/run-live-openrouter-speech.py) and is never logged.

export interface DecisionsRoute {
  readonly endpoint: string;
  /** Model string sent on the wire (owner-approved route). */
  readonly route: string;
  /** Pinned model line the resolved model must belong to. */
  readonly pinLine: string;
  /** The chosen option's probability must reach this, else no decision. */
  readonly minChoiceProbability: number;
  readonly timeoutMs: number;
}

export class DeciderResponseError extends Error {
  constructor(readonly code: "HTTP_ERROR" | "MALFORMED" | "MODEL_MISMATCH" | "UNKNOWN_CHOICE" | "INVALID_PROBABILITY" | "UNSETTLED" | "INCOMPLETE_RECEIPT", detail: string) {
    super(`${code}: ${detail}`);
  }
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const prob = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

export function belongsToPinLine(resolved: string, pinLine: string): boolean {
  return resolved === pinLine || resolved.startsWith(pinLine + "-");
}

export class OpenRouterDecisionsPort implements DecisionPort {
  lastResolvedModel: string | null = null;

  constructor(
    private readonly route: DecisionsRoute,
    private readonly apiKey: string,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
  ) {}

  async choose(request: DecisionRequest): Promise<Decision> {
    const body = JSON.stringify({
      model: this.route.route,
      state: request.state,
      questions: { choice: { type: "choice", instructions: request.question, criteria: Object.fromEntries(request.choices.map((c) => [c.id, c.description])) } },
    });
    const res = await this.fetchImpl(this.route.endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(this.route.timeoutMs),
    });
    if (!res.ok) throw new DeciderResponseError("HTTP_ERROR", `status ${res.status}`);
    const json: unknown = await res.json();
    if (!isRecord(json) || typeof json.model !== "string" || !isRecord(json.answers) || !isRecord(json.usage)) throw new DeciderResponseError("MALFORMED", "missing model/answers/usage");
    if (!belongsToPinLine(json.model, this.route.pinLine)) throw new DeciderResponseError("MODEL_MISMATCH", json.model);
    const answer = json.answers.choice;
    if (!isRecord(answer) || answer.type !== "choice" || typeof answer.choice !== "string" || !isRecord(answer.probabilities)) throw new DeciderResponseError("MALFORMED", "choice answer");
    const ids = new Set(request.choices.map((c) => c.id));
    if (!ids.has(answer.choice)) throw new DeciderResponseError("UNKNOWN_CHOICE", answer.choice);
    for (const [id, p] of Object.entries(answer.probabilities)) {
      if (!ids.has(id) || !prob(p)) throw new DeciderResponseError("INVALID_PROBABILITY", id);
    }
    const p = answer.probabilities[answer.choice];
    if (!prob(p) || p < this.route.minChoiceProbability) throw new DeciderResponseError("UNSETTLED", `p=${String(p)}`);
    const { input_tokens: inTok, output_tokens: outTok, cost } = json.usage;
    if (typeof inTok !== "number" || typeof outTok !== "number" || typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) {
      throw new DeciderResponseError("INCOMPLETE_RECEIPT", "usage");
    }
    this.lastResolvedModel = json.model;
    return {
      choiceId: answer.choice,
      rationale: `Decider chose ${answer.choice} with probability ${p.toFixed(3)} (${json.model})`,
      receipt: { providerRequestId: typeof json.id === "string" ? json.id : "", inputTokens: inTok, outputTokens: outTok, accountedUSD: cost, accounting: "conservative-upper-bound" },
    };
  }
}
