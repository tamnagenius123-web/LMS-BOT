import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { ModelFault, type ModelPort } from "../../../packages/contracts/src/model.js";
import { unwrapDomainReply } from "../../../packages/contracts/src/domain-paid.js";
import { ownKeyRefusal, ownKeyReply, type OwnKeyOutcome } from "./own-key-refusal.js";
import { decodeStudentProposalSource } from "../../../packages/contracts/src/student-proposal-source.js";
import { studentCourseIdSchema } from "../../../packages/contracts/src/timetable.js";
import { dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { generateStudentProposal } from "../../../packages/providers/src/student-source-proposal.js";
import { CourseNotes } from "../../../packages/vault/src/course-notes.js";
import { r2ObjectStore } from "../../collector/src/r2-object-store.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { readBoundCourseSources } from "./course-notices.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import { ownerRuntime } from "./durable/runtime-scope.js";
import type { GatewayEnv } from "./index.js";
import { capturing, failureCause, recordGeneration, type CapturedRun } from "./task-run-recorder.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";
import { readbackSchema } from "./student-overview.js";
import { proposalTaskPort, trackStudentProposal } from "./student-tasks.js";

const command = z.strictObject({ requestId: browserRefSchema, retryOf: browserRefSchema.optional(), kind: z.enum(["note-summary", "board-quiz"]),
  courseKey: studentCourseIdSchema, sourceId: z.string().min(1).max(14_000) }).refine(v => v.retryOf !== v.requestId);
const capabilities = ["read-source"] as const;
const reply = (status: number, body: unknown = status === 503 ? { code: "agent_unavailable" } : {}) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store", vary: "Cookie" } });
class Refused extends Error { constructor(readonly status: number) { super(); } }

async function readCommand(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Refused(400);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 20_000) { void reader.cancel().catch(() => {}); throw new Refused(413); }
      text += decoder.decode(value, { stream: true });
    }
    return command.parse(JSON.parse(text + decoder.decode()));
  } catch (error) { throw error instanceof Refused ? error : new Refused(400); }
  finally { reader.releaseLock(); }
}

