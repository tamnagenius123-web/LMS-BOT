import type { ArtifactRef } from "./artifacts.js";

// Google Drive recording export/import contract (GW02).
// Design source: ASTRA_ROUND3_DELTA §6.1 (GW02) over GW01's Workspace
// connection, with ROUND3_SUPPLEMENT §6 (U40 is a condition, not a board
// predecessor: the export source is a stored recording revision).
// - The user chooses the recording and the destination folder; an upload
//   happens only when the user asks for it, never as a side effect of
//   starting a recording.
// - The exact immutable recording revision is uploaded: its bytes are
//   read from the object store and must match the revision's sha256.
// - The Drive file id and hash are stored as an association.
// - Sharing is unrepresentable: the port has no permissions or link
//   operation, the same way GW05's calendar port has no delete.
// - A Drive file enters LMS-BOT only through an explicit import, as an
//   original source artifact whose bytes match Drive's own checksum.

// One immutable recording revision, as the producer stored it (the
// MediaOriginal shape: object key plus content hash and size).
export interface RecordingRevision {
  recording: ArtifactRef;
  objectKey: string;
  sha256: string;
  byteSize: number;
  mimeType: string;
}

// The private application properties LMS-BOT sets on an uploaded file:
// the crash-recovery key (an upload whose link write was lost is found by
// key, not uploaded twice) and the hash of the exact bytes uploaded.
export interface DriveAppProperties { lmsBotRecordingKey: string; lmsBotSha256: string }

export interface DriveFileMetadata {
  name: string;
  mimeType: string;
  parents: [string]; // exactly one user-selected folder
  appProperties: DriveAppProperties;
}

// The subset of the Drive v3 file resource this unit reads.
export interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  size: number;
  sha256Checksum: string | null; // Drive's own checksum of the stored bytes
  appProperties: Partial<DriveAppProperties>;
}

// The Google-facing seam. There is no permissions, sharing or delete
// method, so no caller can publish or remove a user's file through it.
export interface GoogleDrivePort {
  findByRecordingKey(accessToken: string, folderId: string, recordingKey: string): Promise<GoogleDriveFile | null>;
  create(accessToken: string, metadata: DriveFileMetadata, body: Uint8Array): Promise<GoogleDriveFile>;
  get(accessToken: string, fileId: string): Promise<GoogleDriveFile | null>;
  download(accessToken: string, fileId: string): Promise<Uint8Array>;
}

export interface DriveExportRequest {
  recording: RecordingRevision;
  folderId: string; // user-selected destination
  fileName: string;
}

// The stored association between one recording revision, one folder and
// the Drive file holding its exact bytes.
export interface DriveRecordingLink {
  recordingKey: string;
  recording: ArtifactRef;
  sha256: string;
  folderId: string;
  driveFileId: string;
  uploadedAt: number; // epoch ms
}

export type DriveExportOutput =
  | { status: "uploaded"; link: DriveRecordingLink }
  | { status: "already-uploaded"; link: DriveRecordingLink };

// What an explicit import stores: the Drive identity and Drive's checksum,
// so the source is traceable to the file the user picked.
export interface DriveImportedRecordingData {
  driveFileId: string;
  name: string;
  mimeType: string;
  objectKey: string;
  sha256: string;
  byteSize: number;
}
