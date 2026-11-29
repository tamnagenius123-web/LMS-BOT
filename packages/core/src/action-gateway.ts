import type { ActionRegistration, ActionRequest, AuditEntry, AuditPort, AuthContext, GatewayResult } from "../../contracts/src/gateway.js";
import { hashValue } from "./collection.js";
import { exactCapabilities } from "./plugin-registry.js";

// Never the message: an error text can carry a credential or user data into the audit store.
function failureLabel(error: unknown): string {
  if (!(error instanceof Error)) return "non-error throw";
  return "code" in error && typeof error.code === "string" ? `${error.name}/${error.code}` : error.name;
}

// User binding (F1-R10): the declared input user, or — undeclared — the input's own userId field.
function namesOtherUser<I, O>(action: ActionRegistration<I, O>, input: I, userId: string): boolean {
  if (action.inputUser) return action.inputUser(input) !== userId;
  return typeof input === "object" && input !== null && Object.hasOwn(input, "userId")
    && (input as { userId?: unknown }).userId !== userId;
}

// The single action gateway (DESIGN §2.4): every plugin execution passes this gate.
// The audit record commits BEFORE dispatch; a refusal is recorded with its reason and
// dispatch never happens without a committed audit row. That row is unique per
// (tenant, requestId): a replay is answered from it and never executes again (DESIGN §5
// "a transport retransmission returns the stored receipt and never creates another dispatch").
export async function dispatchAction<I, O>(
  auth: AuthContext, request: ActionRequest<I>, action: ActionRegistration<I, O>,
  audit: AuditPort, now: () => string,
): Promise<GatewayResult<O>> {
  let reason = "allowed", requestHash = "";
  try {
    if (request.actionId !== action.id || request.pluginId !== action.manifest.id) reason = "unregistered action";
    else if (!action.validateInput(request.input)) reason = "invalid action input";
    else if (!auth.tenantId || request.tenantId !== auth.tenantId || action.inputTenant(request.input) !== auth.tenantId
      || request.resourceRefs.some(r => r.tenantId !== auth.tenantId)) reason = "tenant mismatch";
    else if (!auth.userId || namesOtherUser(action, request.input, auth.userId)) reason = "user mismatch";
    else if (!exactCapabilities(action.manifest.capabilities, action.capabilities)
      || action.manifest.capabilities.some(c => !auth.enabledCapabilities.includes(c)))
      reason = "capability denied";
    requestHash = await hashValue([request.actionId, request.pluginId, request.tenantId, request.resourceRefs, request.input]);
  } catch { reason = "invalid action input"; }
  let prior: AuditEntry | null;
  try {
    prior = await audit.record({ requestId: request.requestId, tenantId: auth.tenantId, userId: auth.userId,
      actionId: request.actionId, pluginId: request.pluginId, requestHash, outcome: reason === "allowed" ? "allowed" : "denied",
      reason, recordedAt: now() });
  } catch { return { ok: false, code: "audit_unavailable", reason: "dispatch requires committed audit" }; }
  // A refusal under the caller's current authority wins over anything stored for the request id.
  if (reason !== "allowed") return { ok: false, code: "permission_denied", reason };
  if (prior) {
    const stored = prior.record;
    if (stored.userId !== auth.userId || stored.actionId !== request.actionId || stored.pluginId !== request.pluginId
      || stored.requestHash !== requestHash)
      return { ok: false, code: "request_conflict", reason: "request id already used for a different request" };
    if (stored.outcome === "denied") return { ok: false, code: "permission_denied", reason: stored.reason };
    // Admitted but no outcome: in flight or interrupted. Unknown outcomes are read back, never re-dispatched.
    if (!prior.completion) return { ok: false, code: "request_conflict", reason: "request already admitted; no outcome recorded" };
    return JSON.parse(prior.completion.resultJson) as GatewayResult<O>;
  }
  let result: GatewayResult<O>;
  try { result = { ok: true, value: await action.execute(request.input) }; }
  catch (error) { result = { ok: false, code: "execution_failed", reason: `action failed (${failureLabel(error)}); recorded in audit` }; }
  try {
    await audit.complete(auth.tenantId, request.requestId,
      { execution: result.ok ? "succeeded" : "failed", resultJson: JSON.stringify(result), completedAt: now() });
  } catch { return { ok: false, code: "audit_unavailable", reason: "action ran but its outcome could not be recorded" }; }
  return result;
}
