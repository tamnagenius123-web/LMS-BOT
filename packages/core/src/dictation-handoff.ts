import type {
  DictationHandoff, DictationInput, DraftStorePort,
} from "../../contracts/src/dictation-handoff.js";

// VX05 handoff: a repeated submission with the same idempotency key
// and the same transcript revision replays the existing draft; the
// same key with a different revision is a conflict, never a second
// draft. The predecessor BA07.2 remains blocked_source — it is a
// landing dependency, not permission to invent Decider behavior.

export async function handoffDictation(input: DictationInput, store: DraftStorePort): Promise<DictationHandoff> {
  if (input.transcriptRef.tenantId !== input.tenantId) return { status: "refused", reason: "cross_tenant" };
  if (!input.transcriptText.trim()) return { status: "refused", reason: "empty_transcript" };
  const existing = await store.getByIdempotencyKey(input.tenantId, input.idempotencyKey);
  if (existing) return existing.sourceTranscript.revisionId === input.transcriptRef.revisionId
    ? { status: "replayed", draft: existing } : { status: "refused", reason: "duplicate_conflict" };
  const draft = await store.createDraft(input);
  if (draft.status !== "draft" || draft.tenantId !== input.tenantId ||
      draft.sourceTranscript.revisionId !== input.transcriptRef.revisionId) throw new Error("draft store violated handoff contract");
  return { status: "created", draft };
}
