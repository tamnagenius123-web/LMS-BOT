import {
  CONNECTION_CAPABILITIES, PINNED_DECIDER_MODEL, SELECTED_STT_MODEL,
  connectionKindOf, resolveRoute,
  type CapabilityObservation, type ConnectionKind, type ProviderConnection,
  type RouteCapability, type RouteRefusalCode, type RouteResolution,
} from "../../contracts/src/provider-connection.js";
import type { ProviderCredentialPayload } from "../../contracts/src/provider-credentials.js";
import { CredentialVaultError } from "../../vault/src/credentials.js";
import type { ProviderCredentialVault } from "../../vault/src/provider-credentials.js";
import type { SqlPort } from "../../vault/src/sql.js";

// Connection and status API (unit BK05.1). Design source:
// LMS_BOT_DELTA_BYOK_DECIDER_MEMO §5 (API-key flow and failure states)
// and §6 builder row BK05.1, over BK01's route registry, BK02's
// credential envelopes and BK03's tenant binding. The service owns the
// nonsecret connection metadata and the per-capability route selections;
// secrets stay in the BK02 vault and are read only at validation time,
// pinned to the connection's credential version.
//
// Validation without inference is the core rule: validation uses only
// the documented non-generation account/model checks in
// documentedValidationChecks below — it never buys inference to test a
// key. A check that cannot run (the kind documents no check, the key
// lacks the check's permission, the network fails) leaves the
// capability "unverified": a missing validation permission does not
// prove a valid key invalid. Only the documented check's own rejection
// (401) is observed invalidity, and only an exhausted account quota
// observed on the check pauses the route (memo §5 failure states).

export type ConnectionServiceRefusalCode =
  | "unknown_connection" // no such connection for this tenant/user
  | "unknown_connection_kind" // provider/credential pairing that is not a connection kind
  | "credential_kind_mismatch"; // the payload's kind is not the connection's kind

export class ConnectionServiceRefusal extends Error {
  constructor(public readonly code: ConnectionServiceRefusalCode, message: string) {
    super(message);
  }
}

// What one validation run observed. "unverified" is a statement about
// the check, never about the key.
export type ValidationOutcome =
  | "verified" // the documented check succeeded for the covered capabilities
  | "invalid" // the documented check itself rejected the credential (401)
  | "quota_exhausted" // the check observed the account quota/credit exhausted
  | "credential_missing" // no usable credential under the connection's pinned version
  | "unverified"; // no documented check, or the check could not conclude

export interface ValidationReport {
  connectionId: string;
  outcome: ValidationOutcome;
  detail: string;
  connection: ProviderConnection;
}

// The documented non-generation check for one connection kind. Returns
// null when the kind has no documented check — validation then reports
// unverified without any network call. `capabilities` names what the
// check actually observed; a capability absent from the map was not
// covered by the check and keeps its previous observation.
export interface ValidationCheckResult {
  outcome: "verified" | "rejected" | "quota" | "inconclusive";
  capabilities?: Partial<Record<RouteCapability, CapabilityObservation>>;
  detail: string;
}
export interface ValidationCheckPort {
  check(connection: ProviderConnection, secret: string): Promise<ValidationCheckResult | null>;
}

const CAPABILITIES: readonly RouteCapability[] = ["generation", "decider", "speech"];

interface CheckSpec {
  url: string;
  headers: (secret: string) => Record<string, string>;
  covered: RouteCapability;
}

