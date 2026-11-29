import { randomBytes } from "node:crypto";
import {
  GOOGLE_WORKSPACE_CONNECTION_ID, WORKSPACE_SCOPES, WORKSPACE_SCOPE_URIS,
  workspaceScopeOfUri, type GoogleOAuthPort, type WorkspaceConnectionRecord,
  type WorkspaceConsent, type WorkspaceReadback, type WorkspaceScope,
} from "../../contracts/src/workspace-connection.js";
import type { ProviderCredentialPayload } from "../../contracts/src/provider-credentials.js";
import { CredentialVaultError } from "../../vault/src/credentials.js";
import type { ProviderCredentialVault } from "../../vault/src/provider-credentials.js";
import type { SqlPort } from "../../vault/src/sql.js";

// Google Workspace connection service (unit GW01). Design source:
// ASTRA_ROUND3_DELTA §6.1 (GW01) over BK01's connection registry and
// BK02's credential envelopes.
//
// The service is bound to one (tenant, user) at construction — the
// server-side session's identity, exactly as BK03's factory is bound.
// No method accepts a tenant or user from the caller, so a client
// cannot supply or spoof the identity a token is stored or leased
// under. There is one Google connection per user; its tokens live only
// in the BK02 envelope (kind "google-workspace", kind-bound AAD), and
// the record kept here is nonsecret: status, granted scopes, the
// credential version, and the access token's expiry.
//
// The lifecycle: beginConnect issues a scope-specific consent (a state
// nonce the callback must echo); completeConnect exchanges the code
// through the GoogleOAuthPort, refuses a grant wider than the consent,
// seals the tokens, and activates the record; leaseAccessToken is the
// only surface future Workspace calls (GW02–GW05) draw tokens from,
// and it refreshes an expired access token through the vault's
// rotation; revoke asks Google to revoke, deletes the envelope and its
// version counter, and disables the record — after revocation every
// lease refuses, and any BK02-pinned read of the old version reports
// absence. No real Google app is registered by this unit and no real
// sign-in happens here: the port is the seam, driven in tests by a
// synthetic implementation.

export type WorkspaceRefusalCode =
  | "no_connection" // no workspace connection for this tenant/user
  | "consent_not_found" // unknown or already-consumed consent
  | "consent_state_mismatch" // the callback state is not the issued nonce
  | "scope_grant_mismatch" // Google granted a scope the consent never requested
  | "scope_not_granted" // the lease names a scope outside the granted consent
  | "connection_not_active" // the connection is disabled (revoked)
  | "credential_missing" // the envelope is absent or rotated past the pinned version
  | "reauth_required"; // the credential can no longer produce a token; reconnect

export class WorkspaceConnectionRefusal extends Error {
  constructor(public readonly code: WorkspaceRefusalCode, message: string) {
    super(message);
  }
}

export interface WorkspaceConnectionDeps {
  credentials: ProviderCredentialVault;
  oauth: GoogleOAuthPort;
  now?: () => number;
}

export interface BeginConnectResult { consent: WorkspaceConsent; scopeUris: string[] }
export interface AccessTokenLease { accessToken: string; credentialVersion: number; expiresAt: number | null }
export type WorkspaceRevokeOutput = { status: "revoked" } | { status: "absent" };

type GoogleOAuthPayload = Extract<ProviderCredentialPayload, { kind: "google-workspace" }>;

export class WorkspaceConnectionService {
  private readonly now: () => number;

