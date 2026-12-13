import { z } from "zod";
import { browserRefSchema as id } from "../../../packages/contracts/src/browser.js";
import { MAX_NOTEBOOK_SELECTION, studentNotebookPinSchema as pin } from "../../../packages/contracts/src/student-notebooks.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { NotebookSelectionConflict, NotebookSourceSetRepository, NotebookSourceUnavailable } from "../../../packages/vault/src/learner-memory/notebooks.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";
import { createNotebookNoteService } from "../../study/src/notebook-note-service.js";
import { claimAsk } from "./notebook-ask-record.js";
import type { ModelPort } from "../../../packages/contracts/src/model.js";
import { unwrapDomainReply } from "../../../packages/contracts/src/domain-paid.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import type { UserSecretNamespace } from "./durable/user-secret.js";

const noteSpan = pin.extend({ anchor: z.strictObject({
  kind: z.literal("span"), start: z.int().nonnegative(), end: z.int().positive(),
}).refine(a => a.end > a.start && a.end - a.start <= 2000) });
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["list-notebooks", "list-sources"]), requestId: id, cursor: z.string().min(1).max(2048).optional() }),
  z.strictObject({ action: z.literal("read"), requestId: id, notebookId: id }),
  z.strictObject({ action: z.literal("save-note"), requestId: id, notebookId: id,
    sourceSetRevisionId: id, citations: z.array(noteSpan).min(1).max(20) }),
  z.strictObject({ action: z.literal("ask"), requestId: id, notebookId: id, sourceSetRevisionId: id,
    question: z.string().trim().min(1).max(512), passages: z.array(noteSpan).min(1).max(10) }),
  z.strictObject({ action: z.literal("save-answer"), requestId: id, notebookId: id, sourceSetRevisionId: id,
    model: z.string().min(1).max(200), sentences: z.array(z.strictObject({ text: z.string().trim().min(1).max(600),
      citations: z.array(noteSpan).min(1).max(3) })).min(1).max(12) }),
  z.strictObject({ action: z.literal("list-notes"), requestId: id, notebookId: id, cursor: z.string().min(1).max(2048).optional() }),
  z.strictObject({ action: z.literal("read-note"), requestId: id, notebookId: id, noteId: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ action: z.literal("select"), requestId: id, notebookId: id, expectedRevisionId: id.nullable(),
    sources: z.array(pin).max(MAX_NOTEBOOK_SELECTION).refine(rows => new Set(rows.map(ref => JSON.stringify([ref.artifactId, ref.revisionId]))).size === rows.length) }),
]);
const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

/**
 * MY07.3 production route: the student's own SSU gateway key, held and paid in their Secret DO (BK11 BYOK).
 * Null (the answer falls back with reason no_route) without a Secret DO, for a non-app tenant, or while the student
 * has no active own key. Refusals come back typed and surface as budget_wait / reauth_required fallbacks.
 */
export function notebookAnswerModel(secrets: UserSecretNamespace | undefined) {
  return async (owner: { tenantId: string; userId: string }): Promise<ModelPort | null> => {
    if (!secrets || !isAppTenant(owner.tenantId)) return null;
    const stub = secrets.get(secrets.idFromName(await authorityName("secret", owner.tenantId)));
    if (!await stub.notebookAnswerReady(owner.tenantId, owner.userId)) return null;
    return { generate: async request => unwrapDomainReply(await stub.generateNotebookAnswer(owner.tenantId, owner.userId, request)) };
  };
}

