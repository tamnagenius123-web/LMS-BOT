import type { CredentialMaterial, CredentialRef } from "../../../../packages/contracts/src/credentials.js";
import { isCollectionFault, type CollectionFault } from "../../../../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../../../../packages/contracts/src/student-collection.js";
import { parseStudentCollectionResult } from "../../../../packages/contracts/src/student-collection-result.js";
import {
  DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION,
} from "../../../../packages/providers/src/env-provider.js";
import { CredentialVault, masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

// BE07: the student (LMS) connection inside the user's runtime object.
// The LMS credential itself lives only in the U18 CredentialVault —
// envelope-encrypted under the deployment master key, the BE04 pattern —
// keyed by (tenant, user, "lms"). This store keeps the nonsecret
// connection record beside it: the latest verification outcome, the
// latest collection outcome, and when either was recorded. The password
// never appears in the record, in a readback, or across the RPC
// boundary; the only material-derived value a status read returns is
// the loginId the user themselves submitted, decrypted inside the
// object for that read and returned to that user's own session only.

export const LMS_CREDENTIAL_ID = "lms";

export type VerificationStatus = "verified" | "rejected" | "needs_user_action" | "unavailable";
export type CollectionStatus = "not_started" | "blocked" | "committed";

export interface StudentConnectionRecord {
  verificationStatus: VerificationStatus;
  verificationReason: string | null;
  collectionStatus: CollectionStatus;
  collectionReason: string | null;
  collectionResult?: StudentCollectionResult;
  collectionFault?: CollectionFault;
  updatedAt: string;
}

export interface StudentConnectionState {
  sealed: boolean;
  loginId: string | null;
  record: StudentConnectionRecord | null;
  generation?: number;
}

// Reasons cross back to the client, so they are bounded at the store:
// a downstream refusal is evidence, not an unbounded payload.
const REASON_MAX = 500;
const boundReason = (reason: string | null): string | null =>
  reason === null ? null : reason.slice(0, REASON_MAX);

const VERIFICATION_STATUSES: ReadonlySet<string> = new Set(["verified", "rejected", "needs_user_action", "unavailable"]);
const COLLECTION_STATUSES: ReadonlySet<string> = new Set(["not_started", "blocked", "committed"]);

function checkedResult(tenantId: string, status: CollectionStatus, value: unknown, retainedAfterFailure = false): StudentCollectionResult {
  const result = parseStudentCollectionResult(value);
  if (!result || result.snapshotRef.tenantId !== tenantId
    || (status !== (result.status === "collected" ? "committed" : "blocked") && !retainedAfterFailure))
    throw new TypeError("invalid student collection result");
  return result;
}

function checkedFault(status: CollectionStatus, value: unknown): CollectionFault {
  if (status !== "blocked" || !isCollectionFault(value)) throw new TypeError("invalid student collection fault");
  return value;
}

export class StudentConnectionStore {
  constructor(
    private readonly sql: SqlPort,
    private readonly env: Readonly<Record<string, string | undefined>>,
  ) {
    sql.run(`CREATE TABLE IF NOT EXISTS student_connections (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL,
      verification_status TEXT NOT NULL, verification_reason TEXT,
      collection_status TEXT NOT NULL, collection_reason TEXT, collection_result TEXT, collection_fault TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, user_id)) STRICT`);
    if (!sql.rows("PRAGMA table_info(student_connections)").some(column => column.name === "collection_result"))
      sql.run("ALTER TABLE student_connections ADD COLUMN collection_result TEXT");
    if (!sql.rows("PRAGMA table_info(student_connections)").some(column => column.name === "collection_fault"))
      sql.run("ALTER TABLE student_connections ADD COLUMN collection_fault TEXT");
  }

  private vault(): CredentialVault {
    return new CredentialVault(
      this.sql,
      masterKeyFromEnv(this.env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION),
    );
  }

  private ref(tenantId: string, userId: string): CredentialRef {
    return { tenantId, userId, credentialId: LMS_CREDENTIAL_ID };
  }

  // Seal (or replace) the LMS credential and reset the record: a fresh
  // submission has no verification outcome and no collection outcome
  // yet, and any earlier outcome belonged to the replaced credential.
  // Throws CredentialVaultError (credential_key_missing) when the
  // deployment has no master key — the caller fails closed.
  sealCredential(tenantId: string, userId: string, material: CredentialMaterial): void {
    this.vault().store(this.ref(tenantId, userId), material);
    this.writeRecord(tenantId, userId, {
      verificationStatus: "unavailable", verificationReason: null,
      collectionStatus: "not_started", collectionReason: null,
      updatedAt: new Date().toISOString(),
    });
  }

  recordVerification(tenantId: string, userId: string, status: VerificationStatus, reason: string | null): void {
    if (!VERIFICATION_STATUSES.has(status)) throw new TypeError(`unknown verification status: ${status}`);
    const current = this.readRecord(tenantId, userId);
    this.writeRecord(tenantId, userId, {
      verificationStatus: status, verificationReason: boundReason(reason),
      collectionStatus: current?.collectionStatus ?? "not_started",
      collectionReason: current?.collectionReason ?? null,
      ...(current?.collectionResult ? { collectionResult: current.collectionResult } : {}),
      ...(current?.collectionFault ? { collectionFault: current.collectionFault } : {}),
      updatedAt: new Date().toISOString(),
    });
  }

  recordCollection(tenantId: string, userId: string, status: CollectionStatus, reason: string | null, result?: StudentCollectionResult, fault?: CollectionFault, expectedResultSequence?: number | null): void {
    if (!COLLECTION_STATUSES.has(status)) throw new TypeError(`unknown collection status: ${status}`);
    if (expectedResultSequence !== undefined && (status !== "blocked" || (expectedResultSequence !== null
      && (!Number.isSafeInteger(expectedResultSequence) || expectedResultSequence <= 0))))
      throw new TypeError("invalid student collection sequence expectation");
    const collectionFault = fault === undefined ? undefined : checkedFault(status, fault);
    let collectionResult = result === undefined ? undefined : checkedResult(tenantId, status, result);
    const current = this.readRecord(tenantId, userId);
    // A failed attempt cannot overwrite a round committed since it started.
    if (expectedResultSequence !== undefined && (current?.collectionResult?.sequence ?? null) !== expectedResultSequence) return;
    const retainedAfterFailure = !collectionResult && current?.collectionResult?.sequence !== undefined;
    if (retainedAfterFailure) {
      if (status !== "blocked") throw new TypeError("stored collection result required");
      // An unreceipted failure records this attempt, but cannot discard the
      // last saved round or reopen its monotone sequence to delayed writers.
      collectionResult = current!.collectionResult;
    } else if (collectionResult && current?.collectionResult?.sequence !== undefined) {
      if (JSON.stringify(collectionResult) === JSON.stringify(current.collectionResult)) return;
      if (collectionResult.sequence === undefined || collectionResult.sequence <= current.collectionResult.sequence)
        throw new Error("student collection sequence changed");
    }
    this.writeRecord(tenantId, userId, {
      verificationStatus: current?.verificationStatus ?? "unavailable",
      verificationReason: current?.verificationReason ?? null,
      collectionStatus: status, collectionReason: retainedAfterFailure
        ? boundReason(reason) || "수집 결과를 확인하지 못했어요." : boundReason(reason),
      ...(collectionResult ? { collectionResult } : {}),
      ...(collectionFault ? { collectionFault } : {}),
      updatedAt: new Date().toISOString(),
    });
  }

  // The composed readback: whether a credential is sealed, the loginId
  // it was sealed under (decrypted here, inside the object), and the
  // record. An envelope that fails authentication throws, like every
  // vault read — a tampered store must never read as "unconnected".
  connectionState(tenantId: string, userId: string): StudentConnectionState {
    const vault = this.vault();
    const ref = this.ref(tenantId, userId);
    const sealed = vault.storedEnvelope(ref) !== null;
    const loginId = sealed ? vault.retrieve(ref)!.loginId : null;
    return { sealed, loginId, record: this.readRecord(tenantId, userId) };
  }

  // Revoke the credential material only; the record stays, so a failed
  // verification remains visible after its credential is dropped.
  revokeCredential(tenantId: string, userId: string): boolean {
    return this.vault().revoke(this.ref(tenantId, userId));
  }

  // Full disconnect: credential revoked and record deleted. Returns
  // whether anything existed.
  disconnect(tenantId: string, userId: string): boolean {
    const revoked = this.revokeCredential(tenantId, userId);
    const removed = this.sql.rows(
      "DELETE FROM student_connections WHERE tenant_id = ? AND user_id = ? RETURNING user_id",
      tenantId, userId);
    return revoked || removed.length > 0;
  }

  private readRecord(tenantId: string, userId: string): StudentConnectionRecord | null {
    const [row] = this.sql.rows(
      `SELECT verification_status, verification_reason, collection_status, collection_reason, collection_result, collection_fault, updated_at
       FROM student_connections WHERE tenant_id = ? AND user_id = ?`,
      tenantId, userId);
    if (!row) return null;
    return {
      verificationStatus: String(row.verification_status) as VerificationStatus,
      verificationReason: row.verification_reason === null ? null : String(row.verification_reason),
      collectionStatus: String(row.collection_status) as CollectionStatus,
      collectionReason: row.collection_reason === null ? null : String(row.collection_reason),
      ...(row.collection_fault === null ? {} : { collectionFault: checkedFault(String(row.collection_status) as CollectionStatus, row.collection_fault) }),
      ...(row.collection_result === null ? {} : { collectionResult:
        checkedResult(tenantId, String(row.collection_status) as CollectionStatus, JSON.parse(String(row.collection_result)),
          row.collection_status === "blocked" && typeof row.collection_reason === "string" && row.collection_reason.length > 0) }),
      updatedAt: String(row.updated_at),
    };
  }

  private writeRecord(tenantId: string, userId: string, record: StudentConnectionRecord): void {
    this.sql.run(
      `INSERT INTO student_connections (tenant_id, user_id, verification_status, verification_reason,
         collection_status, collection_reason, collection_result, collection_fault, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(tenant_id, user_id) DO UPDATE SET
         verification_status = excluded.verification_status,
         verification_reason = excluded.verification_reason,
         collection_status = excluded.collection_status,
         collection_reason = excluded.collection_reason,
         collection_result = excluded.collection_result,
         collection_fault = excluded.collection_fault,
         updated_at = excluded.updated_at`,
      tenantId, userId, record.verificationStatus, record.verificationReason,
      record.collectionStatus, record.collectionReason,
      record.collectionResult ? JSON.stringify(record.collectionResult) : null, record.collectionFault ?? null, record.updatedAt);
  }
}
