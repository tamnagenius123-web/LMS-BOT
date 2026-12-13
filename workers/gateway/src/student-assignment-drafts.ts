import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { studentNotebookPinSchema } from "../../../packages/contracts/src/student-notebooks.js";
import { timetableCourseKeySchema } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { addRefinement, applyGates, deliveryStatus, openDelivery, type QualityGateResult } from "../../../packages/core/src/progressive-delivery.js";
import { AssignmentDraftError, StudentAssignmentDrafts } from "../../../packages/vault/src/student-assignment-drafts.js";
import { r2ObjectStore } from "../../collector/src/r2-object-store.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { readBoundCourseSources } from "./course-notices.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import type { GatewayEnv } from "./index.js";
import { assignmentDraftRunId } from "../../../packages/contracts/src/task-run.js";
import { unwrapDomainReply } from "../../../packages/contracts/src/domain-paid.js";
import { dailyCapReply, ownKeyRefusal, ownKeyReply, type OwnKeyOutcome } from "./own-key-refusal.js";
import { DailyCapReached } from "../../../packages/contracts/src/model.js";
import { capturing, failureCause, recordGeneration } from "./task-run-recorder.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

// TF01.3: `retryOf` names the first request of this logical run when the student retries after that request was spent
// (it failed after admission and is refused from then on, so it is never sent to the model twice).
const intentBase = z.strictObject({ requestId: browserRefSchema, courseId: timetableCourseKeySchema, assignment: studentNotebookPinSchema,
  retryOf: browserRefSchema.optional() });
const distinct = (v: { requestId: string; retryOf?: string }) => v.retryOf !== v.requestId;
const create = intentBase.refine(distinct);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
// `refines` names the first draft a refinement belongs to (PD01, issue #969); read/confirm of a refinement carry it.
const exact = intentBase.omit({ retryOf: true }).extend({ draftHash: hash, draft: studentNotebookPinSchema.optional(), refines: hash.optional() });
const refine = intentBase.extend({ draftHash: hash }).refine(distinct);
const projection = z.strictObject({ artifactId: z.string(), revisionId: z.string(), title: z.string().max(300), body: z.string().min(1).max(32_000) });
const base = "/api/student/assignment-drafts";
export function assignmentDraftOperation(path: string) {
  if (path === base) return "generate";
  if (path === base + "/read") return "read";
  if (path === base + "/confirm") return "confirm";
  if (path === base + "/refine") return "refine";
  return null;
}
// U73: 202 is a request still being written (its model call is in flight); the client polls the same request.
const reply = (status: number, body: unknown = status === 503 ? { code: "draft_unavailable" }
  : status === 202 ? { code: "draft_in_progress" } : {}) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store", vary: "Cookie" } });
class Refused extends Error { constructor(readonly status: number) { super(); } }

async function readCommand(request: Request): Promise<unknown> {
  if (!request.body) throw new Refused(400);
  let bytes = 0;
  const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, controller) {
    bytes += chunk.byteLength;
    if (bytes > 16_384) throw new Refused(413);
    controller.enqueue(chunk);
  } }));
  try { return await new Response(limited).json(); }
  catch (error) { throw error instanceof Refused ? error : new Refused(400); }
}

// Mandatory gates this route can check itself. The rest (formula-correctness, notation, assignment-requirements and
// the student's own human-approval) stay unpassed, so a refinement is never reported as accepted on its own.
const checkedGates = (draft: { evidence: readonly unknown[] }): QualityGateResult[] => [
  { gate: "required-source", passed: draft.evidence.length > 0 }, { gate: "source-attribution", passed: draft.evidence.length > 0 },
  { gate: "citation-integrity", passed: true }, { gate: "draft-only", passed: true }, { gate: "human-approval", passed: false }];