// `answerModel` resolves the owner's generation port for MY07.3 answers (production passes notebookAnswerModel);
// without one, "ask" returns the verified passages with reason no_route.
export async function handleStudentNotebooks(request: Request, bucket: R2BucketLike | undefined,
  sessions: BrowserAuthEnv["APP_SESSIONS"], audit: AuditPort | undefined,
  answerModel?: (owner: { tenantId: string; userId: string }) => Promise<ModelPort | null>): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply({}, 403);
  const token = sessionCookie(request);
  if (!token) return reply({}, 401);
  if (!sessions) return reply({}, 503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply({}, 401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply({}, 403);
    const parsed = command.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    if (!bucket || !audit) return reply({}, 503);
    const owner = { tenantId: auth.tenantId, userId: auth.userId }, intent = parsed.data;
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId ||
        !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
    const originals = new ObservedNotebookOriginals(objects, vault);
    const notebooks = new NotebookSourceSetRepository(objects, vault, null, owner, originals);
    const notes = createNotebookNoteService({ objects, index: null, access: originals }, owner);
    const actionId = "student.notebooks." + intent.action;
    const result = await dispatchAction(auth, { actionId, pluginId: "notebooks", tenantId: owner.tenantId,
      requestId: "notebooks:" + await hashValue([owner.userId, intent.requestId]), resourceRefs: [], input: intent }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "notebooks", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["NotebookIntent"], outputs: ["AccessResult"], stages: {} },
      inputTenant: () => owner.tenantId, validateInput: (value): value is typeof intent => value === intent,
      nonReplayable: true, secretInput: ["citations", "noteId", "question", "passages", "sentences"], secretResult: ["revisionId", "noteId"],
      execute: async (value): Promise<{ status: number; revisionId?: string; noteId?: string }> => {
        if (value.action === "ask" || value.action === "save-answer") {
          const { notebookId, sourceSetRevisionId } = value;
          if (!await notebooks.readCurrentSourceSet(owner.tenantId, notebookId, sourceSetRevisionId)) return { status: 409 };
          if (value.action === "ask") return { status: 200 };
          const { model, sentences } = value;
          const saved = await notes.saveAnswer({ notebookId, sourceSetRevisionId, model, sentences }, authorize);
          return saved.status === "saved" ? { status: 200, noteId: saved.noteId }
            : { status: saved.status === "invalid_request" ? 400 : 404 };
        }
        if (value.action === "save-note") {
          const { notebookId, sourceSetRevisionId, citations } = value;
          if (!await notebooks.readCurrentSourceSet(owner.tenantId, notebookId, sourceSetRevisionId)) return { status: 409 };
          const saved = await notes.saveFromPins({ notebookId, sourceSetRevisionId, citations }, authorize);
          return saved.status === "saved" ? { status: 200, noteId: saved.noteId }
            : { status: saved.status === "invalid_request" ? 400 : 404 };
        }
        if (value.action !== "select") return { status: 200 };
        await authorize();
        try {
          const saved = await notebooks.publishSourceSet({ tenantId: owner.tenantId, notebookId: value.notebookId,
            sources: value.sources.map(ref => ({ ...ref, tenantId: owner.tenantId })) }, { expectedRevisionId: value.expectedRevisionId, authorize });
          return { status: 200, revisionId: saved.sourceSet.revisionId };
        } catch (error) {
          if (error instanceof NotebookSourceUnavailable) return { status: 404 };
          if (error instanceof NotebookSelectionConflict) return { status: 409 };
          throw error;
        }
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply({}, result.code === "permission_denied" ? 403 : result.code === "request_conflict" ? 409 : 503);
    await authorize();
    if (result.value.status !== 200) return reply({}, result.value.status);
    if (intent.action === "save-note" || intent.action === "save-answer") return reply({ noteId: result.value.noteId }, 200);
    if (intent.action === "ask") {
      const { requestId, notebookId, sourceSetRevisionId, question, passages } = intent;
      // U101: a repeated request id (a retry after a timeout or a lost reply) is answered from its record, never paid again.
      const claim = await claimAsk(objects, owner, requestId, { notebookId, sourceSetRevisionId, question, passages });
      if (claim.kind !== "run") {
        await authorize();
        return claim.kind === "answered" ? reply(claim.body, claim.status)
          : claim.kind === "pending" ? reply({ status: "pending" }, 202) : reply({ status: "closed" }, 409);
      }
      let answer: Awaited<ReturnType<typeof notes.ask>>;
      try {
        answer = await notes.ask({ requestId, notebookId, sourceSetRevisionId, question, passages },
          answerModel ? await answerModel(owner) : null);
      } catch (error) { await claim.fail(); throw error; }
      const [status, body] = answer.status === "unavailable" ? [404, {}] : answer.status === "invalid_request" ? [400, {}] : [200, answer];
      await claim.settle(status, body);
      await authorize();
      return reply(body, status);
    }
    if (intent.action === "read-note") {
      const note = await notes.read({ notebookId: intent.notebookId, noteId: intent.noteId });
      await authorize();
      return note.status === "prepared" ? reply(note, 200) : reply({}, 404);
    }
    let body: unknown;
    if (intent.action === "list-notes") body = await notes.list(intent.notebookId, intent.cursor);
    else if (intent.action === "list-notebooks") body = await notebooks.listCurrentNotebooks(intent.cursor);
    else if (intent.action === "list-sources") {
      const { sources, cursor } = await originals.list(owner, intent.cursor);
      body = { sources: sources.map(({ artifactId, revisionId, title }) => ({ artifactId, revisionId, title })), cursor };
    } else if (intent.action === "read" || intent.action === "select") {
      const selection = await notebooks.readSelectionForEdit(intent.notebookId);
      await authorize();
      if (!selection) return reply({}, 404);
      if (result.value.revisionId && result.value.revisionId !== selection.sourceSet?.revisionId) return reply({}, 409);
      return reply(selection, 200);
    }
    await authorize();
    return reply(body, 200);
  } catch (error) { return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof NotebookSelectionConflict ? 409 : 503); }
}
