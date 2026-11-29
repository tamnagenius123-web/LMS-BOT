import type { ArtifactRef } from "./artifacts.js";
import type { Capability, PluginManifest } from "./plugin.js";
// AuthContext is supplied by the authenticated Worker entrypoint, never request JSON.
export interface AuthContext { tenantId: string; userId: string; enabledCapabilities: readonly Capability[] }
export interface ActionRequest<I> {
  actionId: string; pluginId: string; tenantId: string; requestId: string;
  resourceRefs: readonly ArtifactRef[]; input: I;
}
export interface ActionRegistration<I, O> {
  id: string; manifest: PluginManifest; capabilities: readonly Capability[];
  // Runtime shape check for request input, which arrives as untyped JSON; the gateway runs it before anything else reads input.
  validateInput(input: unknown): input is I;
  inputTenant(input: I): string;
  // The user the input names (F1-R10): the gateway refuses when it differs from the authenticated
  // user. Every action whose input carries a userId declares it; an undeclared action is still
  // held to the input's own `userId` field, so forgetting the declaration fails closed.
  inputUser?(input: I): string;
  // Secret fields, as dotted paths (F1-R13). secretInput paths are left out of the audit request
  // hash, so the hash cannot be used to test guesses; secretResult paths (relative to the output)
  // are redacted from the stored outcome. An action declaring either is never answered from its
  // stored row: a replayed request id is refused and the caller sends a new request.
  secretInput?: readonly string[];
  secretResult?: readonly string[];
  // Read/validation actions: a reused request id is executed again instead of being answered
  // from the stored outcome, which may no longer be true.
  nonReplayable?: boolean;
  execute(input: I): Promise<O>;
}
export interface AuditRecord {
  requestId: string; tenantId: string; userId: string; actionId: string; pluginId: string;
  requestHash: string; // Hash of the request payload: a replay of requestId must carry the same one.
  outcome: "allowed" | "denied"; reason: string; recordedAt: string;
}
export interface AuditCompletion { execution: "succeeded" | "failed"; resultJson: string; completedAt: string }
export interface AuditEntry { record: AuditRecord; completion: AuditCompletion | null }
export interface AuditPort {
  // Commits the admission row, unique per (tenantId, requestId), before resolving. Resolves null when
  // this call inserted it; on a replay it writes nothing and resolves the entry already stored.
  record(record: AuditRecord): Promise<AuditEntry | null>;
  // Stores the execution outcome on that row once; repeating it changes nothing.
  complete(tenantId: string, requestId: string, completion: AuditCompletion): Promise<void>;
}
export type GatewayResult<O> = { ok: true; value: O }
  | { ok: false; code: "permission_denied" | "audit_unavailable" | "execution_failed" | "request_conflict"; reason: string };
