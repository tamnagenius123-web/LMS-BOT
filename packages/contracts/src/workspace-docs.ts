// Google Docs assignment-document contract (SK09). Design quality is a
// template property: the user's template Doc carries the typography,
// margins and styles, and this unit only copies it and fills its
// placeholders. The Docs API has no table-of-contents insert request, so
// the contents list is the template's own plus a generated heading list.
// The output is a draft in the user's chosen Drive folder; sending it
// anywhere (GW04 professor email) stays the user's act.

export const REQUIRED_PLACEHOLDERS = ["title", "body", "references"] as const;
export const OPTIONAL_PLACEHOLDERS = ["author", "course", "date", "toc", "citation_note"] as const;

export interface DocsCopyMetadata {
  name: string;
  parents: [string]; // exactly one user-selected folder
  appProperties: { lmsBotDocKey: string }; // crash-recovery key: a lost copy is found again, not made twice
}

export interface DocsParagraph { startIndex: number; endIndex: number; text: string; namedStyleType: string }

export type DocsRequest =
  | { replaceAllText: { containsText: { text: string; matchCase: true }; replaceText: string } }
  | { updateParagraphStyle: { range: { startIndex: number; endIndex: number }; paragraphStyle: { namedStyleType: string }; fields: "namedStyleType" } };

// The Google-facing seam (Drive files.copy/list + Docs get/batchUpdate).
// There is no delete, permissions or sharing method.
export interface GoogleDocsPort {
  findByDocKey(accessToken: string, folderId: string, docKey: string): Promise<{ id: string } | null>;
  copyTemplate(accessToken: string, templateFileId: string, metadata: DocsCopyMetadata): Promise<{ id: string }>;
  read(accessToken: string, documentId: string): Promise<{ paragraphs: readonly DocsParagraph[] }>;
  batchUpdate(accessToken: string, documentId: string, requests: readonly DocsRequest[]): Promise<unknown>;
}

// The shape of an SK02 formatted citation (core/citations.ts Citation), declared
// here so contracts stay free of core imports.
export interface FormattedReference { style: string; text: string; gaps: readonly string[] }

export interface AssignmentSection { heading: string; level: 1 | 2 | 3; paragraphs: readonly string[] }

export interface AssignmentDocRequest {
  tenantId: string;
  templateFileId: string; // a template Doc the user selected
  folderId: string; // user-selected destination
  fileName: string;
  cover: { title: string; author: string; course: string; date: string };
  sections: readonly AssignmentSection[];
  references: readonly FormattedReference[]; // SK02-formatted; body markers [n] refer to these, 1-based
}

export interface AssignmentDocDraft {
  documentId: string;
  docKey: string;
  templateFileId: string;
  folderId: string;
  headingsStyled: number;
  references: number;
  referenceGaps: number; // references whose SK02 metadata carries marked gaps
  unfilledPlaceholders: readonly string[]; // template placeholders this unit does not know, left for the user
  state: "draft";
}
