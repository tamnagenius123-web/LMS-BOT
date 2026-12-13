export type ReasoningEffort = "low" | "medium" | "high";
// "ssu-baze" is the SSU BAZE gateway's own identity (BK01): a BAZE call is
// never reported as a direct OpenAI call. Sign in with ChatGPT is NOT a
// ProviderId — it is a distinct connection kind whose result provider
// remains "openai" (see provider-connection.ts). "google" (GW01) names
// the Google Workspace connection family: it serves no model route at
// all — the BK01 capability matrix refuses all three for its kind.
export type ProviderId = "openai" | "anthropic" | "openrouter" | "ssu-baze" | "google";
export type TaskKind = "daily-chat" | "route-choice" | "notice-extract" | "study-outline" | "study-unit" | "study-final"
  | "paper-translate" | "figure-explain" // SK10
  | "summary-notes" // SK04
  | "exam-prep" // SK05
  | "form-draft" // SK14
  | "notebook-answer"; // MY07.3
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export interface ModelRequest {
  tenantId: string; requestId: string; task: TaskKind; effort: ReasoningEffort;
  instructions: string; input: string; maxOutputTokens: number;
}
export interface ModelResult {
  provider: ProviderId; model: string; effort: ReasoningEffort; text: string;
  receipt: { providerRequestId: string; inputTokens: number; outputTokens: number;
    accountedUSD: number; accounting: "conservative-upper-bound" };
  settled?: SettledCallCost;
}
// MR05: the observation derived from this call's settled BK04 receipt, attached where the receipt lives
// (the per-user secret DO). Only derived figures cross that boundary, never key material or account ids;
// absent when no settled receipt could be matched (the cost is then unknown, never zero).
export interface SettledCallCost {
  route: import("./model-routing.js").RoutingRoute; settledUSD: number;
  native: { amount: number; unit: string } | null; inputTokens: number; outputTokens: number;
}
export interface ModelPort { generate(request: ModelRequest): Promise<ModelResult> }
export interface Choice { id: string; description: string }
export interface DecisionRequest {
  tenantId: string; requestId: string; state: Json; question: string; choices: readonly Choice[];
}
export interface Decision { choiceId: string; rationale: string; receipt: ModelResult["receipt"] }
export interface DecisionPort { choose(request: DecisionRequest): Promise<Decision> }
export interface KeyVaultPort { resolve(tenantId: string, keyRef: string, provider: ProviderId): Promise<string> }
export interface Metered<T> { value: T; accountedUSD: number }
// One shared per-user meter for generation and speech; implementations debit before awaiting I/O.
export interface PaidMeter { run<T>(boundUSD: number, call: () => Promise<Metered<T>>): Promise<T> }
export const ROUTES: Readonly<Record<TaskKind, ReasoningEffort>> = {
  "daily-chat": "low", "route-choice": "low", "notice-extract": "medium",
  "study-outline": "high", "study-unit": "medium", "study-final": "high",
  "paper-translate": "medium", "figure-explain": "medium", "summary-notes": "medium",
  "exam-prep": "medium", "form-draft": "medium", "notebook-answer": "medium",
};
export class ModelFault extends Error {
  constructor(public readonly code: "invalid_input" | "reauth_required" | "provider_failed" |
    "invalid_output" | "budget_wait" | "speech_provider_required", message: string) { super(message); }
}
// The meter refused because another paid call holds the reservation — not because the cap is spent.
// Still a `budget_wait` (nothing may be dispatched), but a caller can report the two apart.
export class PaidCallActive extends ModelFault {
  constructor() { super("budget_wait", "paid call active"); }
}
// BK11.1 / U88: how long a student is asked to wait before trying again while another generation holds the reservation.
// A bounded re-check, not a promise that the other generation has finished.
export const PAID_CALL_RECHECK_SECONDS = 20;
// BK11.1: the student's own gateway key was refused for a reason the student can act on: its credits are used up
// (402) or its rate limit was hit (429, or the member window before dispatch). Still a `budget_wait` refusal at zero
// charge; `limit` is the typed reason the routes report, never the provider's own message.
// U113: today's paid total would pass the daily cap (BK04.1). Still a `budget_wait` refusal before dispatch, so every
// caller that only reads the code behaves as before; a route can name the cap and the counter's next day instead.
export class DailyCapReached extends ModelFault {
  constructor() { super("budget_wait", "daily model plus STT cap reached"); }
}
export type OwnKeyLimit = "credits_exhausted" | "rate_limited";
export class OwnKeyLimited extends ModelFault {
  constructor(public readonly limit: OwnKeyLimit) { super("budget_wait", "own key " + limit); }
}
// A paid call may have reached the provider before an unexpected error (TF01). Callers still stop as on
// `budget_wait` (nothing more may be dispatched), but the attempt is not a pre-dispatch refusal: its run is recorded.
export class PaidOutcomeUnknown extends ModelFault {
  constructor() { super("budget_wait", "paid call outcome unknown"); }
}
