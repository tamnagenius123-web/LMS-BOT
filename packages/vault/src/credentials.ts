import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type {
  CredentialGetInput, CredentialGetOutput, CredentialMaterial, CredentialRef,
  CredentialRevokeInput, CredentialRevokeOutput, CredentialStoreInput, CredentialStoreOutput,
} from "../../contracts/src/credentials.js";
import type { ActionRegistration } from "../../contracts/src/gateway.js";
import type { PluginManifest } from "../../contracts/src/plugin.js";
import type { SqlPort } from "./sql.js";

// Credential vault (F1, unit U18): the sole ciphertext authority for school
// credentials at this layer. Each credential is envelope-encrypted under its
// own data key; the data key is wrapped by a master key that comes only from
// the injected key source — never from code, fixtures, or this repository.
// AES-256-GCM associated data binds tenant, user, credential id and envelope
// version, so a row transplanted to another scope cannot be decrypted there.
// Storage is one row per (tenant, user, credential id) over SqlPort; replacing
// a credential overwrites its ciphertext, revoking deletes the row outright.
// There is deliberately no key-rotation framework (DESIGN §6.1 demo scope):
// the key version is recorded per envelope and a mismatched key source fails
// closed instead of decrypting under the wrong key.
//
// Entrypoints construct action inputs from the authenticated context (the
// runtime browser-handle pattern): the gateway refuses an input naming
// another tenant or another user (inputTenant/inputUser), and the storage
// keying plus AAD binding below mean a mis-scoped read finds no row and
// could not decrypt one anyway.

export class CredentialVaultError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CredentialVaultError";
    this.code = code;
  }
}

// The master (wrapping) key source. Production wires this to the deployment's
// secret configuration; tests inject synthetic keys. The key bytes themselves
// are never logged, returned, or stored.
export interface MasterKeyPort {
  readonly keyVersion: string;
  masterKey(): Uint8Array; // exactly 32 bytes
}

export function masterKeyFromBase64(encoded: string, keyVersion: string): MasterKeyPort {
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32)
    throw new CredentialVaultError("credential_key_invalid", "master key must decode to exactly 32 bytes");
  return { keyVersion, masterKey: () => new Uint8Array(key) };
}

export function masterKeyFromEnv(
  env: Readonly<Record<string, string | undefined>>, variable: string, keyVersion: string,
): MasterKeyPort {
  const encoded = env[variable];
  if (!encoded)
    throw new CredentialVaultError("credential_key_missing", `master key variable is not set: ${variable}`);
  return masterKeyFromBase64(encoded, keyVersion);
}

interface StoredEnvelope {
  version: 1; keyVersion: string;
  dekNonce: string; wrappedDek: string; payloadNonce: string; ciphertext: string;
}

const NONCE_BYTES = 12, TAG_BYTES = 16, KEY_BYTES = 32;
const refKeyOf = (ref: CredentialRef): string => JSON.stringify([ref.tenantId, ref.userId, ref.credentialId]);
const aad = (ref: CredentialRef, part: "wrap" | "payload"): Buffer =>
  Buffer.from(JSON.stringify([ref.tenantId, ref.userId, ref.credentialId, "v1", part]), "utf8");

export function seal(key: Uint8Array, aadBytes: Buffer, plaintext: Buffer): { nonce: Buffer; sealed: Buffer } {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aadBytes);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { nonce, sealed: Buffer.concat([body, cipher.getAuthTag()]) };
}

