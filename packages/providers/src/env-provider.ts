import { createHash } from "node:crypto";
import type { ProviderId } from "../../contracts/src/model.js";
import type { ConnectionKind, ProviderConnection } from "../../contracts/src/provider-connection.js";
import { credentialSecretOf, type ApiKeyConnectionKind } from "../../contracts/src/provider-credentials.js";
import { masterKeyFromEnv } from "../../vault/src/credentials.js";
import { ProviderCredentialVault } from "../../vault/src/provider-credentials.js";
import type { SqlPort } from "../../vault/src/sql.js";
import {
  ConnectionService, documentedValidationChecks,
  type ConnectionStatusReadback, type ValidationReport,
} from "./connection-service.js";

// The deployment env-provider port (BE04; DEPLOY_PREP section 4, Round 4
// delta section 6 "Worker secrets" blank). The gateway is the deployment's
// secret broker (ARCHITECTURE section 2): the wrapping key and the
// deployment's own provider keys arrive as Worker secrets, and this port
// turns them into the landed provider stack — the BK02 credential vault
// and the BK05.1 connection service over a SqlPort — without a secret
// value ever leaving the port. Readbacks carry presence booleans and
// SHA-256 fingerprints only: a fingerprint proves which key is registered
// (the non-disclosing cryptographic presence check) and cannot be reversed
// into the key.

export const DEPLOYMENT_MASTER_KEY_ENV = "LMS_BOT_MASTER_KEY";
export const DEPLOYMENT_MASTER_KEY_VERSION = "v1";

export interface DeploymentSecretSpec {
  // The exact Worker secret name (DEPLOY_PREP section 4 inventory).
  envName: string;
  provider: ProviderId;
  kind: ApiKeyConnectionKind;
  // The deployment connection's id under every tenant/user scope the
  // deployment registration runs for.
  connectionId: string;
}

export const DEPLOYMENT_SECRET_INVENTORY: readonly DeploymentSecretSpec[] = [
  { envName: "OPENAI_API_KEY", provider: "openai", kind: "openai-api-key", connectionId: "deployment-openai" },
  { envName: "ANTHROPIC_API_KEY", provider: "anthropic", kind: "anthropic-api-key", connectionId: "deployment-anthropic" },
  { envName: "OPENROUTER_API_KEY", provider: "openrouter", kind: "openrouter-api-key", connectionId: "deployment-openrouter" },
  { envName: "SSU_API_KEY", provider: "ssu-baze", kind: "ssu-baze-api-key", connectionId: "deployment-ssu-baze" },
];

export type DeploymentSecretPresence = Readonly<Record<string, boolean>>;

// Presence is a statement about names only: every inventory name (and the
// master key) mapped to whether a non-empty value is configured. Values
// are never read into the result.
export function deploymentSecretPresence(
  env: Readonly<Record<string, string | undefined>>,
): DeploymentSecretPresence {
  const presence: Record<string, boolean> = {
    [DEPLOYMENT_MASTER_KEY_ENV]: typeof env[DEPLOYMENT_MASTER_KEY_ENV] === "string"
      && env[DEPLOYMENT_MASTER_KEY_ENV]!.length > 0,
  };
  for (const spec of DEPLOYMENT_SECRET_INVENTORY) {
    const value = env[spec.envName];
    presence[spec.envName] = typeof value === "string" && value.length > 0;
  }
  return presence;
}

