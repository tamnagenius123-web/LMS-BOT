import { createHash } from "node:crypto";
import { refKey, type Artifact } from "../../contracts/src/artifacts.js";
import type {
  DriveExportOutput, DriveExportRequest, DriveImportedRecordingData, DriveRecordingLink, GoogleDrivePort,
} from "../../contracts/src/workspace-drive.js";
import { hashValue } from "../../core/src/collection.js";
import type { ObjectStorePort } from "../../vault/src/object-store.js";
import type { SqlPort } from "../../vault/src/sql.js";
import type { VaultStore } from "../../vault/src/vault-store.js";
import type { WorkspaceConnectionService } from "./workspace-connection.js";

// Unit GW02, Drive recording export and import. Design source:
// ASTRA_ROUND3_DELTA §6.1 (GW02), contract in contracts/workspace-drive.ts.
// The service is bound to one (tenant, user) at construction and draws its
// access token only from GW01's leaseAccessToken("drive").
//
// Export is a user-invoked call with the user's chosen recording and
// folder; nothing here runs on recording start. Before any Drive call the
// recording's stored bytes are read and must match its revision hash and
// size, so only the exact immutable revision can leave. Each
// (recording revision, folder) pair has a stable key carried in the file's
// private appProperties: a repeat is answered from the stored link, and an
// upload whose link write was lost is found by key and adopted, never
// uploaded twice. An association is stored only after Drive's own sha256
// checksum of the uploaded file equals the revision hash.
//
// Import takes one explicit Drive file id. The downloaded bytes must match
// Drive's checksum; they are stored under their hash and recorded as an
// original source artifact pointing at the Drive file.

export type DriveRefusalCode =
  | "cross_tenant" // the recording belongs to another tenant
  | "folder_not_selected" // no destination folder was chosen
  | "recording_missing" // the revision's bytes are not in the object store
  | "recording_mismatch" // stored bytes differ from the revision's hash or size
  | "upload_unverified" // Drive's checksum of the uploaded file disagrees
  | "drive_file_not_found" // the import target does not exist or is not visible
  | "import_unverified"; // downloaded bytes disagree with Drive's checksum

export class DriveRefusal extends Error {
  constructor(public readonly code: DriveRefusalCode, message: string) {
    super(message);
  }
}

