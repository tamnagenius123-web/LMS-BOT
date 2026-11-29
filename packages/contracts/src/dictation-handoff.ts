import type { ArtifactRef } from "./artifacts.js";

// Transcript-to-draft / dictation handoff contracts (VX05). Speech is
// input only: the handoff creates drafts and nothing else — it cannot
// dispatch arbitrary tools, widen grants, or create an external side
// effect. SPEC-UNDECIDED: draft body transformation policy; supported
// target schemas; idempotency retention; concurrent duplicate
// arbitration; verbatim vs normalized transcript text.

export interface DictationInput {
  readonly tenantId: string; readonly transcriptRef: ArtifactRef;
  readonly transcriptText: string; readonly target: "note-draft" | "message-draft" | "assignment-draft";
  readonly idempotencyKey: string;
}
export interface DraftArtifact {
  readonly tenantId: string; readonly draftId: string; readonly revision: string;
  readonly kind: DictationInput["target"]; readonly body: string;
  readonly sourceTranscript: ArtifactRef; readonly status: "draft";
}
export type DictationHandoff =
  | { readonly status: "created"; readonly draft: DraftArtifact }
  | { readonly status: "replayed"; readonly draft: DraftArtifact }
  | { readonly status: "refused"; readonly reason: "cross_tenant" | "empty_transcript" | "duplicate_conflict" | "draft_store_unavailable" };
export interface DraftStorePort {
  getByIdempotencyKey(tenantId: string, key: string): Promise<DraftArtifact | null>;
  createDraft(input: DictationInput): Promise<DraftArtifact>;
}
