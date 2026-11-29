import assert from "node:assert/strict";
import test from "node:test";
import { handoffDictation } from "../packages/core/src/dictation-handoff.js";
test("speech input creates a draft only and duplicate intent is idempotent", async () => {
  const ref = { tenantId: "t", artifactId: "tr", revisionId: "r1" };
  const draft = { tenantId: "t", draftId: "d1", revision: "1", kind: "note-draft" as const, body: "Draft", sourceTranscript: ref, status: "draft" as const };
  let creates = 0;
  const store = { getByIdempotencyKey: async () => creates ? draft : null, createDraft: async () => { creates++; return draft; } };
  assert.equal((await handoffDictation({ tenantId: "t", transcriptRef: ref, transcriptText: "words", target: "note-draft", idempotencyKey: "i1" }, store)).status, "created");
  assert.equal((await handoffDictation({ tenantId: "t", transcriptRef: ref, transcriptText: "words", target: "note-draft", idempotencyKey: "i1" }, store)).status, "replayed");
  assert.equal(creates, 1);
});
