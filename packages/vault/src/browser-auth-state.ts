import { randomBytes } from "node:crypto";
import { parsePortableAuthState, type AuthStateSlot, type PortableAuthState } from "../../contracts/src/browser-auth-state.js";
import type { CredentialBindingPort } from "../../contracts/src/sessions.js";
import { openSealed, seal, type MasterKeyPort } from "./credentials.js";
import type { SqlPort } from "./sql.js";

// BA06 portable auth state store (BROWSER_AGENT_DESIGN_ADDENDUM section 7).
// Lives in the UserSecretDO's SQL, which stays the only durable auth
// authority: auth state never enters R2 knowledge objects or logs. Each
// revision is sealed under a fresh data key wrapped by the master key, and
// both seals authenticate the slot (tenant, user, service, credential), the
// credential fingerprint it was captured under, its auth revision, format,
// driver revision and expiry. So a row transplanted to another student, a
// lifetime extended by editing metadata, or a flipped byte all fail to open.
// Restores fail closed and never return a partial state:
// - credential replaced or revoked → the revision is deleted, refused;
// - format or driver revision changed → refused (the driver must re-capture);
// - expired, tampered → refused.
// Commits are compare-and-swap on the previous auth revision, so an old
// browser can never overwrite a later login or a revocation.
// A successful restore proves nothing about the school session: the caller
// must still run the positive service/identity probe (design section 7 step 3).

export type AuthStateCommit =
  | { status: "committed"; authRevision: string; credentialFingerprint: string }
  | { status: "refused"; reason: "credential_absent" | "credential_changed" | "revision_conflict" | "state_invalid" | "expiry_invalid" };
export type AuthStateRestore =
  | { status: "restored"; state: PortableAuthState; authRevision: string; credentialFingerprint: string; expiresAt: string }
  | { status: "absent" }
  | { status: "refused"; reason: "credential_changed" | "format_changed" | "expired" | "tampered" };

export interface AuthStateCommitInput {
  expectedFingerprint: string; previousAuthRevision: string | null; state: unknown;
  format: string; driverRevision: string; expiresAt: string;
}

interface StoredRecord {
  version: 1; keyVersion: string; credentialFingerprint: string; authRevision: string; format: string;
  driverRevision: string; capturedAt: string; expiresAt: string;
  dekNonce: string; wrappedDek: string; payloadNonce: string; ciphertext: string;
}
type Binding = Pick<StoredRecord, "credentialFingerprint" | "authRevision" | "format" | "driverRevision" | "capturedAt" | "expiresAt">;

const KEY_BYTES = 32;
const aad = (slot: AuthStateSlot, b: Binding, part: "wrap" | "payload"): Buffer => Buffer.from(JSON.stringify([
  "browser-auth-state/v1", part, slot.tenantId, slot.userId, slot.service, slot.credentialId,
  b.credentialFingerprint, b.authRevision, b.format, b.driverRevision, b.capturedAt, b.expiresAt]), "utf8");
