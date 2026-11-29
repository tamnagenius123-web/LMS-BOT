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
  inputTenant(input: I): string;
  execute(input: I): Promise<O>;
}
export interface AuditRecord {
  requestId: string; tenantId: string; userId: string; actionId: string; pluginId: string;
  outcome: "allowed" | "denied"; reason: string; recordedAt: string;
}
// Production implementation inserts into SQLite and resolves only after the insert commits.
export interface AuditPort { record(record: AuditRecord): Promise<void> }
export type GatewayResult<O> = { ok: true; value: O }
  | { ok: false; code: "permission_denied" | "audit_unavailable" | "execution_failed"; reason: string };
