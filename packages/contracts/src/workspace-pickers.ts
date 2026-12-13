// GW06.2 pickers: the minimum a student needs to choose the input of a proof operation. Gmail lists only a thread's
// subject, date and the sender's display name or domain (never an address or a body); Drive lists only folders this
// app created (drive.file); recordings are the student's own stored revisions. Nothing here is cached.

export interface GmailThreadSummary {
  threadId: string;
  subject: string;
  date: string | null; // ISO 8601 of the latest message, when Gmail reports one
  sender: string; // the display name, or only the domain when there is none
}
export interface DriveFolderChoice { folderId: string; name: string }
export interface RecordingChoice {
  revisionId: string; // content hash of the stored recording
  recordedAt: string | null; // ISO 8601
  seconds: number | null;
  bytes: number | null;
}

export type WorkspacePickRequest =
  | { kind: "threads" } | { kind: "folders" } | { kind: "create-folder" } | { kind: "recordings" };
export type WorkspacePickValue =
  | { kind: "threads"; threads: GmailThreadSummary[] }
  | { kind: "folders"; folders: DriveFolderChoice[] }
  | { kind: "recordings"; recordings: RecordingChoice[] };

// The Google-facing seams the pickers add. listRecentThreads reads metadata only; the folder seam never lists
// anything the app did not create (Drive's drive.file scope enforces that too).
export interface GmailThreadListPort {
  listRecentThreads(accessToken: string, max: number): Promise<GmailThreadSummary[]>;
}
export interface DriveFolderPort {
  listAppFolders(accessToken: string): Promise<DriveFolderChoice[]>;
  createAppFolder(accessToken: string, name: string): Promise<DriveFolderChoice>;
}

/** The folder name the app creates when the student has none. */
export const APP_FOLDER_NAME = "LMS-BOT 녹음";
