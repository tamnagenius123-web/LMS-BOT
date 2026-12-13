import { BAZE_SSU_UNBILLED_RULE } from "../../../../packages/contracts/src/baze-pricing.js";
import { BAZE_CATALOG_REVISION, BAZE_OWNER_PIN } from "../../../../packages/contracts/src/model-routing.js";
import { STUDENT_AI_KEY_CONNECTION_ID, type StudentAiCredits, type StudentAiKeyView } from "../../../../packages/contracts/src/student-ai-key.js";
import { readBazeCredits } from "../../../../packages/providers/src/baze-credits.js";
import { ConnectionService, type ValidationCheckPort } from "../../../../packages/providers/src/connection-service.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../../../../packages/providers/src/env-provider.js";
import { masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../../../../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

const MODELS = [...new Set(Object.values(BAZE_OWNER_PIN.tierModels))].sort();

// The student's own BAZE key inside their Secret DO (BK11): the BK02
// vault envelope plus the BK05.1 connection record and generation route.
// Validation reads GET /credits/ only, never a paid call.
export class StudentAiKeyStore {
  private lastCredits: StudentAiCredits | null = null;
  private readonly vault: ProviderCredentialVault;
  private readonly connections: ConnectionService;

  constructor(sql: SqlPort, env: Readonly<Record<string, string | undefined>>, private readonly http: typeof fetch) {
    this.vault = new ProviderCredentialVault(sql, masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
    const checks: ValidationCheckPort = { check: async (_connection, secret) => {
      const read = await readBazeCredits(this.http, secret);
      if (read.kind === "rejected") return { outcome: "rejected", detail: `credits read returned HTTP ${read.status}` };
      if (read.kind === "unreachable") return { outcome: "inconclusive", detail: "credits read could not conclude" };
      this.lastCredits = read.credits;
      // Exhausted credits are a view state, not a paused connection: the
      // allocation renews monthly and the next read must recover by itself.
      return { outcome: "verified", capabilities: { generation: "verified" }, detail: "credits read observed" };
    } };
    this.connections = new ConnectionService(sql, { credentials: this.vault, checks });
  }

  // Probes the typed key first: an invalid or unreachable key is never stored.
  async connect(tenantId: string, userId: string, key: string): Promise<StudentAiKeyView> {
    const probe = await readBazeCredits(this.http, key);
    if (probe.kind === "rejected") return { status: "invalid", reason: null };
    if (probe.kind === "unreachable") return { status: "unreachable" };
    const ref = { tenantId, userId, connectionId: STUDENT_AI_KEY_CONNECTION_ID };
    const payload = { kind: "ssu-baze-api-key" as const, apiKey: key };
    if (this.connections.getConnection(tenantId, userId, STUDENT_AI_KEY_CONNECTION_ID))
      this.connections.reconnect(tenantId, userId, STUDENT_AI_KEY_CONNECTION_ID, payload);
    else this.connections.registerConnection({ ...ref, provider: "ssu-baze", credentialKind: "api-key",
      secretRef: "vault-ref:ssu-baze", credentialVersion: this.vault.store(ref, payload), status: "active",
      capabilityObservations: {}, pricingRevision: BAZE_CATALOG_REVISION, routeRevision: 0 });
    const view = await this.view(tenantId, userId);
    if (view.status === "connected" || view.status === "budget_wait")
      this.connections.switchRoute(tenantId, userId, "generation", STUDENT_AI_KEY_CONNECTION_ID);
    return view;
  }

  async view(tenantId: string, userId: string): Promise<StudentAiKeyView> {
    const connection = this.connections.getConnection(tenantId, userId, STUDENT_AI_KEY_CONNECTION_ID);
    if (!connection || connection.status === "disabled") return { status: "none" };
    if (connection.status === "reauth_required") return { status: "reauth_required" };
    this.lastCredits = null;
    const report = await this.connections.validateConnection(tenantId, userId, STUDENT_AI_KEY_CONNECTION_ID);
    if (report.outcome === "invalid" || report.outcome === "credential_missing") return { status: "reauth_required" };
    if (report.outcome !== "verified" || !this.lastCredits) return { status: "unreachable" };
    const credits: StudentAiCredits = this.lastCredits;
    // One call costs at least the per-call masking charge.
    return credits.remaining < BAZE_SSU_UNBILLED_RULE.maskingCreditsPerCall
      ? { status: "budget_wait", models: MODELS, credits } : { status: "connected", models: MODELS, credits };
  }

  // Disables the local envelope and the route; the gateway-side key is untouched.
  disconnect(tenantId: string, userId: string): StudentAiKeyView {
    if (this.connections.getConnection(tenantId, userId, STUDENT_AI_KEY_CONNECTION_ID))
      this.connections.disconnect(tenantId, userId, STUDENT_AI_KEY_CONNECTION_ID);
    return { status: "none" };
  }
}