  constructor(
    private readonly tenantId: string,
    private readonly userId: string,
    private readonly sql: SqlPort,
    private readonly deps: WorkspaceConnectionDeps,
  ) {
    this.now = deps.now ?? Date.now;
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_connections (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, connection_id TEXT NOT NULL,
      metadata TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, connection_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_consents (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, consent_id TEXT NOT NULL,
      metadata TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, consent_id))`);
  }

  // Starts a consent for exactly the requested scopes. The returned
  // state nonce must come back with the callback; the scope URIs are
  // what the consent screen asks Google for. Nothing is stored in the
  // vault until the consent completes.
  beginConnect(requestedScopes: readonly WorkspaceScope[]): BeginConnectResult {
    const scopes = WORKSPACE_SCOPES.filter(s => requestedScopes.includes(s));
    if (!scopes.length)
      throw new WorkspaceConnectionRefusal("scope_not_granted", "a consent must request at least one known workspace scope");
    const consent: WorkspaceConsent = {
      consentId: randomBytes(16).toString("hex"),
      requestedScopes: scopes,
      state: randomBytes(16).toString("hex"),
      createdAt: this.now(),
    };
    this.sql.run(`INSERT INTO workspace_consents(tenant_id, user_id, consent_id, metadata) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, consent_id) DO UPDATE SET metadata = excluded.metadata`,
      this.tenantId, this.userId, consent.consentId, JSON.stringify(consent));
    return { consent, scopeUris: scopes.map(s => WORKSPACE_SCOPE_URIS[s]) };
  }

  // Completes a consent: verifies the state nonce, consumes the
  // consent, exchanges the code, and seals the resulting tokens under
  // the next BK02 version. A grant wider than the consent is refused
  // before anything is stored — the recorded consent is the ceiling.
  async completeConnect(consentId: string, state: string, code: string): Promise<WorkspaceConnectionRecord> {
    const consent = this.loadConsent(consentId);
    if (!consent)
      throw new WorkspaceConnectionRefusal("consent_not_found", `no pending consent ${consentId} for this tenant/user`);
    if (state !== consent.state)
      throw new WorkspaceConnectionRefusal("consent_state_mismatch", "the callback state does not match the issued consent nonce");
    this.sql.run("DELETE FROM workspace_consents WHERE tenant_id = ? AND user_id = ? AND consent_id = ?",
      this.tenantId, this.userId, consentId);
    const grant = await this.deps.oauth.exchangeCode(code);
    const granted: WorkspaceScope[] = [];
    for (const uri of grant.grantedScopeUris) {
      const scope = workspaceScopeOfUri(uri);
      if (scope === null || !consent.requestedScopes.includes(scope))
        throw new WorkspaceConnectionRefusal("scope_grant_mismatch",
          `Google granted scope ${uri}, which the consent did not request`);
      if (!granted.includes(scope)) granted.push(scope);
    }
    const payload: GoogleOAuthPayload = {
      kind: "google-workspace", accessToken: grant.accessToken,
      ...(grant.refreshToken !== undefined ? { refreshToken: grant.refreshToken } : {}),
    };
    const credentialVersion = this.deps.credentials.store(this.ref(), payload);
    const now = this.now();
    return this.saveRecord({
      connectionId: GOOGLE_WORKSPACE_CONNECTION_ID, tenantId: this.tenantId, userId: this.userId,
      status: "active", grantedScopes: WORKSPACE_SCOPES.filter(s => granted.includes(s)),
      credentialVersion, accessTokenExpiresAt: now + grant.expiresInSec * 1000,
      consentedAt: now, updatedAt: now,
    });
  }

  readback(): WorkspaceReadback {
    const connection = this.loadRecord();
    const granted = new Set(connection?.grantedScopes ?? []);
    return {
      connection,
      scopes: WORKSPACE_SCOPES.map(scope => ({
        scope, uri: WORKSPACE_SCOPE_URIS[scope],
        granted: connection?.status === "active" && granted.has(scope),
      })),
    };
  }

  // The token surface for future Workspace calls. The access token is
  // read from the BK02 envelope pinned to the record's credential
  // version; an expired token is refreshed through the port and the
  // refresh is sealed as a rotation before the new token is leased.
  async leaseAccessToken(scope: WorkspaceScope): Promise<AccessTokenLease> {
    const record = this.mustLoad();
    if (record.status === "disabled")
      throw new WorkspaceConnectionRefusal("connection_not_active", "the workspace connection has been revoked");
    if (record.status === "reauth_required")
      throw new WorkspaceConnectionRefusal("reauth_required", "the workspace connection requires a new consent");
    if (!record.grantedScopes.includes(scope))
      throw new WorkspaceConnectionRefusal("scope_not_granted",
        `scope ${scope} was not granted to this connection; a new consent is required`);
    const payload = this.pinnedPayload(record);
    if (record.accessTokenExpiresAt === null || this.now() < record.accessTokenExpiresAt)
      return { accessToken: payload.accessToken, credentialVersion: record.credentialVersion, expiresAt: record.accessTokenExpiresAt };
    if (!payload.refreshToken) {
      this.saveRecord({ ...record, status: "reauth_required", updatedAt: this.now() });
      throw new WorkspaceConnectionRefusal("reauth_required", "the access token expired and no refresh token is stored");
    }
    let grant: Awaited<ReturnType<GoogleOAuthPort["refresh"]>>;
    try {
      grant = await this.deps.oauth.refresh(payload.refreshToken);
    } catch {
      this.saveRecord({ ...record, status: "reauth_required", updatedAt: this.now() });
      throw new WorkspaceConnectionRefusal("reauth_required", "the refresh grant was rejected; a new consent is required");
    }
    const next: GoogleOAuthPayload = {
      kind: "google-workspace", accessToken: grant.accessToken,
      refreshToken: grant.refreshToken ?? payload.refreshToken,
    };
    const credentialVersion = this.deps.credentials.store(this.ref(), next);
    const expiresAt = this.now() + grant.expiresInSec * 1000;
    this.saveRecord({ ...record, credentialVersion, accessTokenExpiresAt: expiresAt, updatedAt: this.now() });
    return { accessToken: grant.accessToken, credentialVersion, expiresAt };
  }

  // Revocation invalidates future calls: Google is asked to revoke the
  // current access token (best effort — an unreachable Google must not
  // keep a local token alive), the BK02 envelope and its version
  // counter are deleted, and the record is disabled with its scopes
  // cleared. Reconnecting is a fresh consent (beginConnect), never a
  // resurrection of the revoked envelope.
  async revoke(): Promise<WorkspaceRevokeOutput> {
    const record = this.loadRecord();
    // Absent = nothing left to revoke: no record, or a record already
    // disabled by an earlier revocation (its envelope is long gone).
    if (!record || record.status === "disabled") return { status: "absent" };
    let payload: ProviderCredentialPayload | null = null;
    try { payload = this.deps.credentials.retrieve(this.ref()); } catch { payload = null; }
    if (payload && payload.kind === "google-workspace") {
      try { await this.deps.oauth.revoke(payload.accessToken); } catch { /* local revocation proceeds */ }
    }
    this.deps.credentials.revoke(this.ref());
    this.saveRecord({
      ...record, status: "disabled", grantedScopes: [], credentialVersion: 0,
      accessTokenExpiresAt: null, updatedAt: this.now(),
    });
    return { status: "revoked" };
  }

  private ref() {
    return { tenantId: this.tenantId, userId: this.userId, connectionId: GOOGLE_WORKSPACE_CONNECTION_ID };
  }

  private mustLoad(): WorkspaceConnectionRecord {
    const record = this.loadRecord();
    if (!record)
      throw new WorkspaceConnectionRefusal("no_connection", "no workspace connection for this tenant/user");
    return record;
  }

  // Reads the envelope pinned to the record's version. Absence or a
  // rotation past the pin means the credential this record names no
  // longer exists: the connection is marked reauth_required and the
  // lease refuses, rather than serving some other version's token.
  private pinnedPayload(record: WorkspaceConnectionRecord): GoogleOAuthPayload {
    let payload: ProviderCredentialPayload | null;
    try {
      payload = this.deps.credentials.retrieve(this.ref(), record.credentialVersion);
    } catch (fault) {
      if (fault instanceof CredentialVaultError && fault.code === "credential_version_stale") {
        this.saveRecord({ ...record, status: "reauth_required", updatedAt: this.now() });
        throw new WorkspaceConnectionRefusal("credential_missing",
          `credential rotated past version ${record.credentialVersion}; reconnect required`);
      }
      throw fault;
    }
    if (!payload || payload.kind !== "google-workspace") {
      this.saveRecord({ ...record, status: "reauth_required", updatedAt: this.now() });
      throw new WorkspaceConnectionRefusal("credential_missing", "no workspace credential stored; reconnect required");
    }
    return payload;
  }

  private loadRecord(): WorkspaceConnectionRecord | null {
    const rows = this.sql.rows(
      "SELECT metadata FROM workspace_connections WHERE tenant_id = ? AND user_id = ? AND connection_id = ?",
      this.tenantId, this.userId, GOOGLE_WORKSPACE_CONNECTION_ID);
    return rows.length ? JSON.parse(String(rows[0]!.metadata)) as WorkspaceConnectionRecord : null;
  }

  private saveRecord(record: WorkspaceConnectionRecord): WorkspaceConnectionRecord {
    this.sql.run(`INSERT INTO workspace_connections(tenant_id, user_id, connection_id, metadata) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, connection_id) DO UPDATE SET metadata = excluded.metadata`,
      record.tenantId, record.userId, record.connectionId, JSON.stringify(record));
    return record;
  }

  private loadConsent(consentId: string): WorkspaceConsent | null {
    const rows = this.sql.rows(
      "SELECT metadata FROM workspace_consents WHERE tenant_id = ? AND user_id = ? AND consent_id = ?",
      this.tenantId, this.userId, consentId);
    return rows.length ? JSON.parse(String(rows[0]!.metadata)) as WorkspaceConsent : null;
  }
}