export async function handleAssignmentDraft(request: Request, operation: "generate" | "read" | "confirm" | "refine",
  env: GatewayEnv, audit?: AuditPort): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(403);
  if (url.search) return reply(400);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  const { APP_SESSIONS: sessions, STUDENT_OVERVIEW: overview, VAULT: bucket, USER_SECRET: secrets } = env;
  if (!sessions) return reply(503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply(401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply(403);
    const parsed = (operation === "generate" ? create : operation === "refine" ? refine : exact).safeParse(await readCommand(request));
    if (!parsed.success) return reply(400);
    const intent: z.infer<typeof create> & Partial<Pick<z.infer<typeof exact>, "draftHash" | "draft" | "refines">> = parsed.data;
    const owner = { tenantId: auth.tenantId, userId: auth.userId };
    if (!bucket || !overview || !audit) return reply(503);
    const sessionCurrent = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId
        || !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const readSource = async () => {
      const res = await readBoundCourseSources(owner, bucket, overview, { action: "read", requestId: intent.requestId,
        courseKey: intent.courseId, ...intent.assignment }, sessionCurrent, undefined, source =>
        source.data.kind === "assignment" && source.state === "complete" && source.data.bodyFetched ? { artifactId: source.artifactId, revisionId: source.revisionId,
          title: source.data.title, body: source.data.body } : {});
      if (!res.ok) throw new Refused(res.status);
      const value = await res.json();
      if (!Object.hasOwn(value, "artifactId")) throw new Refused(404);
      const record = projection.safeParse(value);
      if (!record.success || !record.data.body.trim()) throw new Refused(422);
      return record.data;
    };
    let body: unknown, keyRefused: OwnKeyOutcome | null = null, capped = null as ReturnType<typeof dailyCapReply> | null;
    let notReady = false; // U113: the generation was refused before admission because no model is usable now
    const actionId = "student.assignment-drafts." + operation, caps = ["read-source"] as const;
    const digest = await hashValue(intent);
    const result = await dispatchAction(auth, { tenantId: owner.tenantId, pluginId: "assignment-drafts", actionId,
      requestId: "assignment-drafts:" + await hashValue([owner.userId, intent.requestId]), resourceRefs: [], input: digest }, {
      id: actionId, capabilities: caps, manifest: { id: "assignment-drafts", version: "1", contractVersion: "1",
        capabilities: caps, inputs: ["IntentDigest"], outputs: ["Status"], stages: {} }, nonReplayable: true,
      inputTenant: () => owner.tenantId, validateInput: (value): value is string => value === digest,
      execute: async () => {
        try {
          const source = await readSource();
          const authorize = async () => { await readSource(); };
          const drafts = new StudentAssignmentDrafts(r2ObjectStore(bucket), owner);
          const stub = secrets && isAppTenant(owner.tenantId)
            ? secrets.get(secrets.idFromName(await authorityName("secret", owner.tenantId))) : undefined;
          // TF02: each generation that called the model is one TF01 run, rated by its runId.
          const generate = async (first?: Awaited<ReturnType<typeof drafts.read>>) => {
            const run = capturing({ generate: async modelRequest => {
              await authorize();
              if (!stub) throw new Refused(503);
              return unwrapDomainReply(await stub.generateAssignmentDraft(owner.tenantId, owner.userId, modelRequest));
            } });
            let draft: Awaited<ReturnType<typeof drafts.generate>>;
            // TF01.2: every attempt for this student request (and refined draft) is one logical run.
            const request = await hashValue([owner.userId, intent.requestId, first?.draftHash ?? null]);
            const logicalRun = "assignment-draft-request:" + (intent.retryOf === undefined ? request
              : await hashValue([owner.userId, intent.retryOf, first?.draftHash ?? null]));
            try {
              draft = await drafts.generate(intent.courseId, source, intent.requestId, run.port, authorize,
                async () => { const ready = !!stub && await stub.assignmentDraftReady(owner.tenantId, owner.userId); notReady = !ready; return ready; }, first);
            } catch (error) {
              // A failure after the model was reached is one failed run, keyed by the request (no draft exists).
              const cause = error instanceof Refused ? (run.dispatched ? "policy_refusal" : null) : failureCause(error, run);
              if (cause) await recordGeneration(env, owner, "assignment-draft-attempt:" + request, "assignment-draft", run, cause, logicalRun);
              throw error;
            }
            const runId = assignmentDraftRunId(draft.draftHash);
            await recordGeneration(env, owner, runId, "assignment-draft", run, null, logicalRun);
            return { ...draft, runId };
          };
          if (operation === "refine") {
            // The first usable draft stays the delivered baseline; the refinement is a later revision (PD01).
            const stored = await drafts.read(intent.courseId, source, intent.draftHash!, authorize);
            const first = { ...stored, runId: assignmentDraftRunId(stored.draftHash) };
            const refined = await generate(stored);
            let delivery = openDelivery({ revisionId: first.draftHash, kind: "first-usable-draft", bodyHash: first.draftHash });
            delivery = applyGates(addRefinement(delivery, { revisionId: refined.draftHash, kind: "refinement", bodyHash: refined.draftHash }),
              checkedGates(refined));
            body = { first, refined, delivery: deliveryStatus(delivery) };
          } else if (intent.draftHash !== undefined) {
            if (operation === "read") {
              const read = await drafts.read(intent.courseId, source, intent.draftHash, authorize, intent.draft, intent.refines);
              body = { ...read, runId: assignmentDraftRunId(read.draftHash) };
            }
            else body = { note: await drafts.save(intent.courseId, source, intent.draftHash, authorize, intent.draft, intent.refines) };
          } else body = await generate();
          return 200;
        } catch (error) {
          // DP04.27: the student's own key could not pay for the generation: the key's problem, not a retry.
          const refused = ownKeyRefusal(error);
          if (refused) { keyRefused = refused; return ownKeyReply(refused).status; }
          // U113: the daily cap refused it before dispatch; the student is told the cap and when it is free again.
          if (error instanceof DailyCapReached) { capped = dailyCapReply(Date.now()); return capped.status; }
          // U113: no usable model, and the student has saved no key: say so (a saved key keeps the generic answer).
          if (notReady && error instanceof AssignmentDraftError && error.status === 503 && secrets && isAppTenant(owner.tenantId)
            && (await secrets.get(secrets.idFromName(await authorityName("secret", owner.tenantId)))
              .studentAiKeyView(owner.tenantId, owner.userId).catch(() => null))?.status === "none") {
            keyRefused = "key_missing"; return ownKeyReply(keyRefused).status;
          }
          return error instanceof Refused || error instanceof AssignmentDraftError ? error.status : 503;
        }
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply(result.code === "request_conflict" ? 409 : result.code === "permission_denied" ? 403 : 503);
    if (keyRefused && result.value === ownKeyReply(keyRefused).status) return reply(result.value, ownKeyReply(keyRefused).body);
    if (capped && result.value === capped.status) return reply(capped.status, capped.body);
    if (result.value !== 200) return reply(result.value);
    await readSource();
    return reply(200, body);
  } catch (error) { return reply(error instanceof Refused ? error.status : 503); }
}
