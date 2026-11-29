import { CAPABILITIES } from "../../contracts/src/plugin.js";
import type { ActionRegistration, ActionRequest, AuditPort, AuthContext, GatewayResult } from "../../contracts/src/gateway.js";

// The single action gateway (DESIGN §2.4): every plugin execution passes this gate.
// The audit record commits BEFORE dispatch; a refusal is recorded with its reason and
// dispatch never happens without a committed audit row.
export async function dispatchAction<I, O>(
  auth: AuthContext, request: ActionRequest<I>, action: ActionRegistration<I, O>,
  audit: AuditPort, now: () => string,
): Promise<GatewayResult<O>> {
  let reason = "allowed";
  try {
    if (request.actionId !== action.id || request.pluginId !== action.manifest.id) reason = "unregistered action";
    else if (!auth.tenantId || request.tenantId !== auth.tenantId || action.inputTenant(request.input) !== auth.tenantId
      || request.resourceRefs.some(r => r.tenantId !== auth.tenantId)) reason = "tenant mismatch";
    else if ([...action.capabilities, ...action.manifest.capabilities].some(c => !CAPABILITIES.includes(c))
      || action.capabilities.some(c => !action.manifest.capabilities.includes(c) || !auth.enabledCapabilities.includes(c)))
      reason = "capability denied";
  } catch { reason = "invalid action input"; }
  try {
    await audit.record({ requestId: request.requestId, tenantId: auth.tenantId, userId: auth.userId,
      actionId: request.actionId, pluginId: request.pluginId, outcome: reason === "allowed" ? "allowed" : "denied",
      reason, recordedAt: now() });
  } catch { return { ok: false, code: "audit_unavailable", reason: "dispatch requires committed audit" }; }
  if (reason !== "allowed") return { ok: false, code: "permission_denied", reason };
  try { return { ok: true, value: await action.execute(request.input) }; }
  catch { return { ok: false, code: "execution_failed", reason: "action failed; inspect its scoped status" }; }
}
