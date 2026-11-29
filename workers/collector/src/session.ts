import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { CredentialRef } from "../../../packages/contracts/src/credentials.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  CredentialBindingPort, SessionIssueInput, SessionIssueOutput, SessionRef, SessionRevokeInput,
  SessionRevokeOutput, SessionService, SessionValidateInput, SessionValidateOutput,
} from "../../../packages/contracts/src/sessions.js";
import type { CredentialVault } from "../../../packages/vault/src/credentials.js";
import type { SqlPort } from "../../../packages/vault/src/sql.js";

// Session handle lifecycle (F1, unit U19): the collector stores handles and
// validity observations only — session material (cookies) stays with the
// vault's ciphertext authority (DESIGN §6.1) and is out of this unit, as is
// any live SSU login probing (the U20/U21 scope). A handle is a random bearer
// reference; only its SHA-256 hash is stored, so neither the session store
// nor any readback of it contains a usable handle or any secret.
//
// Expiry is a policy value, not a measured lifetime: the smartID interaction
// expiry / SSU session lifetime is still blank in the originals
// (ORIGINALS_FIELDS §9), so the TTL is injected by the deployment and this
// code claims no default. Expiry is evaluated lazily at validation from the
// injected clock — a row past its expiresAt validates as "expired", never
// silently as valid (F1-R6) — and no background sweep is needed for that.
//
// Entrypoints construct action inputs from the authenticated context (the
// U18 pattern): the gateway refuses an input naming another tenant or
// another user (inputTenant/inputUser), and the (tenant, user, service)
// storage keying means a handle presented under a different user finds no row.

export interface SessionPolicy {
  // Session handle time-to-live in milliseconds. Deployment policy only —
  // see the header: no original measures the real SSU session lifetime.
  ttlMs: number;
}
export type SessionClock = () => number; // epoch milliseconds

// Binds sessions to a CredentialVault (U18): the fingerprint is the SHA-256
// of the stored envelope's canonical JSON, null when the credential is
// absent. Replacement rewrites the envelope, so the fingerprint changes;
// revocation deletes it, so the fingerprint becomes null (contract:
// packages/contracts/src/sessions.ts, CredentialBindingPort).
export function vaultCredentialBinding(vault: CredentialVault): CredentialBindingPort {
  return {
    fingerprint: ref => {
      const envelope = vault.storedEnvelope(ref);
      return envelope === null ? null
        : createHash("sha256").update(JSON.stringify(envelope), "utf8").digest("hex");
    },
  };
}

const handleHash = (handle: string): string =>
  createHash("sha256").update(handle, "utf8").digest("hex");
const sameHash = (a: string, b: string): boolean => {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
};

interface StoredSession {
  handleHash: string; credentialId: string; credentialFingerprint: string;
  issuedAt: string; expiresAt: string; revokedAt: string | null;
}

export class SessionStore {
  constructor(
    private readonly sql: SqlPort,
    private readonly policy: SessionPolicy,
    private readonly binding: CredentialBindingPort,
    private readonly clock: SessionClock = Date.now,
  ) {
    sql.run(`CREATE TABLE IF NOT EXISTS service_sessions (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, service TEXT NOT NULL,
      handle_hash TEXT NOT NULL, credential_id TEXT NOT NULL, credential_fingerprint TEXT NOT NULL,
      issued_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT,
      PRIMARY KEY (tenant_id, user_id, service))`);
  }

  // One active handle per (tenant, user, service) slot: issuing replaces any
  // previous handle, which from then on validates as "unknown".
  issue(ref: SessionRef, credentialId: string): { handle: string; expiresAt: string } | null {
    const fingerprint = this.binding.fingerprint({ tenantId: ref.tenantId, userId: ref.userId, credentialId });
    if (fingerprint === null) return null;
    const issuedMs = this.clock();
    const expiresAt = new Date(issuedMs + this.policy.ttlMs).toISOString();
    const handle = randomBytes(16).toString("hex");
    this.sql.run(`INSERT INTO service_sessions(tenant_id, user_id, service, handle_hash, credential_id,
        credential_fingerprint, issued_at, expires_at, revoked_at) VALUES(?,?,?,?,?,?,?,?,NULL)
      ON CONFLICT(tenant_id, user_id, service) DO UPDATE SET handle_hash = excluded.handle_hash,
        credential_id = excluded.credential_id, credential_fingerprint = excluded.credential_fingerprint,
        issued_at = excluded.issued_at, expires_at = excluded.expires_at, revoked_at = NULL`,
      ref.tenantId, ref.userId, ref.service, handleHash(handle), credentialId, fingerprint,
      new Date(issuedMs).toISOString(), expiresAt);
    return { handle, expiresAt };
  }

