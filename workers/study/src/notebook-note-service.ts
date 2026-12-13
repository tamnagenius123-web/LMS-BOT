import type { EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import {
  NotebookSourceSetRepository, type NotebookOwner, type NotebookSourceAccess,
} from "../../../packages/vault/src/learner-memory/notebooks.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import type { ArtifactProjection } from "../../../packages/vault/src/sqlite-projection.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import { NotebookNoteStore, type NotebookAnswerInput } from "./notebook-chat.js";
import { answerNotebookQuestion, NOTEBOOK_ANSWER_MAX_PASSAGES } from "./notebook-answer.js";

export interface NotebookNotePorts {
  objects: ObjectStorePort;
  index: ArtifactProjection | null;
  access: NotebookSourceAccess;
}

const invalid = () => ({ status: "invalid_request" as const });

function shape(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}
function id(value: unknown): value is string {
  return typeof value === "string" && value.length <= 256 && value.trim().length !== 0;
}
function position(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function citation(value: unknown, tenantId: string): NotebookAnswerInput["citations"][number] | null {
  if (!shape(value, ["evidence", "quote"]) || typeof value.quote !== "string" ||
      value.quote.length > 2000 || !value.quote.trim()) return null;
  const evidence = span(value.evidence, tenantId);
  if (!evidence || evidence.anchor.kind !== "span" ||
    evidence.anchor.end - evidence.anchor.start !== value.quote.length) return null;
  return { evidence, quote: value.quote };
}
function span(e: unknown, tenantId: string): EvidenceRef | null {
  if (!shape(e, ["artifactId", "revisionId", "anchor"]) || !id(e.artifactId) || !id(e.revisionId)) return null;
  const a = e.anchor;
  if (!shape(a, ["kind", "start", "end"]) || a.kind !== "span" || !position(a.start) ||
      !position(a.end) || a.end <= a.start || a.end - a.start > 2000) return null;
  return { tenantId, artifactId: e.artifactId, revisionId: e.revisionId,
    anchor: { kind: "span", start: a.start, end: a.end } };
}

// A server composition must call this only with a current, verified owner and
// a revocation-aware access adapter. No browser route or binding is created here.
export function createNotebookNoteService(ports: NotebookNotePorts, verifiedOwner: NotebookOwner) {
  const owner = { tenantId: verifiedOwner.tenantId, userId: verifiedOwner.userId };
  const vault = new VaultStore(ports.objects);
  const repo = new NotebookSourceSetRepository(ports.objects, vault, ports.index, owner, ports.access);
  const notes = new NotebookNoteStore(ports.objects, repo, owner);
  return {
    async save(input: unknown) {
      if (!shape(input, ["notebookId", "sourceSetRevisionId", "citations"]) || !id(input.notebookId) ||
          !id(input.sourceSetRevisionId) || !Array.isArray(input.citations) ||
          !input.citations.length || input.citations.length > 20) return invalid();
      const citations: NotebookAnswerInput["citations"][number][] = [];
      for (const raw of input.citations as unknown[]) {
        const parsed = citation(raw, owner.tenantId);
        if (parsed === null) return invalid();
        citations.push(parsed);
      }
      return notes.save({ tenantId: owner.tenantId, notebookId: input.notebookId,
        sourceSetRevisionId: input.sourceSetRevisionId, citations });
    },
    async saveFromPins(input: unknown, authorize?: () => Promise<void>) {
      if (!shape(input, ["notebookId", "sourceSetRevisionId", "citations"]) || !id(input.notebookId) ||
          !id(input.sourceSetRevisionId) || !Array.isArray(input.citations) ||
          !input.citations.length || input.citations.length > 20) return invalid();
      const citations: EvidenceRef[] = [];
      for (const raw of input.citations as unknown[]) {
        const parsed = span(raw, owner.tenantId);
        if (parsed === null) return invalid();
        citations.push(parsed);
      }
      return notes.saveFromPins({ tenantId: owner.tenantId, notebookId: input.notebookId,
        sourceSetRevisionId: input.sourceSetRevisionId, citations }, authorize);
    },
    // MY07.3: `model` is null while no generation route resolves for this owner; the answer then falls back honestly.
    async ask(input: unknown, model: ModelPort | null) {
      if (!shape(input, ["requestId", "notebookId", "sourceSetRevisionId", "question", "passages"]) || !id(input.requestId) ||
          !id(input.notebookId) || !id(input.sourceSetRevisionId) || typeof input.question !== "string" ||
          !Array.isArray(input.passages) || !input.passages.length || input.passages.length > NOTEBOOK_ANSWER_MAX_PASSAGES) return invalid();
      const passages: EvidenceRef[] = [];
      for (const raw of input.passages as unknown[]) {
        const parsed = span(raw, owner.tenantId);
        if (parsed === null) return invalid();
        passages.push(parsed);
      }
      return answerNotebookQuestion(repo, { tenantId: owner.tenantId, notebookId: input.notebookId, requestId: input.requestId,
        sourceSetRevisionId: input.sourceSetRevisionId, question: input.question, passages }, model);
    },
    async saveAnswer(input: unknown, authorize?: () => Promise<void>) {
      if (!shape(input, ["notebookId", "sourceSetRevisionId", "model", "sentences"]) || !id(input.notebookId) ||
          !id(input.sourceSetRevisionId) || typeof input.model !== "string" || !Array.isArray(input.sentences) ||
          !input.sentences.length || input.sentences.length > 12) return invalid();
      const sentences: { text: string; citations: EvidenceRef[] }[] = [];
      for (const raw of input.sentences as unknown[]) {
        if (!shape(raw, ["text", "citations"]) || typeof raw.text !== "string" || !Array.isArray(raw.citations)) return invalid();
        const citations = (raw.citations as unknown[]).map(c => span(c, owner.tenantId));
        if (!citations.length || citations.some(c => c === null)) return invalid();
        sentences.push({ text: raw.text, citations: citations as EvidenceRef[] });
      }
      return notes.saveAnswer({ tenantId: owner.tenantId, notebookId: input.notebookId,
        sourceSetRevisionId: input.sourceSetRevisionId, model: input.model, sentences }, authorize);
    },
    async list(notebookId: string, cursor?: string) {
      return notes.list(notebookId, cursor);
    },
    async read(input: unknown) {
      if (!shape(input, ["notebookId", "noteId"]) || !id(input.notebookId) ||
          typeof input.noteId !== "string" || !/^[a-f0-9]{64}$/.test(input.noteId)) return invalid();
      return notes.read(input.notebookId, input.noteId);
    },
  };
}
