// DP04.27: a generation refused because of the student's own AI key, the same way on every generating route
// (assignment drafts, agent proposals). reauth_required names the key: BAZE answers a revoked or invalid key with 401,
// and the provider factory finds the credential missing or rotated. A plain budget_wait does not: paidReply also uses
// it for every refusal before dispatch (the daily cap included, BK04.1), so it stays the route's 503.
// BK11.1: the outcomes the student can act on are typed apart. Used-up credits (OwnKeyLimited "credits_exhausted")
// are the key's problem like a revoked key: 424, no retry. The gateway's rate limit (OwnKeyLimited "rate_limited")
// and another generation holding the paid reservation (PaidCallActive, e.g. another tab) are a bounded wait: 429
// with the seconds to wait. Only the typed reason leaves the gateway, never a provider message.
import { ModelFault, OwnKeyLimited, PAID_CALL_RECHECK_SECONDS, PaidCallActive } from "../../../packages/contracts/src/model.js";
import { BAZE_MEASURED_RULE } from "../../../packages/contracts/src/baze-pricing.js";
import { nextBillingDayStart } from "./durable/student-payer-binding.js";

export const OWN_KEY_REFUSED_STATUS = 424;
export const OWN_KEY_WAIT_STATUS = 429;
// U113: key_missing is no key saved at all (and no other funding): the draft route reads the key's state to say so.
export type OwnKeyRefusal = "reauth_required" | "credits_exhausted" | "key_missing";
export type OwnKeyWait = "rate_limited" | "busy_elsewhere";
export type OwnKeyOutcome = OwnKeyRefusal | OwnKeyWait;
// The rate limit's own window (BAZE_MEASURED_RULE: 120 requests / 60 s per member) is the longest the limit can last.
// Another generation is bounded by PAID_CALL_RECHECK_SECONDS, a re-check, not a promise it has finished.
const WAIT_SECONDS: Readonly<Record<OwnKeyWait, number>> = {
  rate_limited: BAZE_MEASURED_RULE.rateLimitWindowSeconds, busy_elsewhere: PAID_CALL_RECHECK_SECONDS };

export function ownKeyRefusal(error: unknown): OwnKeyOutcome | null {
  if (error instanceof PaidCallActive) return "busy_elsewhere";
  if (error instanceof OwnKeyLimited) return error.limit;
  return error instanceof ModelFault && error.code === "reauth_required" ? error.code : null;
}

/** The status and body every generating route answers an own-key outcome with. */
export function ownKeyReply(outcome: OwnKeyOutcome): { status: number; body: Record<string, unknown> } {
  return outcome === "reauth_required" || outcome === "credits_exhausted" || outcome === "key_missing"
    ? { status: OWN_KEY_REFUSED_STATUS, body: { code: "ai_key_refused", reason: outcome } }
    : { status: OWN_KEY_WAIT_STATUS, body: { code: "ai_generation_wait", reason: outcome, retryAfterSeconds: WAIT_SECONDS[outcome] } };
}

/** U113: a generation refused at the daily cap (DailyCapReached, before dispatch): 429 with the instant the paid
 *  counter's own billing day next begins, when the cap is free again. Not a retry hint in seconds: nothing changes
 *  before then. */
export function dailyCapReply(now: number): { status: 429; body: { code: "daily_cap_reached"; resetsAt: string } } {
  return { status: OWN_KEY_WAIT_STATUS as 429, body: { code: "daily_cap_reached", resetsAt: nextBillingDayStart(now) } };
}