// The documented non-generation account/model checks, one per API-key
// kind. Every URL here is a list/read endpoint from the provider's own
// documentation; no generation, decision, or transcription endpoint
// appears, and adding one would break the no-inference rule this unit
// exists to enforce. ChatGPT sign-in has no such check in the contract
// (its lifecycle is BK07.1), so it is absent and validation is
// unverified by construction.
const SIMPLE_CHECKS: Partial<Record<ConnectionKind, CheckSpec>> = {
  "openai-api-key": {
    url: "https://api.openai.com/v1/models", covered: "generation",
    headers: secret => ({ authorization: `Bearer ${secret}` }),
  },
  "anthropic-api-key": {
    url: "https://api.anthropic.com/v1/models", covered: "generation",
    headers: secret => ({ "x-api-key": secret, "anthropic-version": "2023-06-01" }),
  },
  "ssu-baze-api-key": {
    url: "https://factchat-cloud.mindlogic.ai/v1/gateway/models/", covered: "generation",
    headers: secret => ({ authorization: `Bearer ${secret}` }),
  },
};

async function statusOutcome(http: typeof fetch, url: string, headers: Record<string, string>):
  Promise<{ status: number; body: unknown }> {
  const response = await http(url, { headers });
  let body: unknown = null;
  try { body = await response.json(); } catch { /* a body we cannot read concludes nothing */ }
  return { status: response.status, body };
}

// Maps an HTTP status from a documented check to an observation. Only
// 401 is the check's own rejection of the credential; 402 is an
// exhausted account; everything else — 403 permission gaps, 429 waits,
// 5xx, transport failures — is inconclusive by design.
function classify(status: number): ValidationCheckResult["outcome"] {
  if (status >= 200 && status < 300) return "verified";
  if (status === 401) return "rejected";
  if (status === 402) return "quota";
  return "inconclusive";
}

export function documentedValidationChecks(http: typeof fetch = fetch): ValidationCheckPort {
  return {
    async check(connection, secret) {
      const kind = connectionKindOf(connection.provider, connection.credentialKind);
      if (kind === null) return null;
      try {
        if (kind === "openrouter-api-key") {
          // Memo §5: OpenRouter makes Decider and MAI capability status
          // explicit. The key check proves the credential and its credit
          // state; the model list shows whether the pinned models are
          // actually served. Both are documented read endpoints.
          const key = await statusOutcome(http, "https://openrouter.ai/api/v1/auth/key",
            { authorization: `Bearer ${secret}` });
          const keyOutcome = classify(key.status);
          if (keyOutcome !== "verified")
            return { outcome: keyOutcome, detail: `OpenRouter key check returned HTTP ${key.status}` };
          const data = (key.body as { data?: { usage?: number; limit?: number | null } } | null)?.data;
          if (data && typeof data.limit === "number" && typeof data.usage === "number" && data.usage >= data.limit)
            return { outcome: "quota", detail: "OpenRouter key usage has reached its credit limit" };
          const models = await statusOutcome(http, "https://openrouter.ai/api/v1/models",
            { authorization: `Bearer ${secret}` });
          if (classify(models.status) !== "verified")
            return { outcome: "inconclusive", detail: `OpenRouter model list returned HTTP ${models.status}; capability status not observed` };
          const ids = new Set(
            ((models.body as { data?: { id?: unknown }[] } | null)?.data ?? [])
              .map(m => m.id).filter((id): id is string => typeof id === "string"));
          return {
            outcome: "verified",
            capabilities: {
              generation: "verified",
              decider: ids.has(PINNED_DECIDER_MODEL) ? "verified" : "unavailable",
              speech: ids.has(SELECTED_STT_MODEL) ? "verified" : "unavailable",
            },
            detail: "OpenRouter key check and model list observed",
          };
        }
        const spec = SIMPLE_CHECKS[kind];
        if (!spec) return null;
        const reply = await statusOutcome(http, spec.url, spec.headers(secret));
        const outcome = classify(reply.status);
        return {
          outcome,
          capabilities: outcome === "verified" ? { [spec.covered]: "verified" } : undefined,
          detail: `${kind} documented check ${spec.url} returned HTTP ${reply.status}`,
        };
      } catch {
        return { outcome: "inconclusive", detail: "validation check could not be completed (transport failure)" };
      }
    },
  };
}