export function secretFingerprint(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export type DeploymentRegistrationState =
  | "registered" // no envelope existed; the env secret is now stored
  | "rotated" // an envelope existed under a different secret; it was replaced
  | "unchanged" // the stored envelope already holds exactly this secret
  | "secret_absent" // the env carries no value under the inventory name
  | "master_key_absent"; // a value exists but cannot be sealed without the wrapping key

export interface DeploymentRegistrationEntry {
  connectionId: string;
  kind: ConnectionKind;
  envName: string;
  state: DeploymentRegistrationState;
  credentialVersion: number | null;
  // SHA-256 of the stored secret, or null when nothing is stored. Proves
  // presence and identity of the registered key without disclosing it.
  fingerprint: string | null;
}

export interface DeploymentRegistrationReport {
  masterKey: "present" | "absent";
  entries: DeploymentRegistrationEntry[];
}

export interface DeploymentProviderStatus {
  presence: DeploymentSecretPresence;
  registration: DeploymentRegistrationReport;
  readback: ConnectionStatusReadback;
}

export interface DeploymentProviderValidation {
  registration: DeploymentRegistrationReport;
  report: ValidationReport;
}

export class DeploymentProviderEnv {
  private vault: ProviderCredentialVault | null = null;
  private service: ConnectionService | null = null;

  constructor(
    private readonly sql: SqlPort,
    private readonly env: Readonly<Record<string, string | undefined>>,
    private readonly http: typeof fetch = fetch,
  ) {}

  presence(): DeploymentSecretPresence {
    return deploymentSecretPresence(this.env);
  }

  // Trusted deployment registration: idempotently seal each configured
  // deployment secret into the BK02 vault under the given scope and keep
  // the matching BK01 connection record in step. Re-running with the same
  // env changes nothing (no rotation, no version bump); a changed env
  // value rotates exactly that one connection. Registration never touches
  // route selections — route choice stays with the connection service's
  // own switch operation.
  registerDeploymentConnections(tenantId: string, userId: string): DeploymentRegistrationReport {
    if (!this.presence()[DEPLOYMENT_MASTER_KEY_ENV]) {
      return {
        masterKey: "absent",
        entries: DEPLOYMENT_SECRET_INVENTORY.map((spec) => ({
          connectionId: spec.connectionId, kind: spec.kind, envName: spec.envName,
          state: this.env[spec.envName] ? "master_key_absent" as const : "secret_absent" as const,
          credentialVersion: null, fingerprint: null,
        })),
      };
    }
    const vault = this.credentialVault();
    const service = this.connectionService();
    const entries = DEPLOYMENT_SECRET_INVENTORY.map((spec): DeploymentRegistrationEntry => {
      const raw = this.env[spec.envName];
      if (typeof raw !== "string" || raw.length === 0) {
        return {
          connectionId: spec.connectionId, kind: spec.kind, envName: spec.envName,
          state: "secret_absent", credentialVersion: null, fingerprint: null,
        };
      }
      const ref = { tenantId, userId, connectionId: spec.connectionId };
      const existing = vault.retrieve(ref);
      const fingerprint = secretFingerprint(raw);
      if (existing && credentialSecretOf(existing) === raw) {
        this.syncConnection(service, spec, tenantId, userId, vault.currentVersion(ref)!, false);
        return {
          connectionId: spec.connectionId, kind: spec.kind, envName: spec.envName,
          state: "unchanged", credentialVersion: vault.currentVersion(ref), fingerprint,
        };
      }
      const version = vault.store(ref, { kind: spec.kind, apiKey: raw });
      this.syncConnection(service, spec, tenantId, userId, version, true);
      return {
        connectionId: spec.connectionId, kind: spec.kind, envName: spec.envName,
        state: existing ? "rotated" : "registered", credentialVersion: version, fingerprint,
      };
    });
    return { masterKey: "present", entries };
  }

  // Registration, then the BK05.1 status readback for the scope. The
  // readback is nonsecret metadata by contract (BK01 section 3).
  status(tenantId: string, userId: string): DeploymentProviderStatus {
    const registration = this.registerDeploymentConnections(tenantId, userId);
    return {
      presence: this.presence(),
      registration,
      readback: this.connectionService().statusReadback(tenantId, userId),
    };
  }

  // Registration, then the documented non-generation validation check for
  // one connection (BK05.1): catalog/key reads only, never a paid call.
  async validate(tenantId: string, userId: string, connectionId: string): Promise<DeploymentProviderValidation> {
    const registration = this.registerDeploymentConnections(tenantId, userId);
    const report = await this.connectionService().validateConnection(tenantId, userId, connectionId);
    return { registration, report };
  }

  private syncConnection(
    service: ConnectionService, spec: DeploymentSecretSpec,
    tenantId: string, userId: string, credentialVersion: number, rotated: boolean,
  ): void {
    const existing = service.getConnection(tenantId, userId, spec.connectionId);
    if (existing && existing.credentialVersion === credentialVersion && !rotated) return;
    const connection: ProviderConnection = {
      connectionId: spec.connectionId, tenantId, userId,
      provider: spec.provider, credentialKind: "api-key",
      secretRef: `vault-ref:${spec.provider}`, credentialVersion,
      status: "active",
      // A rotated key has no observations yet (the reconnect rule); an
      // unchanged key keeps the observations its validations earned.
      capabilityObservations: rotated || !existing ? {} : existing.capabilityObservations,
      pricingRevision: existing?.pricingRevision ?? null,
      routeRevision: existing?.routeRevision ?? 0,
    };
    service.registerConnection(connection);
  }

  private credentialVault(): ProviderCredentialVault {
    if (!this.vault) {
      // The wrapping key is resolved lazily, at seal/open time, so the
      // metadata surfaces (presence, connection readback) stay readable
      // when the deployment has not configured it; the first operation
      // that actually needs the key raises credential_key_missing.
      const env = this.env;
      const keys = {
        keyVersion: DEPLOYMENT_MASTER_KEY_VERSION,
        masterKey: () => masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION).masterKey(),
      };
      this.vault = new ProviderCredentialVault(this.sql, keys);
    }
    return this.vault;
  }

  private connectionService(): ConnectionService {
    if (!this.service) {
      this.service = new ConnectionService(this.sql, {
        credentials: this.credentialVault(),
        checks: documentedValidationChecks(this.http),
      });
    }
    return this.service;
  }
}
