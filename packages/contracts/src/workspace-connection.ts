// Google Workspace connection contract (GW01).

export const GOOGLE_WORKSPACE_CONNECTION_ID = "google-workspace";

// The consent vocabulary. Each key is one independently grantable
// scope: a user may consent to Drive without Gmail, and a lease for a
// scope the user never granted is refused (scope-specific consent).
export type WorkspaceScope = "drive" | "gmail-read" | "gmail-drafts" | "calendar";

export const WORKSPACE_SCOPES: readonly WorkspaceScope[] =
  ["drive", "gmail-read", "gmail-drafts", "calendar"];

export const WORKSPACE_SCOPE_URIS: Readonly<Record<WorkspaceScope, string>> = {
  drive: "https://www.googleapis.com/auth/drive.file",
  "gmail-read": "https://www.googleapis.com/auth/gmail.readonly",
  "gmail-drafts": "https://www.googleapis.com/auth/gmail.compose",
  calendar: "https://www.googleapis.com/auth/calendar.events",
};

export function workspaceScopeOfUri(uri: string): WorkspaceScope | null {
  for (const scope of WORKSPACE_SCOPES)
    if (WORKSPACE_SCOPE_URIS[scope] === uri) return scope;
  return null;
}

export type WorkspaceConnectionStatus = "active" | "reauth_required" | "disabled";

// Nonsecret metadata only. The OAuth tokens live in the BK02 envelope
// named by (connectionId, credentialVersion); granted scopes are
// consent facts and are recorded here, never in the envelope.
export interface WorkspaceConnectionRecord {
  connectionId: string;
  tenantId: string;
  userId: string;
  status: WorkspaceConnectionStatus;
  grantedScopes: WorkspaceScope[];
  credentialVersion: number;
  accessTokenExpiresAt: number | null; // epoch ms; null when no token is held
  consentedAt: number; // epoch ms of the latest completed consent
  updatedAt: number; // epoch ms
}

// One in-flight consent attempt. `state` is the CSRF nonce the callback
// must echo back; a consent is consumed by the first completion attempt
// that passes the state check, so a code cannot be replayed through it.
export interface WorkspaceConsent {
  consentId: string;
  requestedScopes: WorkspaceScope[];
  state: string;
  createdAt: number; // epoch ms
}

export interface WorkspaceScopeReadback { scope: WorkspaceScope; uri: string; granted: boolean }
export interface WorkspaceReadback {
  connection: WorkspaceConnectionRecord | null;
  scopes: WorkspaceScopeReadback[];
}

// What Google returns for one grant, in the gateway's vocabulary: scope
// URIs as Google reports them (the service maps them to scope keys and
// refuses a grant wider than the consent that asked for it).
export interface GoogleTokenGrant {
  accessToken: string;
  refreshToken?: string;
  expiresInSec: number;
  grantedScopeUris: string[];
}

// The Google-facing seam. exchangeCode and refresh return token grants;
// revoke is Google's token revocation endpoint. exchangeCode carries the
// consent's PKCE verifier (RFC 7636, S256), which never leaves the
// server. The HTTP implementation is packages/providers/src/google-oauth.ts;
// its client configuration is an owner-side deployment step.
export interface GoogleOAuthPort {
  exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokenGrant>;
  refresh(refreshToken: string): Promise<Omit<GoogleTokenGrant, "grantedScopeUris">>;
  revoke(accessToken: string): Promise<void>;
}