export interface RouteSelection { capability: RouteCapability; connectionId: string; revision: number }

export type RouteSwitchResult =
  | { status: "switched"; selection: RouteSelection }
  | { status: "refused"; code: RouteRefusalCode | "unknown_connection"; capability: RouteCapability; reason: string };

export interface CapabilityReadback {
  capability: RouteCapability;
  support: "supported" | "unsupported" | "granted-only";
  observation: CapabilityObservation | null;
  verified: boolean;
  // "ready" = resolveRoute resolves today; the other states name why
  // not, mirroring the refusal that resolution would produce.
  effective: "ready" | "unverified" | "unavailable" | "unsupported" | "blocked";
}
export interface ConnectionReadback { connection: ProviderConnection; capabilities: CapabilityReadback[] }
export interface RouteReadback {
  capability: RouteCapability;
  selectedConnectionId: string | null;
  resolution: RouteResolution | null;
}
export type GapCode = RouteRefusalCode | "no_connection";
export interface ConnectionStatusReadback {
  connections: ConnectionReadback[];
  routes: RouteReadback[];
  gaps: { capability: RouteCapability; code: GapCode; reason: string }[];
}

export interface ConnectionServiceDeps {
  credentials: ProviderCredentialVault;
  checks: ValidationCheckPort;
}

export class ConnectionService {
  constructor(private readonly sql: SqlPort, private readonly deps: ConnectionServiceDeps) {
    sql.run(`CREATE TABLE IF NOT EXISTS provider_connections (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, connection_id TEXT NOT NULL,
      metadata TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, connection_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS route_selections (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, capability TEXT NOT NULL,
      connection_id TEXT NOT NULL, revision INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, user_id, capability))`);
  }

  registerConnection(connection: ProviderConnection): ProviderConnection {
    if (connectionKindOf(connection.provider, connection.credentialKind) === null)
      throw new ConnectionServiceRefusal("unknown_connection_kind",
        `${connection.credentialKind} is not a connection kind for provider ${connection.provider}`);
    this.save(connection);
    return connection;
  }

  getConnection(tenantId: string, userId: string, connectionId: string): ProviderConnection | null {
    const rows = this.sql.rows(
      "SELECT metadata FROM provider_connections WHERE tenant_id = ? AND user_id = ? AND connection_id = ?",
      tenantId, userId, connectionId);
    return rows.length ? JSON.parse(String(rows[0]!.metadata)) as ProviderConnection : null;
  }

  listConnections(tenantId: string, userId: string): ProviderConnection[] {
    return this.sql.rows(
      "SELECT metadata FROM provider_connections WHERE tenant_id = ? AND user_id = ? ORDER BY connection_id",
      tenantId, userId).map(r => JSON.parse(String(r.metadata)) as ProviderConnection);
  }

