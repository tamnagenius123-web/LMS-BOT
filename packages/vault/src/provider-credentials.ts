import { randomBytes } from "node:crypto";
import type { ConnectionKind } from "../../contracts/src/provider-connection.js";
import type {
  ProviderCredentialPayload, ProviderCredentialRef,
} from "../../contracts/src/provider-credentials.js";
import { CredentialVaultError, openSealed, seal, type MasterKeyPort } from "./credentials.js";
import type { SqlPort } from "./sql.js";

// Provider credential envelopes (unit BK02): the ciphertext authority for
// BYOK provider secrets, beside the U18 school-credential vault and under
// the same UserSecretDO ownership. The cryptographic mechanism is U18's,
// reused as-is (per-envelope data key wrapped by the injected master key,
// AES-256-GCM) — what changes is the payload and the binding: the plaintext
// is an explicit typed provider payload (contracts/provider-credentials),
// and the associated data binds tenant, user, connection, credential kind
// AND credential version, so an envelope transplanted to another user or
// connection, or relabelled to another kind, cannot be decrypted there.
//
// Versioning is monotonic per ref and kept in a counter row outside the
// envelope: storing again rotates to the next version, a read pinned to an
// older version is refused as stale, an envelope row rolled back to an
// older version fails against the counter, and revocation deletes both
// rows — the version and its leases die with it (memo §5). Readback of the
// stored record is ciphertext-only, exactly like U18.

interface StoredProviderEnvelope {
  version: 1; keyVersion: string; kind: ConnectionKind; credentialVersion: number;
  dekNonce: string; wrappedDek: string; payloadNonce: string; ciphertext: string;
}

const KEY_BYTES = 32;
const API_KEY_KINDS: ReadonlySet<string> = new Set([
  "openai-api-key", "anthropic-api-key", "openrouter-api-key", "ssu-baze-api-key",
]);
// OAuth kinds carry access/refresh tokens, never a key: ChatGPT sign-in
// (BK02) and Google Workspace (GW01) share the exact token shape.
const OAUTH_KINDS: ReadonlySet<string> = new Set(["chatgpt-sign-in", "google-workspace"]);
const refKeyOf = (ref: ProviderCredentialRef): string =>
  JSON.stringify([ref.tenantId, ref.userId, ref.connectionId]);
const aad = (ref: ProviderCredentialRef, kind: ConnectionKind, credentialVersion: number, part: "wrap" | "payload"): Buffer =>
  Buffer.from(JSON.stringify(
    [ref.tenantId, ref.userId, ref.connectionId, kind, credentialVersion, "v1", part]), "utf8");

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;

// Exact shape only: an unknown key is a refusal, not something to ignore.
// A payload carrying loginId/password fields — a provider key disguised as
// a school password — is not a provider payload at all.
export function isProviderCredentialPayload(value: unknown): value is ProviderCredentialPayload {
  const p = fields(value);
  if (!p || typeof p.kind !== "string") return false;
  if (API_KEY_KINDS.has(p.kind))
    return Object.keys(p).every(key => key === "kind" || key === "apiKey") && text(p.apiKey);
  if (OAUTH_KINDS.has(p.kind))
    return Object.keys(p).every(key => key === "kind" || key === "accessToken" || key === "refreshToken")
      && text(p.accessToken) && (p.refreshToken === undefined || text(p.refreshToken));
  return false;
}

function isEnvelope(value: unknown): value is StoredProviderEnvelope {
  const e = fields(value);
  return !!e && e.version === 1 && typeof e.keyVersion === "string"
    && (API_KEY_KINDS.has(e.kind as string) || OAUTH_KINDS.has(e.kind as string))
    && Number.isInteger(e.credentialVersion) && (e.credentialVersion as number) >= 1
    && typeof e.dekNonce === "string" && typeof e.wrappedDek === "string"
    && typeof e.payloadNonce === "string" && typeof e.ciphertext === "string";
}

export class ProviderCredentialVault {
  // Leases are ephemeral and version-bound: a lease records the credential
  // version it was issued under, and a rotation or revocation makes it
  // claim nothing. Only the ref and version are held — plaintext is
  // decrypted at claim time.
  private readonly leases = new Map<string, { refKey: string; version: number }>();