export interface WorkspaceDriveDeps {
  workspace: WorkspaceConnectionService;
  drive: GoogleDrivePort;
  objects: ObjectStorePort;
  vault: VaultStore;
  now?: () => number;
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export class WorkspaceDriveService {
  private readonly now: () => number;

  constructor(
    private readonly tenantId: string,
    private readonly userId: string,
    private readonly sql: SqlPort,
    private readonly deps: WorkspaceDriveDeps,
  ) {
    this.now = deps.now ?? Date.now;
    sql.run(`CREATE TABLE IF NOT EXISTS workspace_drive_links (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, recording_key TEXT NOT NULL,
      metadata TEXT NOT NULL, PRIMARY KEY (tenant_id, user_id, recording_key))`);
  }

  async exportRecording(request: DriveExportRequest): Promise<DriveExportOutput> {
    const { recording, folderId } = request;
    if (recording.recording.tenantId !== this.tenantId)
      throw new DriveRefusal("cross_tenant", "the recording belongs to another tenant");
    if (!folderId) throw new DriveRefusal("folder_not_selected", "choose a destination folder before uploading");
    const recordingKey = `lmsbot-rec-${sha256(new TextEncoder().encode(
      JSON.stringify([refKey(recording.recording), recording.sha256, folderId])))}`;
    const existing = this.loadLink(recordingKey);
    if (existing) return { status: "already-uploaded", link: existing };
    const stored = await this.deps.objects.get(recording.objectKey);
    if (!stored) throw new DriveRefusal("recording_missing", "the recording revision's bytes are not stored");
    if (stored.body.length !== recording.byteSize || sha256(stored.body) !== recording.sha256)
      throw new DriveRefusal("recording_mismatch", "stored bytes differ from the recording revision");
    const { accessToken } = await this.deps.workspace.leaseAccessToken("drive");
    const found = await this.deps.drive.findByRecordingKey(accessToken, folderId, recordingKey);
    const file = found ?? await this.deps.drive.create(accessToken, {
      name: request.fileName, mimeType: recording.mimeType, parents: [folderId],
      appProperties: { lmsBotRecordingKey: recordingKey, lmsBotSha256: recording.sha256 },
    }, stored.body);
    if (file.sha256Checksum !== recording.sha256)
      throw new DriveRefusal("upload_unverified", "Drive's checksum of the uploaded file does not match the recording");
    const link: DriveRecordingLink = {
      recordingKey, recording: recording.recording, sha256: recording.sha256,
      folderId, driveFileId: file.id, uploadedAt: this.now(),
    };
    this.sql.run(`INSERT INTO workspace_drive_links(tenant_id, user_id, recording_key, metadata) VALUES(?,?,?,?)
      ON CONFLICT(tenant_id, user_id, recording_key) DO NOTHING`,
      this.tenantId, this.userId, recordingKey, JSON.stringify(link));
    return { status: found ? "already-uploaded" : "uploaded", link: this.loadLink(recordingKey)! };
  }

  links(): DriveRecordingLink[] {
    return this.sql.rows("SELECT metadata FROM workspace_drive_links WHERE tenant_id = ? AND user_id = ? ORDER BY recording_key",
      this.tenantId, this.userId).map(r => JSON.parse(String(r.metadata)) as DriveRecordingLink);
  }

  async importRecording(driveFileId: string): Promise<Artifact<DriveImportedRecordingData>> {
    const { accessToken } = await this.deps.workspace.leaseAccessToken("drive");
    const file = await this.deps.drive.get(accessToken, driveFileId);
    if (!file) throw new DriveRefusal("drive_file_not_found", "the selected Drive file was not found");
    const body = await this.deps.drive.download(accessToken, driveFileId);
    const digest = sha256(body);
    if (file.sha256Checksum === null || digest !== file.sha256Checksum || body.length !== file.size)
      throw new DriveRefusal("import_unverified", "downloaded bytes do not match Drive's checksum");
    const ref = { tenantId: this.tenantId, artifactId: `recordings/drive/${driveFileId}`, revisionId: digest };
    const prior = await this.deps.vault.readRevision(ref);
    if (prior) return prior as Artifact<DriveImportedRecordingData>;
    const objectKey = `recordings/${encodeURIComponent(this.tenantId)}/drive/${encodeURIComponent(driveFileId)}/${digest}`;
    await this.deps.objects.put(objectKey, body);
    const data: DriveImportedRecordingData = {
      driveFileId, name: file.name, mimeType: file.mimeType, objectKey, sha256: digest, byteSize: body.length,
    };
    const artifact: Artifact<DriveImportedRecordingData> = {
      ...ref, schemaVersion: "1", kind: "recording", observedAt: new Date(this.now()).toISOString(),
      contentHash: await hashValue(data), provenance: { state: "original", sourceLocator: `google-drive:${driveFileId}` },
      state: "complete", producer: { pluginId: "gw02-drive-import", version: "1", runId: `import:${driveFileId}:${digest}`, release: "dev" },
      inputRefs: [], evidenceRefs: [], data,
    };
    await this.deps.vault.putArtifact(artifact);
    return artifact;
  }

  private loadLink(recordingKey: string): DriveRecordingLink | null {
    const rows = this.sql.rows("SELECT metadata FROM workspace_drive_links WHERE tenant_id = ? AND user_id = ? AND recording_key = ?",
      this.tenantId, this.userId, recordingKey);
    return rows.length ? JSON.parse(String(rows[0]!.metadata)) as DriveRecordingLink : null;
  }
}