  // One validation run against the connection's pinned credential. The
  // updated metadata is persisted and returned inside the report; the
  // report's outcome is the only conclusion drawn (see the header).
  async validateConnection(tenantId: string, userId: string, connectionId: string): Promise<ValidationReport> {
    const connection = this.mustGet(tenantId, userId, connectionId);
    const ref = { tenantId, userId, connectionId };
    let payload: ProviderCredentialPayload | null;
    try {
      payload = this.deps.credentials.retrieve(ref, connection.credentialVersion);
    } catch (fault) {
      if (fault instanceof CredentialVaultError && fault.code === "credential_version_stale") {
        const updated = this.save({ ...connection, status: "reauth_required" });
        return {
          connectionId, outcome: "credential_missing", connection: updated,
          detail: `credential rotated past version ${connection.credentialVersion}; reconnect required`,
        };
      }
      throw fault;
    }
    if (!payload) {
      const updated = this.save({ ...connection, status: "reauth_required" });
      return {
        connectionId, outcome: "credential_missing", connection: updated,
        detail: "no credential stored for this connection; reconnect required",
      };
    }
    const secret = payload.kind === "chatgpt-sign-in" ? payload.accessToken : payload.apiKey;
    const result = await this.deps.checks.check(connection, secret);
    if (result === null) {
      return {
        connectionId, outcome: "unverified", connection,
        detail: "this connection kind has no documented non-generation check; the capability remains unverified",
      };
    }
    if (result.outcome === "inconclusive") {
      return { connectionId, outcome: "unverified", connection, detail: result.detail };
    }
    if (result.outcome === "rejected") {
      const updated = this.save({ ...connection, status: "reauth_required" });
      return { connectionId, outcome: "invalid", connection: updated, detail: result.detail };
    }
    if (result.outcome === "quota") {
      const updated = this.save({ ...connection, status: "paused" });
      return { connectionId, outcome: "quota_exhausted", connection: updated, detail: result.detail };
    }
    const observations = { ...connection.capabilityObservations };
    for (const [capability, observed] of Object.entries(result.capabilities ?? {}) as
      [RouteCapability, CapabilityObservation][]) observations[capability] = observed;
    const updated = this.save({
      ...connection, capabilityObservations: observations,
      status: connection.status === "reauth_required" ? "active" : connection.status,
    });
    return { connectionId, outcome: "verified", connection: updated, detail: result.detail };
  }

  // Route switching is a selection change, never a silent substitution:
  // the target must resolve for the capability through BK01, or the
  // refusal is returned and the existing selection is untouched. A
  // successful switch bumps the selection revision and the target
  // connection's route revision (the metadata's selection revision).
  switchRoute(tenantId: string, userId: string, capability: RouteCapability, connectionId: string): RouteSwitchResult {
    const connection = this.getConnection(tenantId, userId, connectionId);
    if (!connection)
      return { status: "refused", code: "unknown_connection", capability, reason: `no connection ${connectionId} for this tenant/user` };
    const route = resolveRoute(connection, capability);
    if (route.status === "refused")
      return { status: "refused", code: route.code, capability, reason: route.reason };
    const previous = this.selection(tenantId, userId, capability);
    const selection: RouteSelection = { capability, connectionId, revision: (previous?.revision ?? 0) + 1 };
    this.sql.run(`INSERT INTO route_selections(tenant_id, user_id, capability, connection_id, revision)
      VALUES(?,?,?,?,?) ON CONFLICT(tenant_id, user_id, capability)
      DO UPDATE SET connection_id = excluded.connection_id, revision = excluded.revision`,
      tenantId, userId, capability, connectionId, selection.revision);
    this.save({ ...connection, routeRevision: connection.routeRevision + 1 });
    return { status: "switched", selection };
  }

  // Reconnect (memo §5): a fresh credential is envelope-stored under the
  // next version, the connection reactivates, and prior capability
  // observations are discarded — nothing has been observed about the
  // new credential yet. A payload of another kind is refused before
  // anything is stored.
  reconnect(tenantId: string, userId: string, connectionId: string, payload: ProviderCredentialPayload): ProviderConnection {
    const connection = this.mustGet(tenantId, userId, connectionId);
    const kind = connectionKindOf(connection.provider, connection.credentialKind);
    if (payload.kind !== kind)
      throw new ConnectionServiceRefusal("credential_kind_mismatch",
        `stored payload kind ${payload.kind} does not match connection kind ${kind}`);
    const credentialVersion = this.deps.credentials.store({ tenantId, userId, connectionId }, payload);
    return this.save({ ...connection, credentialVersion, status: "active", capabilityObservations: {} });
  }

  // Local disconnect (memo §5): the envelope and its version are removed
  // with the BK02 revocation, the connection is disabled, and route
  // selections naming it are cleared. It does not claim to revoke the
  // external key itself.
  disconnect(tenantId: string, userId: string, connectionId: string): ProviderConnection {
    const connection = this.mustGet(tenantId, userId, connectionId);
    this.deps.credentials.revoke({ tenantId, userId, connectionId });
    this.sql.run("DELETE FROM route_selections WHERE tenant_id = ? AND user_id = ? AND connection_id = ?",
      tenantId, userId, connectionId);
    return this.save({ ...connection, status: "disabled" });
  }

