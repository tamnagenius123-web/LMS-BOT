import type { ArtifactRef } from "./artifacts.js";

// HWPX document drafts (SK14): filling a Korean official or assignment form,
// or generating a new .hwpx from structured content. Output is always a
// downloadable draft; submitting or filing it stays the user's act
// (drafts-only domain invariant).

// A fillable field detected from the parsed template, never guessed from an
// image. "kordoc-schema" = kordoc's form-schema recogniser; "blank-label-cell"
// = a table row whose label cell is followed by a fully empty value cell,
// which the recogniser does not report but the filler does fill.
export interface HwpxFormField {
  label: string;
  type: "text" | "date" | "phone" | "email" | "amount" | "checkbox" | "idnum";
  required: boolean;
  empty: boolean;
  detectedBy: "kordoc-schema" | "blank-label-cell";
}

export interface HwpxTemplateIntake {
  template: ArtifactRef; // the original form revision
  fields: readonly HwpxFormField[];
  confidence: number; // kordoc's form confidence, 0-1
}

export interface HwpxDraft {
  tenantId: string;
  kind: "form-fill" | "generated";
  template: ArtifactRef | null; // null for a generated document
  objectKey: string; // drafts/hwpx/<tenant>/<sha256>.hwpx, write-once
  sha256: string;
  byteSize: number;
  filled: readonly string[]; // labels actually filled
  unmatched: readonly string[]; // requested labels the form does not have
  validation: { ok: boolean; issues: number };
  engine: { id: "kordoc"; version: string };
  state: "draft";
}