  validate(ref: SessionRef, handle: string): SessionValidateOutput {
    const row = this.storedRow(ref);
    if (!row || !sameHash(row.handleHash, handleHash(handle))) return { status: "unknown" };
    if (row.revokedAt !== null) return { status: "revoked" };
    const current = this.binding.fingerprint(
      { tenantId: ref.tenantId, userId: ref.userId, credentialId: row.credentialId });
    if (current !== row.credentialFingerprint) return { status: "credential_changed" };
    if (this.clock() >= Date.parse(row.expiresAt)) return { status: "expired" };
    return { status: "valid", expiresAt: row.expiresAt };
  }

  // True when the handle is known to this slot (and is revoked afterwards);
  // revoking an already-revoked handle still returns true — the end state is
  // what the caller asked for. Unknown handles return false.
  revoke(ref: SessionRef, handle: string): boolean {
    const row = this.storedRow(ref);
    if (!row || !sameHash(row.handleHash, handleHash(handle))) return false;
    if (row.revokedAt === null)
      this.sql.run("UPDATE service_sessions SET revoked_at = ? WHERE tenant_id = ? AND user_id = ? AND service = ?",
        new Date(this.clock()).toISOString(), ref.tenantId, ref.userId, ref.service);
    return true;
  }

  // Readback of the stored record itself (no handle material — the hash is
  // not returned either): the surface the F1 acceptance readback inspects.
  storedRecord(ref: SessionRef): Omit<StoredSession, "handleHash"> | null {
    const row = this.storedRow(ref);
    if (!row) return null;
    const { handleHash: _hash, ...record } = row;
    return record;
  }

  private storedRow(ref: SessionRef): StoredSession | null {
    const rows = this.sql.rows(
      `SELECT handle_hash, credential_id, credential_fingerprint, issued_at, expires_at, revoked_at
       FROM service_sessions WHERE tenant_id = ? AND user_id = ? AND service = ?`,
      ref.tenantId, ref.userId, ref.service);
    if (!rows.length) return null;
    const r = rows[0]!;
    return {
      handleHash: String(r.handle_hash), credentialId: String(r.credential_id),
      credentialFingerprint: String(r.credential_fingerprint), issuedAt: String(r.issued_at),
      expiresAt: String(r.expires_at), revokedAt: r.revoked_at === null ? null : String(r.revoked_at),
    };
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const SERVICES: ReadonlySet<string> = new Set(["lms", "usaint", "canvas"]);
const isService = (value: unknown): value is SessionService => typeof value === "string" && SERVICES.has(value);
const ISSUE_KEYS: ReadonlySet<string> = new Set(["tenantId", "userId", "service", "credentialId"]);
const HANDLE_KEYS: ReadonlySet<string> = new Set(["tenantId", "userId", "service", "handle"]);
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
// Exact shape only, like every registration: an unknown key is a refusal, not something to ignore.
export function isSessionIssueInput(value: unknown): value is SessionIssueInput {
  const input = hasShape(value, ISSUE_KEYS);
  return !!input && text(input.tenantId) && text(input.userId) && isService(input.service) && text(input.credentialId);
}
export function isSessionValidateInput(value: unknown): value is SessionValidateInput {
  const input = hasShape(value, HANDLE_KEYS);
  return !!input && text(input.tenantId) && text(input.userId) && isService(input.service) && text(input.handle);
}
export function isSessionRevokeInput(value: unknown): value is SessionRevokeInput {
  return isSessionValidateInput(value);
}

const manifest: PluginManifest = {
  id: "sessions", version: "0.1.0", contractVersion: "1",
  inputs: ["SessionRef", "SessionHandle"], outputs: ["SessionHandle", "SessionValidity"],
  capabilities: ["write-internal"],
  stages: { issue: { kind: "code" }, validate: { kind: "code" }, revoke: { kind: "code" } },
};
const refOf = (input: SessionRef): SessionRef =>
  ({ tenantId: input.tenantId, userId: input.userId, service: input.service });

export function sessionIssueAction(store: SessionStore): ActionRegistration<SessionIssueInput, SessionIssueOutput> {
  return { id: "sessions.issue", manifest, capabilities: manifest.capabilities,
    validateInput: isSessionIssueInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    secretResult: ["handle"],
    execute: async input => {
      const issued = store.issue(refOf(input), input.credentialId);
      return issued !== null
        ? { status: "issued" as const, handle: issued.handle, expiresAt: issued.expiresAt }
        : { status: "credential_absent" as const };
    } };
}
export function sessionValidateAction(store: SessionStore): ActionRegistration<SessionValidateInput, SessionValidateOutput> {
  return { id: "sessions.validate", manifest, capabilities: manifest.capabilities,
    validateInput: isSessionValidateInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    nonReplayable: true,
    execute: async input => store.validate(refOf(input), input.handle) };
}
export function sessionRevokeAction(store: SessionStore): ActionRegistration<SessionRevokeInput, SessionRevokeOutput> {
  return { id: "sessions.revoke", manifest, capabilities: manifest.capabilities,
    validateInput: isSessionRevokeInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: async input => store.revoke(refOf(input), input.handle)
      ? { status: "revoked" as const } : { status: "absent" as const } };
}
