// The HTTP GoogleOAuthPort (GW06): the authorization URL, the token
// exchange with PKCE, refresh, and revocation against Google's OAuth 2.0
// endpoints. The client secret comes from the deployment's secret
// binding through `config` and is sent only in the token request body.
import type { GoogleOAuthPort, GoogleTokenGrant } from "../../contracts/src/workspace-connection.js";
import { GoogleApiError, googleCall, isObject, type GoogleFetch } from "./google-http.js";

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export interface GoogleOAuthClientConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

// The consent screen URL. Offline access asks for a refresh token,
// include_granted_scopes keeps earlier grants (incremental consent),
// and Google's granular consent lets the user grant a subset of the
// scopes; the token answer reports what was actually granted.
export function googleAuthorizationUrl(config: Pick<GoogleOAuthClientConfig, "clientId" | "redirectUri">,
  consent: { state: string; scopeUris: readonly string[]; codeChallenge: string }): string {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
    scope: consent.scopeUris.join(" "), state: consent.state,
    code_challenge: consent.codeChallenge, code_challenge_method: "S256",
    access_type: "offline", include_granted_scopes: "true", prompt: "consent",
  }).toString();
  return url.toString();
}

function tokenGrant(body: unknown, requireScope: true): GoogleTokenGrant;
function tokenGrant(body: unknown, requireScope: false): Omit<GoogleTokenGrant, "grantedScopeUris">;
function tokenGrant(body: unknown, requireScope: boolean): GoogleTokenGrant | Omit<GoogleTokenGrant, "grantedScopeUris"> {
  if (!isObject(body) || typeof body.access_token !== "string" || !body.access_token
    || typeof body.expires_in !== "number" || !(body.expires_in > 0)
    || (body.refresh_token !== undefined && typeof body.refresh_token !== "string")
    || (requireScope && typeof body.scope !== "string"))
    throw new GoogleApiError(502, "malformed_token_response");
  const grant = {
    accessToken: body.access_token, expiresInSec: body.expires_in,
    ...(typeof body.refresh_token === "string" ? { refreshToken: body.refresh_token } : {}),
  };
  return requireScope
    ? { ...grant, grantedScopeUris: (body.scope as string).split(" ").filter(Boolean) }
    : grant;
}

export class GoogleOAuthHttp implements GoogleOAuthPort {
  constructor(private readonly config: GoogleOAuthClientConfig, private readonly fetch: GoogleFetch) {}

  private form(fields: Record<string, string>): RequestInit {
    return { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString() };
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokenGrant> {
    return tokenGrant(await googleCall(this.fetch, GOOGLE_TOKEN_URL, this.form({
      grant_type: "authorization_code", code, code_verifier: codeVerifier,
      client_id: this.config.clientId, client_secret: this.config.clientSecret, redirect_uri: this.config.redirectUri,
    })), true);
  }

  async refresh(refreshToken: string): Promise<Omit<GoogleTokenGrant, "grantedScopeUris">> {
    return tokenGrant(await googleCall(this.fetch, GOOGLE_TOKEN_URL, this.form({
      grant_type: "refresh_token", refresh_token: refreshToken,
      client_id: this.config.clientId, client_secret: this.config.clientSecret,
    })), false);
  }

  async revoke(accessToken: string): Promise<void> {
    await googleCall(this.fetch, GOOGLE_REVOKE_URL, this.form({ token: accessToken }));
  }
}
