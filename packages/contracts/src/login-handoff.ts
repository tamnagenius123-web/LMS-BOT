import type { BrowserSessionProof } from "./browser-takeover.js";

// School-login handoff (issue #833, "BA09-lite"). When automatic login
// verification or a collection round says the student must finish the
// school login themselves (needs_user_action, or the reauth_required
// collection fault), the gateway opens a handoff lease. The student
// finishes the login on the school site and asks to resume; the lease
// closes as resumed only after the existing connection verification
// succeeds. Defined once here; BA09 attaches its headed-browser session
// to the same lease through `attachment` and adds a resume proof kind,
// without changing these fields.

export const HANDOFF_REASONS = ["needs_user_action", "reauth_required"] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export const HANDOFF_STATES = ["open", "resumed", "expired", "cancelled"] as const;
export type HandoffState = (typeof HANDOFF_STATES)[number];

/** A deployment policy value, not a measured school-login duration. */
export const HANDOFF_LEASE_MS = 30 * 60 * 1000;

/** "pending": no application session exists yet (first connection attempt). */
export type HandoffOwner =
  | { readonly kind: "session"; readonly tenantId: string; readonly userId: string }
  | { readonly kind: "pending" };

/** Reserved for BA09: the headed-browser session attached to this lease. */
export interface HandoffAttachment {
  readonly kind: "headed-browser";
  readonly browserInstanceId: string;
  readonly controlEpoch: number;
}

export interface LoginHandoff {
  readonly handoffId: string;
  readonly owner: HandoffOwner;
  readonly reason: HandoffReason;
  /** The school's or verifier's reason, at most 500 characters; never credential material. */
  readonly detail: string;
  readonly openedAt: string;
  readonly deadline: string;
  /** Stored state; an open lease past its deadline reads as expired. */
  readonly state: HandoffState;
  readonly closedAt: string | null;
  readonly attachment: HandoffAttachment | null;
}

/** How the student proves the login is finished. The browser-session kind (BA09) is built by the gateway after its
 *  readbacks and is never accepted from a client: the public resume route parses credentials only. */
export type ResumeProof = { readonly kind: "credentials"; readonly loginId: string; readonly password: string } | BrowserSessionProof;

/** What the student's client sees; never the owner, the proof or credential material. */
export interface HandoffView {
  readonly state: HandoffState | "none";
  readonly handoffId: string | null;
  readonly reason: HandoffReason | null;
  readonly detail: string | null;
  readonly openedAt: string | null;
  readonly deadline: string | null;
  /** BA09: whether a headed browser is attached; never its instance id. */
  readonly browserAttached: boolean;
}
