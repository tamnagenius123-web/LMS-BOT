import type { z } from "zod";
import { takeoverLeaseSchema, type browserScopeSchema, type TakeoverLease } from "../../../packages/contracts/src/browser.js";
import type { AuthStateSlot, PortableAuthState } from "../../../packages/contracts/src/browser-auth-state.js";
import { TAKEOVER_LEASE_MS, type BrowserSessionProof } from "../../../packages/contracts/src/browser-takeover.js";
import type { LoginHandoff } from "../../../packages/contracts/src/login-handoff.js";
import { attachBrowser, handoffState, resumeWithBrowserProof } from "../../../packages/core/src/login-handoff.js";
import type { BrowserAuthStateStore } from "../../../packages/vault/src/browser-auth-state.js";

export { TAKEOVER_LEASE_MS };
type BrowserScope = z.infer<typeof browserScopeSchema>;

// BA09 human takeover as a control transition (BROWSER_AGENT_DESIGN_ADDENDUM
// section 8), on the #833 handoff lease. The browser side is a port: the
// runtime's headed Chromium and its private noVNC relay sit behind it, and no
// VNC or CDP endpoint is ever returned to a client.
// 1. Ownership is checked before anything touches the browser.
// 2. Bot admission closes and the control epoch is invalidated (epoch + 1).
// 3. Actual in-flight driver effects drain. An unknown outcome is
//    "recovering": control is never transferred blindly.
// 4. One expiring lease bound to principal, task, browser instance and
//    request; only then human input is enabled, and the lease attaches to
//    the handoff.
// 5. Return: human input is revoked and drained, a fresh observation and the
//    positive service probe must pass, supported auth state is captured
//    (BA06), and a final observation follows because export can navigate.
//    Only then a new bot epoch is issued and the resume proof produced.
// Expiry, browser loss, failed probe or another student never resume work.
// Live headed-browser proof against SSU stays open until BA11 evidence.

export interface TakeoverControlPort {
  closeAdmission(newEpoch: number): Promise<void>;
  drainDriver(): Promise<"quiescent" | "unknown">;
  grantHumanInput(lease: TakeoverLease): Promise<void>;
  revokeHumanInput(): Promise<"drained" | "unknown">;
  observe(): Promise<{ observationId: string } | null>;
  probeService(): Promise<"passed" | "failed">;
  captureAuthState(): Promise<"committed" | "unsupported" | "failed">;
}

export interface Principal { tenantId: string; userId: string }

export type TakeoverSession =
  | { phase: "human_control"; handoff: LoginHandoff; scope: BrowserScope; lease: TakeoverLease; botEpoch: number }
  | { phase: "recovering" | "awaiting_auth"; reason: string }
  | { phase: "refused"; reason: "not_owner" | "handoff_not_open" };
export type ReturnResult =
  | { phase: "resumed"; botEpoch: number; proof: BrowserSessionProof; observationId: string; handoff: LoginHandoff;
      authState: "committed" | "unsupported" | "failed" }
  | Exclude<TakeoverSession, { phase: "human_control" }>;

const owns = (auth: Principal, handoff: LoginHandoff, scope: BrowserScope) =>
  handoff.owner.kind === "session" && handoff.owner.tenantId === auth.tenantId && handoff.owner.userId === auth.userId
  && scope.tenantId === auth.tenantId && scope.userId === auth.userId;

export async function beginTakeover(input: { auth: Principal; handoff: LoginHandoff; scope: BrowserScope;
  browserInstanceId: string; botEpoch: number; requestId: string; leaseId: string; nowMs: number },
  port: TakeoverControlPort): Promise<TakeoverSession> {
  const { auth, handoff, scope, nowMs } = input;
  if (!owns(auth, handoff, scope)) return { phase: "refused", reason: "not_owner" };
  if (handoffState(handoff, nowMs) !== "open") return { phase: "refused", reason: "handoff_not_open" };
  const epoch = input.botEpoch + 1;
  const attached = attachBrowser(handoff, { kind: "headed-browser", browserInstanceId: input.browserInstanceId, controlEpoch: epoch }, nowMs);
  if (!attached.ok) return { phase: "refused", reason: "handoff_not_open" };
  await port.closeAdmission(epoch);
  if (await port.drainDriver() !== "quiescent") return { phase: "recovering", reason: "driver effects did not drain: outcome unknown" };
  const lease = takeoverLeaseSchema.parse({ ...scope, browserInstanceId: input.browserInstanceId, controlEpoch: epoch,
    requestId: input.requestId, leaseId: input.leaseId, expiresAt: new Date(nowMs + TAKEOVER_LEASE_MS).toISOString() });
  await port.grantHumanInput(lease);
  return { phase: "human_control", scope, lease, botEpoch: epoch, handoff: attached.handoff };
}

export async function returnControl(input: { auth: Principal; session: Extract<TakeoverSession, { phase: "human_control" }>; nowMs: number },
  port: TakeoverControlPort): Promise<ReturnResult> {
  const { auth, session, nowMs } = input;
  if (!owns(auth, session.handoff, session.scope)) return { phase: "refused", reason: "not_owner" };
  const revoked = await port.revokeHumanInput(); // always revoke, even on expiry
  if (nowMs >= Date.parse(session.lease.expiresAt)) return { phase: "awaiting_auth", reason: "takeover lease expired: a new takeover is required" };
  if (revoked !== "drained") return { phase: "recovering", reason: "human input did not drain" };
  if (!await port.observe()) return { phase: "recovering", reason: "browser lost: no fresh observation" };
  if (await port.probeService() !== "passed") return { phase: "awaiting_auth", reason: "service probe failed: the school login is not established" };
  const authState = await port.captureAuthState();
  const final = await port.observe(); // export can navigate: re-observe before any bot action
  if (!final) return { phase: "recovering", reason: "browser lost: no fresh observation" };
  const proof: BrowserSessionProof = { kind: "browser-session", browserInstanceId: session.lease.browserInstanceId,
    controlEpoch: session.lease.controlEpoch, probe: "passed" };
  const closed = resumeWithBrowserProof(session.handoff, proof, nowMs);
  if (!closed.ok) return { phase: "awaiting_auth", reason: `handoff lease cannot resume: ${closed.reason}` };
  return { phase: "resumed", botEpoch: session.botEpoch + 1, observationId: final.observationId, authState, proof, handoff: closed.handoff };
}

// Restore first (design section 7 steps 2-4): only BA06 state bound to the
// current credential fingerprint is imported, and a restore counts only if
// the independent service probe then passes. Otherwise takeover is required.
export async function restoreBeforeTakeover(input: { store: BrowserAuthStateStore; slot: AuthStateSlot; format: string;
  driverRevision: string; importState: (state: PortableAuthState) => Promise<boolean>; probeService: () => Promise<"passed" | "failed"> }):
  Promise<{ outcome: "restored" } | { outcome: "takeover_required"; reason: string }> {
  const restored = input.store.restore(input.slot, { format: input.format, driverRevision: input.driverRevision });
  if (restored.status !== "restored")
    return { outcome: "takeover_required", reason: `no usable auth state: ${restored.status === "absent" ? "absent" : restored.reason}` };
  if (!await input.importState(restored.state)) return { outcome: "takeover_required", reason: "the browser did not load the restored state" };
  return await input.probeService() === "passed" ? { outcome: "restored" }
    : { outcome: "takeover_required", reason: "restored state did not pass the service probe" };
}