  statusReadback(tenantId: string, userId: string): ConnectionStatusReadback {
    const connections = this.listConnections(tenantId, userId);
    const readbacks = connections.map(connection => ({
      connection, capabilities: CAPABILITIES.map(capability => this.capabilityReadback(connection, capability)),
    }));
    const routes = CAPABILITIES.map(capability => {
      const selected = this.selection(tenantId, userId, capability);
      const target = selected ? this.getConnection(tenantId, userId, selected.connectionId) : null;
      return {
        capability, selectedConnectionId: selected?.connectionId ?? null,
        resolution: target ? resolveRoute(target, capability) : null,
      };
    });
    const gaps: ConnectionStatusReadback["gaps"] = [];
    for (const capability of CAPABILITIES) {
      if (connections.some(c => resolveRoute(c, capability).status === "resolved")) continue;
      if (!connections.length) {
        gaps.push({ capability, code: "no_connection", reason: `no connection registered that could serve ${capability}` });
        continue;
      }
      // Name the most informative refusal: a connection whose kind can
      // serve the capability first, then an active one.
      const ranked = [...connections].sort((a, b) =>
        (this.supportRank(a, capability) - this.supportRank(b, capability))
        || ((a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1)));
      const refusal = resolveRoute(ranked[0]!, capability);
      if (refusal.status === "refused")
        gaps.push({ capability, code: refusal.code, reason: refusal.reason });
    }
    return { connections: readbacks, routes, gaps };
  }

  private supportRank(connection: ProviderConnection, capability: RouteCapability): number {
    const kind = connectionKindOf(connection.provider, connection.credentialKind);
    if (kind === null) return 2;
    return CONNECTION_CAPABILITIES[kind][capability] === "unsupported" ? 1 : 0;
  }

  private capabilityReadback(connection: ProviderConnection, capability: RouteCapability): CapabilityReadback {
    const kind = connectionKindOf(connection.provider, connection.credentialKind);
    const support = kind === null ? "unsupported" : CONNECTION_CAPABILITIES[kind][capability];
    const observation = connection.capabilityObservations[capability] ?? null;
    const route = resolveRoute(connection, capability);
    const effective: CapabilityReadback["effective"] =
      route.status === "resolved" ? "ready"
      : route.code === "missing_route" ? (observation === "unavailable" ? "unavailable" : "unsupported")
      : route.code === "capability_unverified" ? "unverified"
      : "blocked";
    return { capability, support, observation, verified: observation === "verified", effective };
  }

  private selection(tenantId: string, userId: string, capability: RouteCapability): RouteSelection | null {
    const rows = this.sql.rows(
      "SELECT connection_id, revision FROM route_selections WHERE tenant_id = ? AND user_id = ? AND capability = ?",
      tenantId, userId, capability);
    return rows.length
      ? { capability, connectionId: String(rows[0]!.connection_id), revision: Number(rows[0]!.revision) }
      : null;
  }

  private mustGet(tenantId: string, userId: string, connectionId: string): ProviderConnection {
    const connection = this.getConnection(tenantId, userId, connectionId);
    if (!connection)
      throw new ConnectionServiceRefusal("unknown_connection", `no connection ${connectionId} for this tenant/user`);
    return connection;
  }

  private save(connection: ProviderConnection): ProviderConnection {
    this.sql.run(`INSERT INTO provider_connections(tenant_id, user_id, connection_id, metadata) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, connection_id) DO UPDATE SET metadata = excluded.metadata`,
      connection.tenantId, connection.userId, connection.connectionId, JSON.stringify(connection));
    return connection;
  }
}
