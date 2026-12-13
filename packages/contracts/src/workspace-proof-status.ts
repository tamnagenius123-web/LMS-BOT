// Workspace proof status (GW06.2). The single definition of the four
// proof operations, their display statuses and the owner-scoped read
// the gateway serves at /api/student/workspace-proof. The web panel
// and the gateway both import from here.
import type { WorkspaceReadback, WorkspaceScope } from "./workspace-connection.js";

export const OPERATIONS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"] as const;
export type WorkspaceOperation = typeof OPERATIONS[number];

export type WorkspaceStatus = "verified" | "synthetic" | "missing" | "revoked" | "unavailable";

// The consent scope each operation needs (GW01 vocabulary).
export const OPERATION_SCOPES: Readonly<Record<WorkspaceOperation, WorkspaceScope>> = {
  driveUpload: "drive",
  gmailRead: "gmail-read",
  professorDraft: "gmail-drafts",
  calendarCreate: "calendar",
};

// Why an operation has its status. The UI maps each code to copy; the
// route never invents a code the record does not support.
export type WorkspaceStatusReason =
  | "oauth_app_not_configured" // no Google OAuth app is configured for this deployment
  | "not_connected" // the owner never completed a workspace consent
  | "revoked" // the owner's grant was withdrawn
  | "reauth_required" // the grant can no longer produce a token
  | "scope_not_granted" // the consent did not include this operation's scope
  | "no_receipt" // connected, but no run of this operation is recorded
  | "synthetic_run" // only a synthetic proof run is recorded
  | "receipt"; // a real run is recorded under the current grant

// One recorded run of an operation. `kind: "real"` is written only by a
// provider call that returned a Google resource id; synthetic proof
// runs (fixtures, demo ports) record `kind: "synthetic"`.
export interface WorkspaceProofReceipt {
  tenantId: string;
  userId: string;
  operation: WorkspaceOperation;
  kind: "real" | "synthetic";
  recordedAt: number; // epoch ms
  // The Google resource the run produced or read (Drive file id, Gmail
  // thread id, Gmail draft id, Calendar event id); synthetic runs carry
  // their fixture id.
  remoteId: string;
}

// What the gateway's port returns for one owner: the GW01 connection
// readback plus every recorded proof receipt.
export interface WorkspaceProofRecord {
  readback: WorkspaceReadback;
  receipts: readonly WorkspaceProofReceipt[];
}

export interface WorkspaceProofRecordPort {
  read(owner: { tenantId: string; userId: string }): Promise<WorkspaceProofRecord>;
}

export interface WorkspaceOperationStatus {
  operation: WorkspaceOperation;
  status: WorkspaceStatus;
  reason: WorkspaceStatusReason;
  recordedAt: number | null; // epoch ms of the receipt behind the status
  remoteId: string | null; // the receipt's remote id
}

export interface WorkspaceProofStatusResponse {
  status: "ok";
  operations: WorkspaceOperationStatus[];
  // U133: "changed": the live connection is a different Google account than the one before it, so it starts with no
  // receipts of its own; "unconfirmed": the live connection names no account (made before U133) and must reconnect once.
  // Absent otherwise. Never an email or any account identifier.
  account?: "changed" | "unconfirmed";
}

/** U133: what the pane is told about the connected Google account (see WorkspaceProofStatusResponse.account). */
export function workspaceAccountState(record: WorkspaceProofRecord): WorkspaceProofStatusResponse["account"] {
  const connection = record.readback.connection;
  if (connection?.status !== "active") return undefined;
  if (!connection.accountKey) return "unconfirmed";
  return connection.accountChangedAt ? "changed" : undefined;
}
