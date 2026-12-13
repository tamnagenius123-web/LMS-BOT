import type { ArtifactRef } from "./artifacts.js";
import type { DocumentFileType } from "./document-parse.js";

// U46.1: collected course attachments become anchored course material. Per attachment of a course on the student's
// timetable the bytes are fetched once through MaterialDownloadPort and stored content-addressed; a CourseMaterial
// revision records them (one revision per distinct bytes), and the SK08.2 parse is cut into U46 anchors. Every
// attachment also carries a CourseMaterialState record naming how far it got, so a format that cannot be parsed, or
// a download that has no school session yet, is a named state and never an empty anchor set.

export const COURSE_MATERIAL_KIND = "CourseMaterial";
export const COURSE_MATERIAL_STATE_KIND = "CourseMaterialState";

export interface CourseMaterialData {
  courseKey: string;
  name: string; // attachment name as collected
  sourceLocator: string; // the attachment's LMS locator: the evidence of where the bytes came from
  objectKey: string; // content-addressed key of the stored bytes
  sha256: string;
  byteSize: number;
  fileType: DocumentFileType;
  edition: string; // label carried by every anchor cut from this revision; derived from the bytes
}

export type CourseMaterialStatus =
  | { status: "anchored"; material: ArtifactRef; parse: ArtifactRef; anchorCount: number }
  | { status: "unsupported-format" } // the attachment's type is not one the parser reads; nothing is fetched
  | { status: "unparsable"; material: ArtifactRef; reason: string } // fetched and stored, but the parser refused it
  | { status: "no-text"; material: ArtifactRef; parse: ArtifactRef } // parsed, but no block carries text to anchor
  | { status: "awaiting-school-session" } // no school session can fetch it yet; retried on a later run
  | { status: "download-failed"; reason: string }; // retried on a later run

export interface CourseMaterialStateData {
  courseKey: string;
  name: string;
  sourceLocator: string;
  rawItem: ArtifactRef; // the collected item revision that listed the attachment
  state: CourseMaterialStatus;
}

// The read U48.1 consumes: one entry per material whose current revision is anchored.
export interface AnchoredCourseMaterial {
  material: ArtifactRef; // pass to MaterialAnchorStore.forMaterial
  courseKey: string;
  name: string;
  sourceLocator: string;
  edition: string;
  anchorCount: number; // always > 0
}

export interface MaterialDownloadRequest { tenantId: string; courseKey: string; sourceLocator: string }
export type MaterialDownload =
  | { status: "fetched"; bytes: Uint8Array }
  | { status: "awaiting-school-session" }
  | { status: "failed"; reason: string };
// Fetches one collected attachment. Production has no school-session composition yet, so its adapter answers
// awaiting-school-session for every request.
export interface MaterialDownloadPort { download(request: MaterialDownloadRequest): Promise<MaterialDownload> }