export function openSealed(key: Uint8Array, aadBytes: Buffer, nonceB64: string, sealedB64: string): Buffer {
  try {
    const nonce = Buffer.from(nonceB64, "base64");
    const sealed = Buffer.from(sealedB64, "base64");
    if (nonce.length !== NONCE_BYTES || sealed.length <= TAG_BYTES) throw new Error("malformed envelope field");
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAAD(aadBytes);
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)), decipher.final()]);
  } catch {
    throw new CredentialVaultError("credential_integrity", "credential envelope failed authentication");
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function isEnvelope(value: unknown): value is StoredEnvelope {
  const e = fields(value);
  return !!e && e.version === 1 && typeof e.keyVersion === "string"
    && typeof e.dekNonce === "string" && typeof e.wrappedDek === "string"
    && typeof e.payloadNonce === "string" && typeof e.ciphertext === "string";
}

function isMaterial(value: unknown): value is CredentialMaterial {
  const m = fields(value);
  return !!m && text(m.loginId) && text(m.password);
}

export class CredentialVault {
  // Leases are ephemeral by design: an unclaimed lease dies with the process,
  // and claiming is single-use. Only the ref is held — plaintext is decrypted
  // at claim time, so a lease issued before a revoke claims nothing.
  private readonly leases = new Map<string, string>();

  constructor(private readonly sql: SqlPort, private readonly keys: MasterKeyPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS credential_secrets (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, credential_id TEXT NOT NULL,
      envelope TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, credential_id))`);
  }

  store(ref: CredentialRef, material: CredentialMaterial): void {
    const dek = randomBytes(KEY_BYTES);
    const wrapped = seal(this.masterKey(), aad(ref, "wrap"), dek);
    const payload = seal(dek, aad(ref, "payload"), Buffer.from(JSON.stringify(material), "utf8"));
    const envelope: StoredEnvelope = {
      version: 1, keyVersion: this.keys.keyVersion,
      dekNonce: wrapped.nonce.toString("base64"), wrappedDek: wrapped.sealed.toString("base64"),
      payloadNonce: payload.nonce.toString("base64"), ciphertext: payload.sealed.toString("base64"),
    };
    this.sql.run(`INSERT INTO credential_secrets(tenant_id, user_id, credential_id, envelope) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, credential_id) DO UPDATE SET envelope = excluded.envelope`,
      ref.tenantId, ref.userId, ref.credentialId, JSON.stringify(envelope));
  }

  // Null when absent (never stored, or revoked). Throws CredentialVaultError
  // when a stored envelope cannot be authenticated — tampering, a transplanted
  // row, or the wrong key must never surface as a wrong-but-plausible result.
  retrieve(ref: CredentialRef): CredentialMaterial | null {
    const envelope = this.storedEnvelope(ref);
    if (!envelope) return null;
    if (envelope.keyVersion !== this.keys.keyVersion)
      throw new CredentialVaultError("credential_key_version", "credential was sealed under a different key version");
    const dek = openSealed(this.masterKey(), aad(ref, "wrap"), envelope.dekNonce, envelope.wrappedDek);
    const plain = openSealed(dek, aad(ref, "payload"), envelope.payloadNonce, envelope.ciphertext);
    let parsed: unknown;
    try { parsed = JSON.parse(plain.toString("utf8")); }
    catch { throw new CredentialVaultError("credential_integrity", "credential plaintext is not the stored material"); }
    if (!isMaterial(parsed))
      throw new CredentialVaultError("credential_integrity", "credential plaintext is not the stored material");
    return parsed;
  }

  // Deletion is the revocation: the row and its ciphertext are gone, later
  // reads return absence, and outstanding leases for the ref claim nothing.
  revoke(ref: CredentialRef): boolean {
    const removed = this.sql.rows(
      `DELETE FROM credential_secrets WHERE tenant_id = ? AND user_id = ? AND credential_id = ? RETURNING credential_id`,
      ref.tenantId, ref.userId, ref.credentialId);
    for (const [lease, bound] of this.leases) if (bound === refKeyOf(ref)) this.leases.delete(lease);
    return removed.length > 0;
  }

  // Readback of the stored record itself (ciphertext only) — the surface the
  // F1 acceptance readback inspects to prove nothing plaintext is at rest.
  storedEnvelope(ref: CredentialRef): StoredEnvelope | null {
    const rows = this.sql.rows(
      "SELECT envelope FROM credential_secrets WHERE tenant_id = ? AND user_id = ? AND credential_id = ?",
      ref.tenantId, ref.userId, ref.credentialId);
    if (!rows.length) return null;
    let parsed: unknown;
    try { parsed = JSON.parse(String(rows[0]!.envelope)); }
    catch { throw new CredentialVaultError("credential_integrity", "stored credential envelope is not readable"); }
    if (!isEnvelope(parsed))
      throw new CredentialVaultError("credential_integrity", "stored credential envelope is not readable");
    return parsed;
  }

  lease(ref: CredentialRef): string | null {
    if (!this.storedEnvelope(ref)) return null;
    const id = randomBytes(16).toString("hex");
    this.leases.set(id, refKeyOf(ref));
    return id;
  }

  // Single-use and scope-bound: the lease is consumed by any claim attempt,
  // and a claim naming a different ref than the lease was issued for — or one
  // made after revocation — returns null.
  claimLease(lease: string, ref: CredentialRef): CredentialMaterial | null {
    const bound = this.leases.get(lease);
    if (bound === undefined) return null;
    this.leases.delete(lease);
    if (bound !== refKeyOf(ref)) return null;
    return this.retrieve(ref);
  }

  private masterKey(): Uint8Array {
    const key = this.keys.masterKey();
    if (key.length !== KEY_BYTES)
      throw new CredentialVaultError("credential_key_invalid", "master key must be exactly 32 bytes");
    return key;
  }
}

const REF_KEYS: ReadonlySet<string> = new Set(["tenantId", "userId", "credentialId"]);
const STORE_KEYS: ReadonlySet<string> = new Set(["tenantId", "userId", "credentialId", "material"]);
const MATERIAL_KEYS: ReadonlySet<string> = new Set(["loginId", "password"]);
const isScopedRef = (value: unknown): boolean => {
  const input = fields(value);
  return !!input && Object.keys(input).every(key => REF_KEYS.has(key))
    && text(input.tenantId) && text(input.userId) && text(input.credentialId);
};
// Exact shape only, like every registration: an unknown key is a refusal, not something to ignore.
export function isCredentialStoreInput(value: unknown): value is CredentialStoreInput {
  const input = fields(value);
  if (!input || !Object.keys(input).every(key => STORE_KEYS.has(key))
    || !text(input.tenantId) || !text(input.userId) || !text(input.credentialId)) return false;
  const material = fields(input.material);
  return !!material && Object.keys(material).every(key => MATERIAL_KEYS.has(key))
    && text(material.loginId) && text(material.password);
}
export function isCredentialGetInput(value: unknown): value is CredentialGetInput { return isScopedRef(value); }
export function isCredentialRevokeInput(value: unknown): value is CredentialRevokeInput { return isScopedRef(value); }

const manifest: PluginManifest = {
  id: "credentials", version: "0.1.0", contractVersion: "1",
  inputs: ["CredentialMaterial", "CredentialRef"], outputs: ["CredentialRef", "CredentialLease"],
  capabilities: ["write-internal"],
  stages: { store: { kind: "code" }, get: { kind: "code" }, revoke: { kind: "code" } },
};
const refOf = (input: CredentialRef): CredentialRef =>
  ({ tenantId: input.tenantId, userId: input.userId, credentialId: input.credentialId });

export function credentialStoreAction(vault: CredentialVault): ActionRegistration<CredentialStoreInput, CredentialStoreOutput> {
  return { id: "credentials.store", manifest, capabilities: manifest.capabilities,
    validateInput: isCredentialStoreInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    secretInput: ["material.password"],
    execute: async input => { const ref = refOf(input); vault.store(ref, input.material); return { ref }; } };
}
export function credentialGetAction(vault: CredentialVault): ActionRegistration<CredentialGetInput, CredentialGetOutput> {
  return { id: "credentials.get", manifest, capabilities: manifest.capabilities,
    validateInput: isCredentialGetInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    secretResult: ["lease"],
    execute: async input => {
      const lease = vault.lease(refOf(input));
      return lease !== null ? { status: "leased" as const, lease } : { status: "absent" as const };
    } };
}
export function credentialRevokeAction(vault: CredentialVault): ActionRegistration<CredentialRevokeInput, CredentialRevokeOutput> {
  return { id: "credentials.revoke", manifest, capabilities: manifest.capabilities,
    validateInput: isCredentialRevokeInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: async input => vault.revoke(refOf(input)) ? { status: "revoked" as const } : { status: "absent" as const } };
}