export async function handleStudentProposal(request: Request, env: GatewayEnv, audit?: AuditPort): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(403);
  if (url.search) return reply(400);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  const { APP_SESSIONS: sessions, VAULT: bucket, STUDENT_OVERVIEW: overview, USER_SECRET: secrets } = env;
  if (!sessions) return reply(503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply(401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply(403);
    const { tenantId, userId } = auth, intent = await readCommand(request);
    const pin = decodeStudentProposalSource(intent.sourceId);
    if (!pin) return reply(400);
    if (!bucket || !overview || !audit) return reply(503);
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== tenantId || current.userId !== userId || !mayManageOwnStudentMemory(current)
        || !current.enabledCapabilities.includes("read-source")) throw new Refused(403);
    };
    const readSource = async () => {
      if (pin.kind === "notice") {
        const res = await readBoundCourseSources({ tenantId, userId }, bucket, overview, { action: "read",
          courseKey: intent.courseKey, requestId: intent.requestId, artifactId: pin.artifactId, revisionId: pin.revisionId },
          authorize, undefined, source => source.data.kind === "notice" && source.state === "complete" && source.data.bodyFetched
            ? { title: source.data.title, body: source.data.body } : null);
        if (!res.ok) throw new Refused(res.status);
        return await res.json() as { title: string; body: string };
      }
      const notes = await CourseNotes.forCourse(r2ObjectStore(bucket), tenantId, userId, intent.courseKey);
      const view = readbackSchema.safeParse(await overview.readOverview(tenantId, userId));
      if (!view.success || view.data.tenantId !== tenantId || view.data.userId !== userId) throw new Refused(503);
      if (view.data.status !== "ready" || !view.data.courses.some(course => course.id === intent.courseKey)) throw new Refused(404);
      const note = await notes.read(pin.artifactId);
      await authorize();
      if (!note) throw new Refused(404);
      if (note.revisionId !== pin.revisionId) throw new Refused(409);
      return { title: note.title, body: note.body };
    };
    const actionId = "student.agent.proposals", requestId = "proposal:" + await hashValue([userId, intent.requestId]);
    const objects = r2ObjectStore(bucket);
    const failureKey = async (id: string) => "proposal-failures/" + await hashValue(
      [tenantId, userId, intent.kind, intent.courseKey, intent.sourceId, id]);
    let logicalRun = requestId, recordedInvalidOutput = false;
    let admittedBefore = false, refusedBeforeGeneration = false, keyRefused: OwnKeyOutcome | null = null;
    let proposal: Awaited<ReturnType<typeof generateStudentProposal>> | undefined;
    // nonReplayable normally rechecks a read by running it again. A paid action
    // instead executes only for the caller that inserted the admission row.
    const once: AuditPort = { async record(row) {
      const prior = await audit.record(row); admittedBefore = prior !== null; return prior;
    }, async complete(...args) { if (!admittedBefore) await audit.complete(...args); } };
    const digest = await hashValue(intent);
    const result = await dispatchAction(auth, { tenantId, pluginId: "student-proposals", actionId, requestId,
      input: digest, resourceRefs: [] }, { id: actionId, capabilities, manifest: { id: "student-proposals", version: "1",
        contractVersion: "1", inputs: ["IntentDigest"], outputs: ["Status"], capabilities, stages: {} },
      inputTenant: () => tenantId, validateInput: (v): v is string => v === digest, nonReplayable: true,
      execute: async () => {
        if (admittedBefore) return 409;
        let run: CapturedRun | undefined;
        try {
          const source = await readSource();
          if (!source.body.trim() || source.body.length > 32_000 || source.title.length > 300) return 422;
          let priorKey: string | undefined;
          if (intent.retryOf) {
            priorKey = await failureKey(intent.retryOf);
            const failure = await objects.get(priorKey);
            if (!failure) return 409;
            const root = new TextDecoder().decode(failure.body);
            if (!/^proposal:[a-f0-9]{64}$/.test(root)) return 409;
            logicalRun = root;
          }
          if (!isAppTenant(tenantId) || !secrets || !env.USER_RUNTIME) {
            refusedBeforeGeneration = true;
            return 503;
          }
          const stub = secrets.get(secrets.idFromName(await authorityName("secret", tenantId)));
          if (!await stub.studentProposalReady(tenantId, userId)) {
            refusedBeforeGeneration = true;
            return 503;
          }
          // At most one paid successor may claim a recorded failure, even across browser tabs.
          if (priorKey && !await objects.putIfMatch(priorKey + "/successor", new TextEncoder().encode(requestId), null)) return 409;
          // TF02: the proposal generation is one TF01 run, rated by its runId (the admitted request id).
          run = capturing({ generate: async modelRequest => {
            await readSource();
            return unwrapDomainReply(await stub.generateStudentProposal(tenantId, userId, modelRequest));
          } });
          const model: ModelPort = run.port;
          const tasks = proposalTaskPort(env.USER_RUNTIME, tenantId);
          proposal = await trackStudentProposal(tasks, { tenantId, userId }, requestId.slice("proposal:".length), intent.kind,
            model, async tracked => {
              // SK05.3: the quiz's validated items (with answers) stay in the student's own store for the attempt route
              const runtime = await ownerRuntime(env.USER_RUNTIME!, { tenantId, userId });
              const generated = await generateStudentProposal({ tenantId, requestId, kind: intent.kind, sourceId: intent.sourceId,
                revisionId: pin.revisionId, ...source }, tracked,
                runtime.quizSave && (async (quizId, items) => { await runtime.quizSave!({ tenantId, userId }, quizId, items); }));
              await readSource();
              return generated;
            });
          await recordGeneration(env, { tenantId, userId }, requestId, "agent-proposal", run, null, logicalRun);
          return 200;
        } catch (error) {
          // A failure after the model was reached is one failed run under the admitted request id.
          const cause = !run ? null : error instanceof Refused ? (run.dispatched ? "policy_refusal" : null) : failureCause(error, run);
          if (run && cause) await recordGeneration(env, { tenantId, userId }, requestId, "agent-proposal", run, cause, logicalRun);
          if (run?.dispatched && error instanceof ModelFault && error.code === "invalid_output") {
            await readSource();
            recordedInvalidOutput = !!await objects.putIfMatch(await failureKey(intent.requestId),
              new TextEncoder().encode(logicalRun), null);
          }
          // DP04.27: the student's own key refused the generation: the key's problem, not a retry.
          const refused = ownKeyRefusal(error);
          if (refused) { keyRefused = refused; return ownKeyReply(refused).status; }
          return error instanceof Refused ? error.status : 503;
        }
      },
    }, once, () => new Date().toISOString());
    if (!result.ok) return reply(result.code === "request_conflict" ? 409 : result.code === "permission_denied" ? 403 : 503);
    if (keyRefused && result.value === ownKeyReply(keyRefused).status) return reply(result.value, ownKeyReply(keyRefused).body);
    if (result.value === 503 && recordedInvalidOutput) return reply(503, { code: "invalid_output", retryOf: intent.requestId });
    if (result.value === 503 && refusedBeforeGeneration) return reply(503, { code: "agent_unavailable", retryable: true });
    if (result.value !== 200 || !proposal) return reply(result.value);
    await readSource();
    return reply(200, { proposal, runId: requestId });
  } catch (error) { return reply(error instanceof Refused ? error.status : 503); }
}
