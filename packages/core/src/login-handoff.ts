import {
  HANDOFF_LEASE_MS, type HandoffOwner, type HandoffReason, type HandoffState, type LoginHandoff,
} from "../../contracts/src/login-handoff.js";

// Handoff lease rules (issue #833). Pure functions over an explicit
// clock. An open lease is reused by a repeated outcome; a lease past its
// deadline is expired and never resumed; resume closes the lease only
// on a verified outcome, and an unverified outcome leaves it open so the
// student can try again before the deadline.

export type HandoffRefusal = "not_open" | "expired";
export type HandoffResult = { readonly ok: true; readonly handoff: LoginHandoff } | { readonly ok: false; readonly reason: HandoffRefusal };

const iso = (ms: number) => new Date(ms).toISOString();

export function handoffState(handoff: LoginHandoff, nowMs: number): HandoffState {
  return handoff.state === "open" && nowMs >= Date.parse(handoff.deadline) ? "expired" : handoff.state;
}

export function openHandoff(
  existing: LoginHandoff | null,
  input: { handoffId: string; owner: HandoffOwner; reason: HandoffReason; detail: string; nowMs: number },
): LoginHandoff {
  if (existing && handoffState(existing, input.nowMs) === "open") return existing;
  if (!input.handoffId) throw new Error("a handoff id is required");
  return {
    handoffId: input.handoffId, owner: input.owner, reason: input.reason, detail: input.detail.slice(0, 500),
    openedAt: iso(input.nowMs), deadline: iso(input.nowMs + HANDOFF_LEASE_MS),
    state: "open", closedAt: null, attachment: null,
  };
}

function closeable(handoff: LoginHandoff, nowMs: number): HandoffRefusal | null {
  const state = handoffState(handoff, nowMs);
  return state === "open" ? null : state === "expired" ? "expired" : "not_open";
}

export function resumeHandoff(handoff: LoginHandoff, outcome: { verified: boolean }, nowMs: number): HandoffResult {
  const refusal = closeable(handoff, nowMs);
  if (refusal) return { ok: false, reason: refusal };
  if (!outcome.verified) return { ok: true, handoff };
  return { ok: true, handoff: { ...handoff, state: "resumed", closedAt: iso(nowMs) } };
}

export function cancelHandoff(handoff: LoginHandoff, nowMs: number): HandoffResult {
  const refusal = closeable(handoff, nowMs);
  if (refusal) return { ok: false, reason: refusal };
  return { ok: true, handoff: { ...handoff, state: "cancelled", closedAt: iso(nowMs) } };
}
