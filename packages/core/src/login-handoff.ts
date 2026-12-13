import type { BrowserSessionProof } from "../../contracts/src/browser-takeover.js";
import {
  HANDOFF_LEASE_MS, type HandoffAttachment, type HandoffOwner, type HandoffReason, type HandoffState, type LoginHandoff,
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

// BA09: attach the headed browser granted to the student. Only an open,
// unexpired lease takes one; another browser is refused; the same browser
// at the same or a higher control epoch is an idempotent retry of the grant.
export type AttachResult = { readonly ok: true; readonly handoff: LoginHandoff }
  | { readonly ok: false; readonly reason: HandoffRefusal | "other_browser" | "stale_epoch" };

export function attachBrowser(handoff: LoginHandoff, attachment: HandoffAttachment, nowMs: number): AttachResult {
  const refusal = closeable(handoff, nowMs);
  if (refusal) return { ok: false, reason: refusal };
  const current = handoff.attachment;
  if (current && current.browserInstanceId !== attachment.browserInstanceId) return { ok: false, reason: "other_browser" };
  if (current && attachment.controlEpoch < current.controlEpoch) return { ok: false, reason: "stale_epoch" };
  if (current && attachment.controlEpoch === current.controlEpoch) return { ok: true, handoff };
  return { ok: true, handoff: { ...handoff, attachment: { ...attachment } } };
}

// BA09: a returned takeover closes the lease only when the gateway-built
// proof names the attached browser at the attached control epoch.
export function resumeWithBrowserProof(handoff: LoginHandoff, proof: BrowserSessionProof, nowMs: number):
  { readonly ok: true; readonly handoff: LoginHandoff } | { readonly ok: false; readonly reason: HandoffRefusal | "proof_mismatch" } {
  const refusal = closeable(handoff, nowMs);
  if (refusal) return { ok: false, reason: refusal };
  const a = handoff.attachment;
  if (!a || proof.probe !== "passed" || a.browserInstanceId !== proof.browserInstanceId || a.controlEpoch !== proof.controlEpoch)
    return { ok: false, reason: "proof_mismatch" };
  return resumeHandoff(handoff, { verified: true }, nowMs);
}
