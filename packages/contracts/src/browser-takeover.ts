import type { TakeoverLease } from "./browser.js";

// BA09 human takeover contract (BROWSER_AGENT_DESIGN_ADDENDUM section 8).
// Takeover rides on the #833 login-handoff lease (login-handoff.ts): the
// headed browser attaches through HandoffAttachment, and a returned takeover
// resumes the lease with this proof. The gateway builds the proof only after
// it has read back driver quiescence, revoked and drained human input, taken
// a fresh observation and passed the positive service/identity probe; a
// client never supplies it.

export interface BrowserSessionProof {
  readonly kind: "browser-session";
  readonly browserInstanceId: string;
  readonly controlEpoch: number;
  readonly probe: "passed";
}

/** Absolute takeover lease (design section 8: "10-minute absolute takeover lease [Inferred]"); a policy value, not a measured login time. */
export const TAKEOVER_LEASE_MS = 10 * 60 * 1000;

/** The browser side of a takeover. The runtime implements it over the BA05 driver and the private headed display; the gateway
 *  drives it. No VNC or CDP endpoint crosses this port. */
export interface TakeoverControlPort {
  closeAdmission(newEpoch: number): Promise<void>;
  drainDriver(): Promise<"quiescent" | "unknown">;
  grantHumanInput(lease: TakeoverLease): Promise<void>;
  revokeHumanInput(): Promise<"drained" | "unknown">;
  observe(): Promise<{ observationId: string } | null>;
  probeService(): Promise<"passed" | "failed">;
  captureAuthState(): Promise<"committed" | "unsupported" | "failed">;
}
