import type { CredentialRef } from "./credentials.js";

// Service-scoped session handles for account access (F1, unit U19).
// One stored credential set is shared by the school systems, but sessions are
// kept separate per system (F1-R8): "lms" and "usaint" are the session records
// DESIGN §6.1 names, and "canvas" is separate because Canvas sits on its own
// domain and needs its own additional login (F1-R7).
export type SessionService = "lms" | "usaint" | "canvas";

// A SessionRef names one session slot: the (tenant, user, service) triple a
// handle is issued into. It carries no secret material.
export interface SessionRef { tenantId: string; userId: string; service: SessionService }

// The U18 linkage point (F1-R11), stated as a contract: issuing a session
// binds it to the fingerprint of the credential envelope stored at issue
// time, and validation compares that fingerprint against the credential's
// current one. Revoking the credential makes the fingerprint null and
// replacing it changes the fingerprint, so both invalidate dependent
// sessions without any cross-module call ordering. A fingerprint is a
// change-detection hash of the stored envelope — never key or plaintext.
export interface CredentialBindingPort {
  fingerprint(ref: CredentialRef): string | null;
}

export interface SessionIssueInput {
  tenantId: string; userId: string; service: SessionService; credentialId: string;
}
export interface SessionValidateInput {
  tenantId: string; userId: string; service: SessionService; handle: string;
}
export interface SessionRevokeInput {
  tenantId: string; userId: string; service: SessionService; handle: string;
}

// The issued handle is a bearer reference, not session material: the cookie
// jar itself stays with the vault's ciphertext authority (DESIGN §6.1) and
// never appears in this unit. Only the handle's hash is stored, so the
// handle at rest exists nowhere in plaintext; presenting it is what proves
// possession. Issuing requires a stored credential to bind to — absence is
// an explicit result, not an error.
export type SessionIssueOutput =
  | { status: "issued"; handle: string; expiresAt: string }
  | { status: "credential_absent" };

// A validity observation (F1 plan): validation never answers with a silent
// empty result. "expired" is the observation the run layer surfaces as
// reauth_required (F1-R6); "credential_changed" covers both revocation and
// replacement of the bound credential (F1-R11); "unknown" covers a handle
// that was never issued into this slot, was replaced by a re-issue, or
// belongs to another scope.
export type SessionValidateOutput =
  | { status: "valid"; expiresAt: string }
  | { status: "expired" }
  | { status: "revoked" }
  | { status: "credential_changed" }
  | { status: "unknown" };

// Revocation is idempotent: a known handle reports "revoked" whether this
// call revoked it or it already was; an unknown handle reports "absent".
export type SessionRevokeOutput = { status: "revoked" } | { status: "absent" };
