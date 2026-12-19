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

export type DriveRefusalCode =
  | "cross_tenant" // the recording belongs to another tenant
  | "folder_not_selected" // no destination folder was chosen
  | "folder_not_found" // the chosen folder is deleted, trashed or not a folder in Drive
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

const FOLDER_MIME = "application/vnd.google-apps.folder";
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
    // U131: a stored link is a hint, not the answer. Drive is asked whether the linked file is still in the folder
    // (the lookup excludes trashed files); a gone file drops the link and is uploaded again, and a file Drive now
    // holds under another id refreshes the link.
    const existing = this.loadLink(recordingKey);
    const readBytes = async () => {
      const stored = await this.deps.objects.get(recording.objectKey);
      if (!stored) throw new DriveRefusal("recording_missing", "the recording revision's bytes are not stored");
      if (stored.body.length !== recording.byteSize || sha256(stored.body) !== recording.sha256)
        throw new DriveRefusal("recording_mismatch", "stored bytes differ from the recording revision");
      return stored.body;
    };
    let body = existing ? null : await readBytes();
    const { accessToken } = await this.deps.workspace.leaseAccessToken("drive");
    const found = await this.deps.drive.findByRecordingKey(accessToken, folderId, recordingKey);
    if (existing && found?.id === existing.driveFileId) return { status: "already-uploaded", link: existing };
    if (existing) this.deleteLink(recordingKey);
    let file = found;
    if (!file) {
      body ??= await readBytes();
      // U131: a deleted, trashed or non-folder destination is refused before any upload, never sent as a bare 404.
      const folder = await this.deps.drive.get(accessToken, folderId);
      if (!folder || folder.trashed === true || folder.mimeType !== FOLDER_MIME)
        throw new DriveRefusal("folder_not_found", "the chosen Drive folder is gone; choose a folder again");
      file = await this.deps.drive.create(accessToken, {
        name: request.fileName, mimeType: recording.mimeType, parents: [folderId],
        appProperties: { lmsBotRecordingKey: recordingKey, lmsBotSha256: recording.sha256 },
      }, body);
    }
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
    // Commit the revision on the file's head chain; readers (readHead /
    // readRevision) only see committed revisions.
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.deps.vault.readHeadEntry(ref.tenantId, ref.artifactId);
      const commit = await this.deps.vault.commitHead(ref, head?.artifact.revisionId ?? null);
      if (commit.status !== "conflict") return artifact;
    }
    throw new Error("could not commit the imported recording: the head kept moving");
  }

  private deleteLink(recordingKey: string): void {
    this.sql.run("DELETE FROM workspace_drive_links WHERE tenant_id = ? AND user_id = ? AND recording_key = ?",
      this.tenantId, this.userId, recordingKey);
  }

  private loadLink(recordingKey: string): DriveRecordingLink | null {
    const rows = this.sql.rows("SELECT metadata FROM workspace_drive_links WHERE tenant_id = ? AND user_id = ? AND recording_key = ?",
      this.tenantId, this.userId, recordingKey);
    return rows.length ? JSON.parse(String(rows[0]!.metadata)) as DriveRecordingLink : null;
  }
}
