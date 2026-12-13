import type { TakeoverLease } from "../../contracts/src/browser.js";
import type { AuthStateSlot } from "../../contracts/src/browser-auth-state.js";
import type { TakeoverControlPort } from "../../contracts/src/browser-takeover.js";
import type { BrowserAuthStateStore } from "../../vault/src/browser-auth-state.js";
import { exportAuthState } from "./browser-auth-bridge.js";
import type { BrowserDriver, DriverResult } from "./browser-driver.js";

// BA09 runtime side of a takeover (BROWSER_AGENT_DESIGN_ADDENDUM section 8),
// over the BA05 driver. Synthetic and loopback-proven only: the private
// headed display and its noVNC relay call acceptHumanInput() per input event,
// and no VNC or CDP endpoint leaves the runtime.
// - Bot operations carry the control epoch they were admitted under. After
//   closeAdmission every bot operation is refused, and after reopenAdmission
//   only the new epoch is accepted: queued decisions from before takeover die.
// - drainDriver waits for the actual in-flight driver effect (the driver's own
//   one-effect queue); if it outlives the bound the outcome is "unknown".
// - Human input is relayed only under the granted, unexpired lease.
// - captureAuthState exports through the BA06 bridge and commits compare-and-
//   swap against the current revision, bound to the credential fingerprint.

export interface RuntimeTakeoverOptions {
  driver: BrowserDriver; epoch: number; scratchRoot: string; allowedOrigins: readonly string[]; drainTimeoutMs: number; now: () => number;
  probe: () => Promise<"passed" | "failed">;
  auth: { store: BrowserAuthStateStore; slot: AuthStateSlot; expectedFingerprint: string; format: string; driverRevision: string; ttlMs: number } | null;
}

export class RuntimeTakeoverControl implements TakeoverControlPort {
  private epoch: number;
  private admissionOpen = true;
  private lease: TakeoverLease | null = null;
  private humanInFlight = 0;

  constructor(private readonly o: RuntimeTakeoverOptions) { this.epoch = o.epoch; }

  /** The bot's only way to the driver while takeover is possible. */
  botPerform(epoch: number, operation: unknown): Promise<DriverResult> {
    if (!this.admissionOpen || epoch !== this.epoch)
      return Promise.resolve({ ok: false, code: "operation_not_allowed", reason: "bot admission is closed for takeover" });
    return this.o.driver.perform(operation);
  }

  async closeAdmission(newEpoch: number): Promise<void> { this.admissionOpen = false; this.epoch = newEpoch; }

  reopenAdmission(newEpoch: number): void {
    if (this.lease) throw new Error("human control is still granted");
    this.epoch = newEpoch; this.admissionOpen = true;
  }

  async drainDriver(): Promise<"quiescent" | "unknown"> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<"unknown">(resolve => { timer = setTimeout(() => resolve("unknown"), this.o.drainTimeoutMs); });
    try { return await Promise.race([this.o.driver.exclusive(async () => "quiescent" as const), bound]); }
    finally { clearTimeout(timer); }
  }

  async grantHumanInput(lease: TakeoverLease): Promise<void> {
    if (this.admissionOpen) throw new Error("bot admission must be closed before human control");
    this.lease = lease;
  }

  /** Called by the display relay for each human input event; false means drop the event. */
  acceptHumanInput(leaseId: string): boolean {
    const l = this.lease;
    return !!l && l.leaseId === leaseId && this.o.now() < Date.parse(l.expiresAt);
  }

  /** The relay brackets each forwarded event so revocation can drain it. */
  async relay<T>(leaseId: string, forward: () => Promise<T>): Promise<T | null> {
    if (!this.acceptHumanInput(leaseId)) return null;
    this.humanInFlight++;
    try { return await forward(); } finally { this.humanInFlight--; }
  }

  async revokeHumanInput(): Promise<"drained" | "unknown"> {
    this.lease = null;
    const until = this.o.now() + this.o.drainTimeoutMs;
    while (this.humanInFlight > 0 && this.o.now() < until) await new Promise(r => setTimeout(r, 10));
    return this.humanInFlight === 0 ? "drained" : "unknown";
  }

  async observe(): Promise<{ observationId: string } | null> {
    const seen = await this.o.driver.perform({ op: "observe" });
    return seen.ok && seen.op === "observe" ? { observationId: seen.observation.observationId } : null;
  }

  probeService(): Promise<"passed" | "failed"> { return this.o.probe(); }

  async captureAuthState(): Promise<"committed" | "unsupported" | "failed"> {
    const a = this.o.auth;
    if (!a) return "unsupported";
    const exported = await exportAuthState(this.o.driver, this.o.scratchRoot, this.o.allowedOrigins);
    if (!exported.ok) return exported.reason === "format_changed" ? "unsupported" : "failed";
    const prior = a.store.restore(a.slot, { format: a.format, driverRevision: a.driverRevision });
    const committed = a.store.commit(a.slot, { expectedFingerprint: a.expectedFingerprint,
      previousAuthRevision: prior.status === "restored" ? prior.authRevision : null, state: exported.state,
      format: a.format, driverRevision: a.driverRevision, expiresAt: new Date(this.o.now() + a.ttlMs).toISOString() });
    return committed.status === "committed" ? "committed" : "failed";
  }
}
