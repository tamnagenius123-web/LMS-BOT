import { createHash, randomBytes } from "node:crypto";
import {
  GOOGLE_WORKSPACE_CONNECTION_ID, WORKSPACE_IDENTITY_SCOPE_URI, WORKSPACE_SCOPES, WORKSPACE_SCOPE_URIS,
  workspaceScopeOfUri, type GoogleOAuthPort, type WorkspaceConnectionRecord,
  type WorkspaceConsent, type WorkspaceReadback, type WorkspaceScope,
} from "../../contracts/src/workspace-connection.js";
import type { ProviderCredentialPayload } from "../../contracts/src/provider-credentials.js";
import { CredentialVaultError } from "../../vault/src/credentials.js";
import type { ProviderCredentialVault } from "../../vault/src/provider-credentials.js";
import type { SqlPort } from "../../vault/src/sql.js";

export type WorkspaceRefusalCode =
  | "no_connection" // no workspace connection for this tenant/user
  | "consent_not_found" // unknown or already-consumed consent
  | "consent_state_mismatch" // the callback state is not the issued nonce
  | "scope_grant_mismatch" // Google granted a scope the consent never requested
  | "scope_not_granted" // the lease names a scope outside the granted consent
  | "connection_not_active" // the connection is disabled (revoked)
  | "credential_missing" // the envelope is absent or rotated past the pinned version
  | "reauth_required" // the credential can no longer produce a token; reconnect
  | "account_unknown"; // U133: the connection names no Google account (made before U133); reconnect once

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

// codeChallenge is the PKCE S256 challenge for the authorization URL; its
// verifier stays in the stored consent and is used once, at completion.
export interface BeginConnectResult { consent: WorkspaceConsent; scopeUris: string[]; codeChallenge: string }
export interface AccessTokenLease { accessToken: string; credentialVersion: number; expiresAt: number | null }
export type WorkspaceRevokeOutput = { status: "revoked" } | { status: "absent" };

