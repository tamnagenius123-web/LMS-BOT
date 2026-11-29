import type { ConnectionKind } from "./provider-connection.js";

// Provider credential payloads (BK02).
// Design source: LMS_BOT_DELTA_BYOK_DECIDER_MEMO §3 — API keys and official
// OAuth tokens live in U18 envelope storage under UserSecretDO, distinct
// from school passwords/session material, under an explicit typed provider
// payload: never a provider key disguised as a school password (the U18
// CredentialMaterial shape is loginId/password and is not reused here).
//
// A ProviderCredentialRef names one stored provider credential without
// carrying any secret material. Plaintext exists only as a
// ProviderCredentialPayload at the store boundary and inside the vault's
// decrypt path — never in a reference, an audit record, or a log line.
export interface ProviderCredentialRef { tenantId: string; userId: string; connectionId: string }

// The four API-key connection kinds share one payload shape; the kind
// itself is the discriminator and is bound into the envelope (see the
// vault), so a payload cannot be relabelled to another provider.
export type ApiKeyConnectionKind =
  Exclude<ConnectionKind, "chatgpt-sign-in" | "google-workspace">;

export type ProviderCredentialPayload =
  | { kind: ApiKeyConnectionKind; apiKey: string }
  // Sign in with ChatGPT carries the official OAuth tokens only — no
  // password, no collected key, nothing in the school-password shape.
  | { kind: "chatgpt-sign-in"; accessToken: string; refreshToken?: string }
  // Google Workspace (GW01) carries the Google OAuth tokens only, under
  // the same rule. Granted scopes are nonsecret consent facts and live
  // in the workspace connection record, never in the envelope.
  | { kind: "google-workspace"; accessToken: string; refreshToken?: string };

// The one secret string a dispatch path sends for a payload: the API
// key for key kinds, the access token for OAuth kinds.
export function credentialSecretOf(payload: ProviderCredentialPayload): string {
  return "apiKey" in payload ? payload.apiKey : payload.accessToken;
}

export interface ProviderCredentialStoreInput {
  tenantId: string; userId: string; connectionId: string; payload: ProviderCredentialPayload;
}
export interface ProviderCredentialGetInput { tenantId: string; userId: string; connectionId: string }
export interface ProviderCredentialRevokeInput { tenantId: string; userId: string; connectionId: string }

// Storing returns the credential version the envelope was sealed under:
// rotation is a new store under the next version, and reads pinned to an
// older version fail (memo §5: local disconnect invalidates the version).
export interface ProviderCredentialStoreOutput { ref: ProviderCredentialRef; credentialVersion: number }

// A get never returns plaintext as an action result (audit records carry
// no secret material): a successful get issues a single-use lease, and
// absence is an explicit result, not an error.
export type ProviderCredentialGetOutput = { status: "leased"; lease: string } | { status: "absent" };
export type ProviderCredentialRevokeOutput = { status: "revoked" } | { status: "absent" };
