// GW06: the owner's Google Workspace connection, hosted inside the
// owner's secret authority (same SQLite, same vault master key). Every
// method authorizes the owner first and answers a plain value, because
// errors do not keep their class across the Durable Object RPC boundary.
import { WORKSPACE_SCOPES, type GoogleOAuthPort, type WorkspaceScope } from "../../../../packages/contracts/src/workspace-connection.js";
import { OPERATIONS, type WorkspaceProofReceipt, type WorkspaceProofRecord } from "../../../../packages/contracts/src/workspace-proof-status.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../../../../packages/providers/src/env-provider.js";
import type { GoogleFetch } from "../../../../packages/providers/src/google-http.js";
import { GoogleOAuthHttp, googleAuthorizationUrl } from "../../../../packages/providers/src/google-oauth.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService, type WorkspaceRefusalCode } from "../../../../packages/providers/src/workspace-connection.js";
import { masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../../../../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

export const GOOGLE_OAUTH_CLIENT_ID_ENV = "GOOGLE_OAUTH_CLIENT_ID";
export const GOOGLE_OAUTH_CLIENT_SECRET_ENV = "GOOGLE_OAUTH_CLIENT_SECRET";

export type WorkspaceBeginResult = { status: "redirect"; authorizationUrl: string } | { status: "unavailable" };
export type WorkspaceCompleteResult =
  | { status: "connected"; grantedScopes: WorkspaceScope[] }
  | { status: "refused"; code: WorkspaceRefusalCode }
  | { status: "failed" } // Google refused or failed the exchange
  | { status: "unavailable" };

// Google's `state` carries the consent id and its nonce; the consent is
// looked up only in the signed-in owner's own store.
const packState = (consentId: string, state: string) => `${consentId}.${state}`;
const unpackState = (value: string) => /^([0-9a-f]{32})\.([0-9a-f]{32})$/.exec(value);

// Without a configured client nothing can reach Google; a local revoke
// still works and its remote call fails quietly inside the service.
const offline: GoogleOAuthPort = {
  exchangeCode: () => Promise.reject(new Error("no Google OAuth client configured")),
  refresh: () => Promise.reject(new Error("no Google OAuth client configured")),
  revoke: () => Promise.reject(new Error("no Google OAuth client configured")),
};

export class WorkspaceAuthority {
  constructor(
    private readonly sql: SqlPort,
    private readonly env: Readonly<Record<string, string | undefined>>,
    private readonly authorize: (tenantId: string, userId: string) => Promise<void>,
    private readonly fetch: GoogleFetch = (url, init) => globalThis.fetch(url, init),
  ) {
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_proof_receipts (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, operation TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('real', 'synthetic')), recorded_at INTEGER NOT NULL)`);
  }

  private client(redirectUri: string) {
    const clientId = this.env[GOOGLE_OAUTH_CLIENT_ID_ENV], clientSecret = this.env[GOOGLE_OAUTH_CLIENT_SECRET_ENV];
    return clientId && clientSecret ? { clientId, clientSecret, redirectUri } : null;
  }

  private service(tenantId: string, userId: string, oauth: GoogleOAuthPort) {
    const credentials = new ProviderCredentialVault(this.sql,
      masterKeyFromEnv(this.env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
    return new WorkspaceConnectionService(tenantId, userId, this.sql, { credentials, oauth });
  }

  async workspaceBegin(tenantId: string, userId: string, redirectUri: string): Promise<WorkspaceBeginResult> {
    await this.authorize(tenantId, userId);
    const client = this.client(redirectUri);
    if (!client) return { status: "unavailable" };
    // The proof needs all four operations; Google's granular consent lets
    // the owner grant fewer, and the grant records exactly what was given.
    const begun = this.service(tenantId, userId, offline).beginConnect(WORKSPACE_SCOPES);
    return { status: "redirect", authorizationUrl: googleAuthorizationUrl(client, {
      state: packState(begun.consent.consentId, begun.consent.state), scopeUris: begun.scopeUris, codeChallenge: begun.codeChallenge }) };
  }

  async workspaceComplete(tenantId: string, userId: string, redirectUri: string, state: string, code: string): Promise<WorkspaceCompleteResult> {
    await this.authorize(tenantId, userId);
    const client = this.client(redirectUri);
    if (!client) return { status: "unavailable" };
    const parts = unpackState(state);
    if (!parts) return { status: "refused", code: "consent_not_found" };
    try {
      const record = await this.service(tenantId, userId, new GoogleOAuthHttp(client, this.fetch))
        .completeConnect(parts[1]!, parts[2]!, code);
      return { status: "connected", grantedScopes: record.grantedScopes };
    } catch (fault) {
      if (fault instanceof WorkspaceConnectionRefusal) return { status: "refused", code: fault.code };
      return { status: "failed" };
    }
  }

  async workspaceRevoke(tenantId: string, userId: string, redirectUri: string): Promise<{ status: "revoked" | "absent" }> {
    await this.authorize(tenantId, userId);
    const client = this.client(redirectUri);
    return this.service(tenantId, userId, client ? new GoogleOAuthHttp(client, this.fetch) : offline).revoke();
  }

  async workspaceRecord(tenantId: string, userId: string): Promise<WorkspaceProofRecord> {
    await this.authorize(tenantId, userId);
    const receipts = this.sql.rows(`SELECT operation, kind, recorded_at FROM workspace_proof_receipts
      WHERE tenant_id = ? AND user_id = ?`, tenantId, userId)
      .filter(row => (OPERATIONS as readonly unknown[]).includes(row.operation))
      .map((row): WorkspaceProofReceipt => ({ tenantId, userId, operation: row.operation as WorkspaceProofReceipt["operation"],
        kind: row.kind === "real" ? "real" : "synthetic", recordedAt: Number(row.recorded_at) }));
    return { readback: this.service(tenantId, userId, offline).readback(), receipts };
  }
}
