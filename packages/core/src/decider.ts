import type { Decision, DecisionPort, DecisionRequest } from "../../contracts/src/model.js";
import { PINNED_DECIDER_MODEL } from "../../contracts/src/provider-connection.js";

// Decider facade (C1). Facade only: `DecisionPort` remains the seam
// and the pinned model is perplexity/pplx-decider-v1.3 through the
// OpenRouter Decisions API. This facade makes no provider call of
// its own, writes no native adapter, claims no exact-path
// conformance, and never substitutes a chat model: a missing or
// failing port, or a choice outside the request allowlist, falls
// closed to a user choice. Any paid call behind the port is metered
// by the existing provider composition. SPEC-UNDECIDED: exact
// adapter error taxonomy; receipt verification against
// provider/model; timeout behavior; allowed-choice derivation from
// browser state; whether the facade receives a typed
// route-resolution receipt.

export type DeciderOutcome =
  | { readonly status: "decided"; readonly decision: Decision; readonly model: typeof PINNED_DECIDER_MODEL }
  | { readonly status: "user_choice_required"; readonly reason: "decider_unavailable" | "invalid_choice" };
export interface DeciderFacadeOptions {
  readonly port: DecisionPort | null;
  readonly allowedChoiceIds: readonly string[];
}
export async function decide(request: DecisionRequest, options: DeciderFacadeOptions): Promise<DeciderOutcome> {
  if (!options.port) return { status: "user_choice_required", reason: "decider_unavailable" };
  let decision: Decision;
  try { decision = await options.port.choose(request); }
  catch { return { status: "user_choice_required", reason: "decider_unavailable" }; }
  if (!options.allowedChoiceIds.includes(decision.choiceId) ||
      !request.choices.some(c => c.id === decision.choiceId))
    return { status: "user_choice_required", reason: "invalid_choice" };
  return { status: "decided", decision, model: PINNED_DECIDER_MODEL };
}