const isInstant = (s: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(s) && Number.isFinite(Date.parse(s));

export class BrowserAuthStateStore {
  constructor(private readonly sql: SqlPort, private readonly keys: MasterKeyPort,
    private readonly credentials: CredentialBindingPort, private readonly now: () => string) {
    sql.run(`CREATE TABLE IF NOT EXISTS browser_auth_states (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, service TEXT NOT NULL, credential_id TEXT NOT NULL,
      record TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, service, credential_id))`);
  }

  commit(slot: AuthStateSlot, input: AuthStateCommitInput): AuthStateCommit {
    const state = parsePortableAuthState(input.state);
    if (!state) return { status: "refused", reason: "state_invalid" };
    const capturedAt = this.now();
    if (!isInstant(input.expiresAt) || Date.parse(input.expiresAt) <= Date.parse(capturedAt))
      return { status: "refused", reason: "expiry_invalid" };
    const current = this.fingerprint(slot);
    if (current === null) return { status: "refused", reason: "credential_absent" };
    if (current !== input.expectedFingerprint) return { status: "refused", reason: "credential_changed" };
    const binding: Binding = { credentialFingerprint: current, authRevision: randomBytes(16).toString("hex"),
      format: input.format, driverRevision: input.driverRevision, capturedAt, expiresAt: input.expiresAt };
    const dek = randomBytes(KEY_BYTES);
    const wrapped = seal(this.masterKey(), aad(slot, binding, "wrap"), dek);
    const body = seal(dek, aad(slot, binding, "payload"), Buffer.from(JSON.stringify(state), "utf8"));
    const record: StoredRecord = { version: 1, keyVersion: this.keys.keyVersion, ...binding,
      dekNonce: wrapped.nonce.toString("base64"), wrappedDek: wrapped.sealed.toString("base64"),
      payloadNonce: body.nonce.toString("base64"), ciphertext: body.sealed.toString("base64") };
    return this.sql.transaction((): AuthStateCommit => {
      const prior = this.rawRecord(slot);
      const priorRevision = prior === null ? null : (this.parse(prior)?.authRevision ?? "unreadable");
      if (priorRevision !== input.previousAuthRevision) return { status: "refused", reason: "revision_conflict" };
      this.sql.run(`INSERT INTO browser_auth_states(tenant_id, user_id, service, credential_id, record) VALUES(?,?,?,?,?)
        ON CONFLICT(tenant_id, user_id, service, credential_id) DO UPDATE SET record = excluded.record`,
        slot.tenantId, slot.userId, slot.service, slot.credentialId, JSON.stringify(record));
      return { status: "committed", authRevision: binding.authRevision, credentialFingerprint: current };
    });
  }

  restore(slot: AuthStateSlot, expect: { format: string; driverRevision: string }): AuthStateRestore {
    const raw = this.rawRecord(slot);
    if (raw === null) return { status: "absent" };
    const record = this.parse(raw);
    if (!record || record.keyVersion !== this.keys.keyVersion) return { status: "refused", reason: "tampered" };
    let state: PortableAuthState | null;
    try {
      const dek = openSealed(this.masterKey(), aad(slot, record, "wrap"), record.dekNonce, record.wrappedDek);
      state = parsePortableAuthState(JSON.parse(openSealed(dek, aad(slot, record, "payload"), record.payloadNonce, record.ciphertext).toString("utf8")));
    } catch { return { status: "refused", reason: "tampered" }; }
    if (!state) return { status: "refused", reason: "tampered" };
    if (this.fingerprint(slot) !== record.credentialFingerprint) {
      this.invalidate(slot); // revocation or replacement outlives this read: the revision is gone
      return { status: "refused", reason: "credential_changed" };
    }
    if (record.format !== expect.format || record.driverRevision !== expect.driverRevision) return { status: "refused", reason: "format_changed" };
    if (Date.parse(this.now()) >= Date.parse(record.expiresAt)) return { status: "refused", reason: "expired" };
    return { status: "restored", state, authRevision: record.authRevision, credentialFingerprint: record.credentialFingerprint,
      expiresAt: record.expiresAt };
  }

  // Credential replacement/revocation and explicit logout call this.
  invalidate(slot: AuthStateSlot): boolean {
    return this.sql.rows(`DELETE FROM browser_auth_states WHERE tenant_id = ? AND user_id = ? AND service = ? AND credential_id = ?
      RETURNING service`, slot.tenantId, slot.userId, slot.service, slot.credentialId).length > 0;
  }

  private fingerprint(slot: AuthStateSlot): string | null {
    return this.credentials.fingerprint({ tenantId: slot.tenantId, userId: slot.userId, credentialId: slot.credentialId });
  }

  private rawRecord(slot: AuthStateSlot): string | null {
    const rows = this.sql.rows(`SELECT record FROM browser_auth_states WHERE tenant_id = ? AND user_id = ? AND service = ? AND credential_id = ?`,
      slot.tenantId, slot.userId, slot.service, slot.credentialId);
    return rows.length ? String(rows[0]!.record) : null;
  }

  private parse(raw: string): StoredRecord | null {
    let r: unknown;
    try { r = JSON.parse(raw); } catch { return null; }
    const o = typeof r === "object" && r !== null ? r as Record<string, unknown> : {};
    const keys = ["keyVersion", "credentialFingerprint", "authRevision", "format", "driverRevision", "capturedAt", "expiresAt",
      "dekNonce", "wrappedDek", "payloadNonce", "ciphertext"];
    return o.version === 1 && keys.every(k => typeof o[k] === "string") ? o as unknown as StoredRecord : null;
  }

  private masterKey(): Uint8Array {
    const key = this.keys.masterKey();
    if (key.length !== KEY_BYTES) throw new Error("master key must be exactly 32 bytes");
    return key;
  }
}
