// Credential reference/handle types for account access (F1, unit U18).
// A CredentialRef is the only handle callers hold: it names one stored
// credential without carrying any secret material. Plaintext exists only as
// CredentialMaterial at the store boundary and inside the vault's decrypt
// path — never in a reference, an audit record, or a log line (F1-R1, F1-R12).
export interface CredentialRef { tenantId: string; userId: string; credentialId: string }

// The separately supplied school credential fields (F1 task card, U18 input).
// loginId is whatever identifier the login process must submit (F1-R3: the
// student number, never the vault account's email-form username).
export interface CredentialMaterial { loginId: string; password: string }

export interface CredentialStoreInput {
  tenantId: string; userId: string; credentialId: string; material: CredentialMaterial;
}
export interface CredentialGetInput { tenantId: string; userId: string; credentialId: string }
export interface CredentialRevokeInput { tenantId: string; userId: string; credentialId: string }

export interface CredentialStoreOutput { ref: CredentialRef }

// A get never returns plaintext as an action result: the gateway persists
// results into the audit store, and audit records carry no secret material
// (F1-R13). Instead a successful get issues a single-use lease; the internal
// consumer claims it directly from the vault (DESIGN §6.1 leaseForOperation).
// Absence is an explicit result, not an error: a revoked or never-stored
// credential reads back as { status: "absent" }.
export type CredentialGetOutput = { status: "leased"; lease: string } | { status: "absent" };
export type CredentialRevokeOutput = { status: "revoked" } | { status: "absent" };