type StoredConsent = WorkspaceConsent & { authorityEpoch?: number; codeVerifier?: string };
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
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_connection_epochs (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, epoch INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, user_id))`);
  }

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
    const codeVerifier = randomBytes(32).toString("base64url");
    this.sql.run(`INSERT INTO workspace_consents(tenant_id, user_id, consent_id, metadata) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, consent_id) DO UPDATE SET metadata = excluded.metadata`,
      this.tenantId, this.userId, consent.consentId,
      JSON.stringify({ ...consent, authorityEpoch: this.authorityEpoch(), codeVerifier }));
    return { consent, scopeUris: scopes.map(s => WORKSPACE_SCOPE_URIS[s]),
      codeChallenge: createHash("sha256").update(codeVerifier).digest("base64url") };
  }

  async completeConnect(consentId: string, state: string, code: string): Promise<WorkspaceConnectionRecord> {
    const consent = this.loadConsent(consentId);
    if (!consent)
      throw new WorkspaceConnectionRefusal("consent_not_found", `no pending consent ${consentId} for this tenant/user`);
    if (state !== consent.state)
      throw new WorkspaceConnectionRefusal("consent_state_mismatch", "the callback state does not match the issued consent nonce");
    const epoch = consent.authorityEpoch, codeVerifier = consent.codeVerifier;
    if (epoch === undefined || codeVerifier === undefined)
      throw new WorkspaceConnectionRefusal("consent_not_found", "legacy consent cannot prove current authority; start a fresh consent");
    this.assertAuthority(epoch);
    this.sql.run("DELETE FROM workspace_consents WHERE tenant_id = ? AND user_id = ? AND consent_id = ?",
      this.tenantId, this.userId, consentId);
    const grant = await this.deps.oauth.exchangeCode(code, codeVerifier);
    const granted: WorkspaceScope[] = [];
    for (const uri of grant.grantedScopeUris) {
      if (uri === WORKSPACE_IDENTITY_SCOPE_URI) continue; // U133: the identity scope grants no data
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
    const accountKey = grant.subject ? this.accountKeyOf(grant.subject) : null;
    return this.sql.transaction(() => {
      this.assertAuthority(epoch);
      this.advanceAuthority();
      // U133: the account before this consent (a revoked record keeps it), so a different account is noted.
      const before = this.loadRecord()?.accountKey ?? null;
      const credentialVersion = this.deps.credentials.store(this.ref(), payload);
      const now = this.now();
      return this.saveRecord({
        connectionId: GOOGLE_WORKSPACE_CONNECTION_ID, tenantId: this.tenantId, userId: this.userId,
        status: "active", grantedScopes: WORKSPACE_SCOPES.filter(s => granted.includes(s)),
        credentialVersion, accessTokenExpiresAt: now + grant.expiresInSec * 1000,
        consentedAt: now, updatedAt: now,
        accountKey, accountChangedAt: before !== null && accountKey !== null && before !== accountKey ? now : null,
      });
    });
  }

  // U133: the stored name of a Google account: a hash over a domain tag, this owner and Google's subject. It compares
  // accounts for this owner only; the subject itself is never stored.
  private accountKeyOf(subject: string): string {
    return createHash("sha256").update(["lms-bot/google-account/v1", this.tenantId, this.userId, subject].join("\0")).digest("hex");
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

  // The credential version and scope of the last token this service leased (U65: a Google 401 names that grant; U95: a
  // Google missing-scope 403 names that scope).
  private leasedVersion: number | null = null;
  private leasedScope: WorkspaceScope | null = null;

  /** U65: Google answered 401 to a call made with this service's last lease, so the grant is gone (revoked in Google).
   *  Marks the connection reauth_required, unless it changed since that lease (reconnected, rotated or revoked). */
  grantRejected(): void {
    const leased = this.leasedVersion;
    if (leased === null) return;
    this.sql.transaction(() => {
      const record = this.loadRecord();
      if (record?.status === "active" && record.credentialVersion === leased)
        this.saveRecord({ ...record, status: "reauth_required", updatedAt: this.now() });
    });
  }

  /** U95: Google answered that the last lease's token lacks its scope, so that one scope is no longer granted (the other
   *  operations keep working). Same guard as grantRejected: only when the connection is still that leased grant. */
  scopeRejected(): void {
    const leased = this.leasedVersion, scope = this.leasedScope;
    if (leased === null || scope === null) return;
    this.sql.transaction(() => {
      const record = this.loadRecord();
      if (record?.status === "active" && record.credentialVersion === leased && record.grantedScopes.includes(scope))
        this.saveRecord({ ...record, grantedScopes: record.grantedScopes.filter(s => s !== scope), updatedAt: this.now() });
    });
  }

  async leaseAccessToken(scope: WorkspaceScope): Promise<AccessTokenLease> {
    const lease = await this.lease(scope);
    this.leasedVersion = lease.credentialVersion;
    this.leasedScope = scope;
    return lease;
  }

  private async lease(scope: WorkspaceScope): Promise<AccessTokenLease> {
    const epoch = this.authorityEpoch();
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
      this.sql.transaction(() => {
        this.assertAuthority(epoch, record.credentialVersion);
        this.saveRecord({ ...record, status: "reauth_required", updatedAt: this.now() });
      });
      throw new WorkspaceConnectionRefusal("reauth_required", "the refresh grant was rejected; a new consent is required");
    }
    const next: GoogleOAuthPayload = {
      kind: "google-workspace", accessToken: grant.accessToken,
      refreshToken: grant.refreshToken ?? payload.refreshToken,
    };
    return this.sql.transaction(() => {
      this.assertAuthority(epoch, record.credentialVersion);
      const credentialVersion = this.deps.credentials.store(this.ref(), next);
      const expiresAt = this.now() + grant.expiresInSec * 1000;
      this.saveRecord({ ...record, credentialVersion, accessTokenExpiresAt: expiresAt, updatedAt: this.now() });
      return { accessToken: grant.accessToken, credentialVersion, expiresAt };
    });
  }

  async revoke(): Promise<WorkspaceRevokeOutput> {
    const { accessToken, status } = this.sql.transaction(() => {
      const record = this.loadRecord();
      let payload: ProviderCredentialPayload | null = null;
      try { payload = this.deps.credentials.retrieve(this.ref()); } catch { payload = null; }
      // Keep the fence after deletion: vault versions restart at one on reconnect.
      this.advanceAuthority();
      this.sql.run("DELETE FROM workspace_consents WHERE tenant_id = ? AND user_id = ?", this.tenantId, this.userId);
      this.deps.credentials.revoke(this.ref());
      if (record) this.saveRecord({
        ...record, status: "disabled", grantedScopes: [], credentialVersion: 0,
        accessTokenExpiresAt: null, updatedAt: this.now(),
      });
      return {
        accessToken: payload?.kind === "google-workspace" ? payload.accessToken : null,
        status: !record || record.status === "disabled" ? "absent" as const : "revoked" as const,
      };
    });
    if (accessToken) {
      try { await this.deps.oauth.revoke(accessToken); } catch { /* already revoked locally */ }
    }
    return { status };
  }

  private authorityEpoch(): number {
    this.sql.run("INSERT OR IGNORE INTO workspace_connection_epochs VALUES (?, ?, 0)", this.tenantId, this.userId);
    return Number(this.sql.rows("SELECT epoch FROM workspace_connection_epochs WHERE tenant_id = ? AND user_id = ?",
      this.tenantId, this.userId)[0]!.epoch);
  }

  private advanceAuthority(): void {
    this.authorityEpoch();
    this.sql.run("UPDATE workspace_connection_epochs SET epoch = epoch + 1 WHERE tenant_id = ? AND user_id = ?",
      this.tenantId, this.userId);
  }

  private assertAuthority(epoch: number, credentialVersion?: number): void {
    const current = credentialVersion === undefined ? null : this.loadRecord();
    if (this.authorityEpoch() !== epoch || (credentialVersion !== undefined &&
        (current?.status !== "active" || current.credentialVersion !== credentialVersion)))
      throw new WorkspaceConnectionRefusal("connection_not_active", "workspace authority changed while OAuth was pending");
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

  private loadConsent(consentId: string): StoredConsent | null {
    const rows = this.sql.rows(
      "SELECT metadata FROM workspace_consents WHERE tenant_id = ? AND user_id = ? AND consent_id = ?",
      this.tenantId, this.userId, consentId);
    return rows.length ? JSON.parse(String(rows[0]!.metadata)) as StoredConsent : null;
  }
}