  constructor(private readonly sql: SqlPort, private readonly keys: MasterKeyPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS provider_credential_secrets (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, connection_id TEXT NOT NULL,
      envelope TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, connection_id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS provider_credential_versions (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, connection_id TEXT NOT NULL,
      version INTEGER NOT NULL, PRIMARY KEY (tenant_id, user_id, connection_id))`);
  }

  // Seals the payload under the next credential version and returns it.
  // Storing is rotation: previous envelopes are overwritten, and reads or
  // leases pinned to an older version fail from this point on.
  store(ref: ProviderCredentialRef, payload: ProviderCredentialPayload): number {
    if (!isProviderCredentialPayload(payload))
      throw new CredentialVaultError("provider_payload_invalid", "payload is not a typed provider credential payload");
    const version = (this.currentVersion(ref) ?? 0) + 1;
    const dek = randomBytes(KEY_BYTES);
    const wrapped = seal(this.masterKey(), aad(ref, payload.kind, version, "wrap"), dek);
    const body = seal(dek, aad(ref, payload.kind, version, "payload"), Buffer.from(JSON.stringify(payload), "utf8"));
    const envelope: StoredProviderEnvelope = {
      version: 1, keyVersion: this.keys.keyVersion, kind: payload.kind, credentialVersion: version,
      dekNonce: wrapped.nonce.toString("base64"), wrappedDek: wrapped.sealed.toString("base64"),
      payloadNonce: body.nonce.toString("base64"), ciphertext: body.sealed.toString("base64"),
    };
    this.sql.run(`INSERT INTO provider_credential_secrets(tenant_id, user_id, connection_id, envelope) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, connection_id) DO UPDATE SET envelope = excluded.envelope`,
      ref.tenantId, ref.userId, ref.connectionId, JSON.stringify(envelope));
    this.sql.run(`INSERT INTO provider_credential_versions(tenant_id, user_id, connection_id, version) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, connection_id) DO UPDATE SET version = excluded.version`,
      ref.tenantId, ref.userId, ref.connectionId, version);
    return version;
  }

  // Null when absent (never stored, or revoked). With expectedVersion, the
  // read is pinned: anything but the current version is refused as stale
  // instead of silently serving rotated material. Throws
  // CredentialVaultError when a stored envelope cannot be authenticated —
  // tampering, a transplanted or rolled-back row, or the wrong key must
  // never surface as a wrong-but-plausible result.
  retrieve(ref: ProviderCredentialRef, expectedVersion?: number): ProviderCredentialPayload | null {
    const envelope = this.storedEnvelope(ref);
    if (!envelope) return null;
    if (this.currentVersion(ref) !== envelope.credentialVersion)
      throw new CredentialVaultError("credential_integrity", "stored envelope version does not match the current credential version");
    if (expectedVersion !== undefined && expectedVersion !== envelope.credentialVersion)
      throw new CredentialVaultError("credential_version_stale",
        `credential version ${expectedVersion} is no longer current (current: ${envelope.credentialVersion})`);
    if (envelope.keyVersion !== this.keys.keyVersion)
      throw new CredentialVaultError("credential_key_version", "credential was sealed under a different key version");
    const dek = openSealed(this.masterKey(), aad(ref, envelope.kind, envelope.credentialVersion, "wrap"),
      envelope.dekNonce, envelope.wrappedDek);
    const plain = openSealed(dek, aad(ref, envelope.kind, envelope.credentialVersion, "payload"),
      envelope.payloadNonce, envelope.ciphertext);
    let parsed: unknown;
    try { parsed = JSON.parse(plain.toString("utf8")); }
    catch { throw new CredentialVaultError("credential_integrity", "credential plaintext is not the stored payload"); }
    if (!isProviderCredentialPayload(parsed) || parsed.kind !== envelope.kind)
      throw new CredentialVaultError("credential_integrity", "credential plaintext is not the stored payload");
    return parsed;
  }

  currentVersion(ref: ProviderCredentialRef): number | null {
    const rows = this.sql.rows(
      "SELECT version FROM provider_credential_versions WHERE tenant_id = ? AND user_id = ? AND connection_id = ?",
      ref.tenantId, ref.userId, ref.connectionId);
    return rows.length ? Number(rows[0]!.version) : null;
  }

  // Deletion is the revocation: envelope and version counter are gone,
  // later reads return absence, and outstanding leases claim nothing.
  revoke(ref: ProviderCredentialRef): boolean {
    const removed = this.sql.rows(
      `DELETE FROM provider_credential_secrets WHERE tenant_id = ? AND user_id = ? AND connection_id = ? RETURNING connection_id`,
      ref.tenantId, ref.userId, ref.connectionId);
    this.sql.run("DELETE FROM provider_credential_versions WHERE tenant_id = ? AND user_id = ? AND connection_id = ?",
      ref.tenantId, ref.userId, ref.connectionId);
    for (const [lease, bound] of this.leases) if (bound.refKey === refKeyOf(ref)) this.leases.delete(lease);
    return removed.length > 0;
  }

  // Readback of the stored record itself (ciphertext only) — the surface
  // an acceptance readback inspects to prove nothing plaintext is at rest.
  storedEnvelope(ref: ProviderCredentialRef): StoredProviderEnvelope | null {
    const rows = this.sql.rows(
      "SELECT envelope FROM provider_credential_secrets WHERE tenant_id = ? AND user_id = ? AND connection_id = ?",
      ref.tenantId, ref.userId, ref.connectionId);
    if (!rows.length) return null;
    let parsed: unknown;
    try { parsed = JSON.parse(String(rows[0]!.envelope)); }
    catch { throw new CredentialVaultError("credential_integrity", "stored provider envelope is not readable"); }
    if (!isEnvelope(parsed))
      throw new CredentialVaultError("credential_integrity", "stored provider envelope is not readable");
    return parsed;
  }

  lease(ref: ProviderCredentialRef): string | null {
    const envelope = this.storedEnvelope(ref);
    if (!envelope) return null;
    const id = randomBytes(16).toString("hex");
    this.leases.set(id, { refKey: refKeyOf(ref), version: envelope.credentialVersion });
    return id;
  }

  // Single-use and scope- and version-bound: the lease is consumed by any
  // claim attempt, and a claim naming a different ref, or one made after
  // the credential rotated or was revoked, returns null.
  claimLease(lease: string, ref: ProviderCredentialRef): ProviderCredentialPayload | null {
    const bound = this.leases.get(lease);
    if (bound === undefined) return null;
    this.leases.delete(lease);
    if (bound.refKey !== refKeyOf(ref)) return null;
    const envelope = this.storedEnvelope(ref);
    if (!envelope || envelope.credentialVersion !== bound.version) return null;
    return this.retrieve(ref, bound.version);
  }

  private masterKey(): Uint8Array {
    const key = this.keys.masterKey();
    if (key.length !== KEY_BYTES)
      throw new CredentialVaultError("credential_key_invalid", "master key must be exactly 32 bytes");
    return key;
  }
}
