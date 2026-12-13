// DP04.27: a generation refused because of the student's own AI key, the same way on every generating route
// (assignment drafts, agent proposals). reauth_required names the key: BAZE answers a revoked or invalid key with 401,
// and the provider factory finds the credential missing or rotated. budget_wait does not: paidReply also uses it for
// every refusal before dispatch, so it stays the route's 503. PaidCallActive is another call holding the reservation.
import { ModelFault, PaidCallActive } from "../../../packages/contracts/src/model.js";

export const OWN_KEY_REFUSED_STATUS = 424;
export type OwnKeyRefusal = "reauth_required";

export function ownKeyRefusal(error: unknown): OwnKeyRefusal | null {
  return error instanceof ModelFault && !(error instanceof PaidCallActive) && error.code === "reauth_required" ? error.code : null;
}

/** The body every generating route answers with OWN_KEY_REFUSED_STATUS. */
export const ownKeyRefusedBody = (reason: OwnKeyRefusal) => ({ code: "ai_key_refused", reason });
