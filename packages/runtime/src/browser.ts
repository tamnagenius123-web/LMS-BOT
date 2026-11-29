import type { ActionRegistration, AuditPort, AuthContext, GatewayResult } from "../../contracts/src/gateway.js";
import type { PluginManifest } from "../../contracts/src/plugin.js";
import { dispatchAction } from "../../core/src/action-gateway.js";
import { hashValue } from "../../core/src/collection.js";
import { probeTools } from "./dispatcher.js";

// Browser handles (B02.5 proof: "same-user browser handle stays scoped").
// A handle is issued to exactly one (tenant, user). Presenting another user's
// handle is refused BEFORE the gateway and the refusal is written to the same
// AuditPort the gateway commits to, so misuse leaves the same audit trail as
// any other denied action. A valid presentation dispatches through the single
// action gateway (DESIGN §2.4) like every other action.
export interface BrowserHandle { handleId: string; tenantId: string; userId: string }

export class BrowserHandleRegistry {
  private seq = 0;
  private readonly handles = new Map<string, BrowserHandle>();
  issue(tenantId: string, userId: string): BrowserHandle {
    const handle: BrowserHandle = { handleId: `bh-${++this.seq}`, tenantId, userId };
    this.handles.set(handle.handleId, handle);
    return handle;
  }
  owner(handleId: string): BrowserHandle | null {
    return this.handles.get(handleId) ?? null;
  }
}

export interface BrowserOpenInput { tenantId: string; handleId: string; url: string }
export interface BrowserOpenOutput { status: "accepted" | "capability_absent"; browserBinary: string | null }

const manifest: PluginManifest = {
  id: "runtime", version: "0.1.0", contractVersion: "1",
  inputs: ["BrowserHandle"], outputs: ["BrowserSession"], capabilities: ["read-source"],
  stages: { open: { kind: "code" } },
};

const OPEN_KEYS: ReadonlySet<string> = new Set(["tenantId", "handleId", "url"]);
const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
// Exact shape only, like every registration: an unknown key is a refusal, not something to ignore.
export function isBrowserOpenInput(value: unknown): value is BrowserOpenInput {
  const input = fields(value);
  return !!input && Object.keys(input).every(key => OPEN_KEYS.has(key))
    && text(input.tenantId) && text(input.handleId) && text(input.url);
}

export function browserOpenAction(): ActionRegistration<BrowserOpenInput, BrowserOpenOutput> {
  return {
    id: "runtime.browser-open", manifest, capabilities: ["read-source"],
    validateInput: isBrowserOpenInput,
    inputTenant: input => input.tenantId,
    // Placeholder capability: validates the handle scope and reports whether a
    // browser binary exists for the session layer; real page sessions belong
    // to the collector units, not to this runtime unit.
    execute: async () => {
      const browser = probeTools().find(t => t.tool === "browser")!;
      return browser.present
        ? { status: "accepted", browserBinary: browser.binary }
        : { status: "capability_absent", browserBinary: null };
    },
  };
}

export async function dispatchBrowserOpen(
  deps: { registry: BrowserHandleRegistry; audit: AuditPort; now: () => string },
  auth: AuthContext, request: { requestId: string; handleId: string; url: string },
): Promise<GatewayResult<BrowserOpenOutput>> {
  const owner = deps.registry.owner(request.handleId);
  if (!owner || owner.tenantId !== auth.tenantId || owner.userId !== auth.userId) {
    try {
      // Same hash the gateway would commit for this request, so the denial row
      // and a later dispatch of the same request id agree on the payload.
      const requestHash = await hashValue(["runtime.browser-open", "runtime", auth.tenantId, [],
        { tenantId: auth.tenantId, handleId: request.handleId, url: request.url }]);
      await deps.audit.record({ requestId: request.requestId, tenantId: auth.tenantId, userId: auth.userId,
        actionId: "runtime.browser-open", pluginId: "runtime", requestHash, outcome: "denied",
        reason: "browser handle not scoped to caller", recordedAt: deps.now() });
    } catch { return { ok: false, code: "audit_unavailable", reason: "dispatch requires committed audit" }; }
    return { ok: false, code: "permission_denied", reason: "browser handle not scoped to caller" };
  }
  return dispatchAction(auth, {
    actionId: "runtime.browser-open", pluginId: "runtime", tenantId: auth.tenantId,
    requestId: request.requestId, resourceRefs: [],
    input: { tenantId: auth.tenantId, handleId: request.handleId, url: request.url },
  }, browserOpenAction(), deps.audit, deps.now);
}
