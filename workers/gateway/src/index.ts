import { handleStudentCalendar, StudentCalendar } from "./student-calendar.js";
import { handleAttendanceRemindersRoute } from "./attendance-reminder-wiring.js";
import { CollectionNoticeClassification } from "./collection-notice-classification.js";

import type { ActionRegistration, AuditPort, AuthContext } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { ConnectionStatusReadback, ValidationReport } from "../../../packages/providers/src/connection-service.js";
import type { DeploymentSecretPresence } from "../../../packages/providers/src/env-provider.js";
import { dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { collectorOverviewPort, requestCollectorAuthority, type CollectorBindingLike } from "./collector-overview.js";
import { handleBrowserTask, readAppSession, sessionCookie } from "./browser-auth.js";
import { handleStudentFeedback } from "./student-feedback.js";
import { handleStudentQuizAttempt } from "./student-quiz-attempts.js";
import { handleStudentQuizDiagnosis } from "./student-quiz-diagnosis.js";
import { handleStudentStudyDrafts } from "./student-study-drafts.js";
import { handleStudentStudyDeck } from "./student-study-deck.js";
import { runStudyDraftsAfterCollection } from "./collection-study-drafts.js";
import { domainPaidReady } from "./domain-paid.js";
import { handleStudentNotebooks, notebookAnswerModel } from "./student-notebooks.js";
import { handleCourseNotices } from "./course-notices.js";
import { handleStudentInbox } from "./student-inbox.js";
import { handleStudentSourceDetail } from "./student-source-detail.js";
import type { R2BucketLike } from "../../collector/src/r2-object-store.js";
import type { BrowserAuthEnv } from "./browser-auth.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv, authorityProviderEnv, authoritySignOutPorts,
  type AuthorityBindings } from "./durable/authority-env.js";
import { handleStudentSignOut } from "./student-sign-out.js";
import { handleGoogleSignIn, type GoogleSignInEnv } from "./google-sign-in.js";
import { handleMemoryProposal, type MemoryBrokerEnv } from "./memory-broker.js";
import { handleMemoryReview } from "./memory-review.js";
import { knowledgePort, type KnowledgeNamespace } from "./durable/user-knowledge.js";
import { handleEpisodeHistory } from "./episode-history.js";
import { handleCourseSearch, type CourseRetrievalEnv } from "./retrieval-broker.js";
import { handleResearchSources, type ResearchSourcesEnv } from "./research-sources.js";
import { handleStudentOverview, type GatewayEnv as StudentOverviewEnv } from "./student-overview.js";
import { handleCourseNotes } from "./student-course-notes.js";
import { handleAttendanceAutomation } from "./student-attendance-automation.js";
import { handleStudentAiKey } from "./student-ai-key.js";
import { handleStudentUsage } from "./student-usage.js";
import { handleStudentRunHistory } from "./student-run-history.js";
import { handleStudentWorkspace } from "./student-workspace.js";
import { handleStudentRecordingUpload } from "./student-recordings.js";
import { handleStudentRecordingAttribution } from "./student-recording-attribution.js";
import { handleStudentRecordingAlignment } from "./student-recording-alignment.js";
import { handleStudentRecordingSpeech } from "./student-recording-speech.js";
import { handleStudentLectures } from "./student-lectures.js";
import { handleStudentLectureComparison } from "./student-lecture-comparison.js";
import { handleStudentProposal } from "./student-agent-proposals.js";
import { handleAssignmentDraft, assignmentDraftOperation } from "./student-assignment-drafts.js";
import { handleStudentTasks } from "./student-tasks.js";
import { runtimeLoginHandoffs, type ProviderEnvPorts, type UserRuntimeNamespaceLike } from "./durable/user-runtime-do.js";
import { ownerMethod } from "./durable/runtime-scope.js";
import {
  handleLoginHandoffCancel, handleLoginHandoffOpen, handleLoginHandoffResume, handleLoginHandoffStatus, withLoginHandoff,
  type LoginHandoffEnv,
} from "./login-handoff.js";
import { lecturePipelineFor, runLecturePipeline, type LecturePipelineBindings } from "./lecture-pipeline-wiring.js";
import {
  collectorCollectPort, handleStudentCollect, handleStudentConnect,
  handleStudentConnectionStatus, handleStudentDisconnect,
  type StudentConnectionEnv,
} from "./student-connection.js";

// Gateway worker (README: 진입·라우팅, 공개 진입점, 인증 인계). The fetch
// surface routes health, the browser-task hand-off and the single action
// gateway (DESIGN §2.4) end to end. Only the legacy ping accepts identity
// in its envelope. Ports come from the deployment bindings: the browser
// ports and the action audit resolve through the USER_RUNTIME state
// object (BA16) unless a caller injects ports directly, and /actions
// fails closed when no audit store is configured — an action that cannot
// be audited is never executed.

interface PingInput { tenantId: string }
interface PingOutput { worker: string; status: "ok" }

const manifest: PluginManifest = {
  id: "gateway", version: "0.1.0", contractVersion: "1",
  inputs: ["PingInput"], outputs: ["PingOutput"], capabilities: ["read-source"], stages: {},
};

// Built-in liveness action: proves the registration → gateway → audit path
// with the real contracts, without inventing product behavior.
const pingAction: ActionRegistration<PingInput, PingOutput> = {
  id: "gateway.ping", manifest, capabilities: ["read-source"],
  validateInput: (input: unknown): input is PingInput =>
    typeof input === "object" && input !== null
    && typeof (input as { tenantId?: unknown }).tenantId === "string",
  inputTenant: input => input.tenantId,
  execute: async () => ({ worker: "gateway", status: "ok" }),
};

// The gateway's deployment environment: the browser-auth ports, the
// env-provider ports (BE04), the USER_RUNTIME state-object namespace
// and the COLLECTOR service binding (DP01 declares both), and an
// optional direct audit port for non-browser action surfaces.
export interface GatewayEnv extends GoogleSignInEnv, StudentOverviewEnv, ProviderEnvPorts, StudentConnectionEnv, LoginHandoffEnv, LecturePipelineBindings, MemoryBrokerEnv, CourseRetrievalEnv, AuthorityBindings, ResearchSourcesEnv {
  USER_KNOWLEDGE?: KnowledgeNamespace;
  VAULT?: R2BucketLike;
  USER_RUNTIME?: UserRuntimeNamespaceLike;
  DIGEST?: CollectorBindingLike;
  STUDY?: CollectorBindingLike;
  COLLECTOR?: CollectorBindingLike;
  AUDIT?: AuditPort;
}

// Explicitly injected ports win; otherwise the ports resolve from the
// USER_RUNTIME binding; otherwise the env passes through untouched and
// the handlers fail closed on the missing ports.
function resolveBrowserEnv(env: GatewayEnv): BrowserAuthEnv {
  return authorityBrowserEnv(env);
}

function resolveProviderEnv(env: GatewayEnv): ProviderEnvPorts {
  if (env.PROVIDER_STATUS && env.PROVIDER_VALIDATE) return env;
  const bound = authorityProviderEnv(env);
  return { PROVIDER_STATUS: env.PROVIDER_STATUS ?? bound.PROVIDER_STATUS,
    PROVIDER_VALIDATE: env.PROVIDER_VALIDATE ?? bound.PROVIDER_VALIDATE };
}

// The overview's session port resolves exactly like the browser-task
// surface's (injected ports win, otherwise the USER_RUNTIME object).
// STUDENT_OVERVIEW resolves from the COLLECTOR service binding (BE06):
// the collector's committed timetable read model, served by the
// collector's own read surface. With neither an injected port nor the
// binding, the env passes through untouched and the handler answers a
// verified session with an honest 503 instead of fixture data.
function collectorAuthorityFor(env: GatewayEnv, request: Request) {
  return requestCollectorAuthority(request, {
    ...resolveBrowserEnv(env), STUDENT_CONNECTION: env.STUDENT_CONNECTION ?? authorityStudentConnectionEnv(env),
  });
}

function studentOverviewPort(env: GatewayEnv, request: Request) {
  return env.STUDENT_OVERVIEW
    ?? (env.COLLECTOR ? collectorOverviewPort(env.COLLECTOR, collectorAuthorityFor(env, request)) : undefined);
}

function resolveOverviewEnv(env: GatewayEnv, request: Request): GatewayEnv {
  const sessions = resolveBrowserEnv(env).APP_SESSIONS;
  const overview = studentOverviewPort(env, request);
  if (!sessions && !overview) return env;
  return {
    ...env,
    ...(sessions ? { APP_SESSIONS: sessions } : {}),
    ...(overview ? { STUDENT_OVERVIEW: overview } : {}),
  };
}

// The connection surface (BE07) resolves the same way: injected ports
// win; otherwise the USER_RUNTIME object supplies the connection port
// and the app-session port, and the COLLECTOR service binding supplies
// the collect dispatch (BE06's channel). With none of them the env
// passes through untouched and the handlers fail closed.
function collectionConsumersFor(env: GatewayEnv, request: Request) {
  const overview = studentOverviewPort(env, request);
  const connection = env.STUDENT_CONNECTION ?? authorityStudentConnectionEnv(env);
  if (!env.DIGEST || !env.VAULT || !overview || !connection) return undefined;
  const latestReceipt = async (owner: { tenantId: string; userId: string }) => {
    const state = await connection.connectionStatus(owner.tenantId, owner.userId);
    return state.sealed && state.record?.verificationStatus === "verified" ? state.record.collectionResult ?? null : null;
  };
  return {
    calendar: new StudentCalendar(env.VAULT, env.DIGEST, overview, latestReceipt),
    notices: new CollectionNoticeClassification(env.VAULT, env.DIGEST, overview,
      authority => domainPaidReady(env, authority, "notice-digest.classify"), latestReceipt),
  };
}

function resolveConnectionEnv(env: GatewayEnv): GatewayEnv {
  const sessions = resolveBrowserEnv(env).APP_SESSIONS;
  const connection = env.STUDENT_CONNECTION
    ?? authorityStudentConnectionEnv(env);
  const dispatch = env.COLLECT_DISPATCH
    ?? (env.COLLECTOR ? collectorCollectPort(env.COLLECTOR) : undefined);
  // Issue #833: school-login handoff leases on the runtime object.
  const handoffs = env.LOGIN_HANDOFFS ?? (env.USER_RUNTIME ? runtimeLoginHandoffs(env.USER_RUNTIME) : undefined);
  if (!sessions && !connection && !dispatch && !handoffs) return env;
  return {
    ...env,
    ...(handoffs ? { LOGIN_HANDOFFS: handoffs } : {}),
    ...(sessions ? { APP_SESSIONS: sessions } : {}),
    ...(connection ? { STUDENT_CONNECTION: connection } : {}),
    ...(dispatch ? { COLLECT_DISPATCH: dispatch } : {}),
  };
}

const now = (): string => new Date().toISOString();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

interface ActionEnvelope {
  requestId: string; tenantId: string; userId: string; input: unknown;
  actionId?: string; pluginId?: string;
}

function isEnvelope(body: unknown): body is ActionEnvelope {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.requestId === "string" && typeof b.tenantId === "string"
    && typeof b.userId === "string" && "input" in b
    && (b.actionId === undefined || typeof b.actionId === "string")
    && (b.pluginId === undefined || typeof b.pluginId === "string");
}

interface ProvidersStatusInput { tenantId: string; userId: string }
interface ProvidersValidateInput { tenantId: string; userId: string; connectionId: string }
interface ProvidersStatusOutput {
  presence: DeploymentSecretPresence;
  readback: ConnectionStatusReadback;
}

const providersManifest: PluginManifest = {
  id: "providers", version: "0.1.0", contractVersion: "1",
  inputs: ["ProvidersStatusInput", "ProvidersValidateInput"],
  outputs: ["ProvidersStatusOutput", "ValidationReport"],
  capabilities: ["read-source"], stages: {},
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isProvidersStatusInput = (input: unknown): input is ProvidersStatusInput =>
  isRecord(input) && nonEmpty(input.tenantId) && nonEmpty(input.userId);
const isProvidersValidateInput = (input: unknown): input is ProvidersValidateInput =>
  isRecord(input) && nonEmpty(input.tenantId) && nonEmpty(input.userId) && nonEmpty(input.connectionId);

// The provider actions (BE04): the read surface of the env-provider
// port. Status answers presence (names only) plus the BK05.1 readback;
// the registration it performs inside the state object is the trusted
// deployment registration of the Worker's own secrets, and its report —
// fingerprints included — never leaves the object: the action output is
// the presence/readback projection. Validate runs the documented
// non-generation checks only (catalog and key reads; no paid call).
// Both are nonReplayable: a stored outcome may no longer be true.
function providersStatusAction(ports: Required<ProviderEnvPorts>): ActionRegistration<ProvidersStatusInput, ProvidersStatusOutput> {
  return {
    id: "providers.status", manifest: providersManifest, capabilities: providersManifest.capabilities,
    validateInput: isProvidersStatusInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    nonReplayable: true,
    execute: async input => {
      const status = await ports.PROVIDER_STATUS(input.tenantId, input.userId);
      return { presence: status.presence, readback: status.readback };
    },
  };
}
function providersValidateAction(ports: Required<ProviderEnvPorts>): ActionRegistration<ProvidersValidateInput, ValidationReport> {
  return {
    id: "providers.validate", manifest: providersManifest, capabilities: providersManifest.capabilities,
    validateInput: isProvidersValidateInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    nonReplayable: true,
    execute: async input => {
      const { report } = await ports.PROVIDER_VALIDATE(input.tenantId, input.userId, input.connectionId);
      return report;
    },
  };
}

// The gateway-local action registry. Ping is the only gateway-local
// action besides the provider reads; domain actions live in their
// workers and are reached over the service bindings (DP01). An
// envelope without actionId keeps the legacy ping behavior.
function gatewayActions(env: GatewayEnv): ReadonlyMap<string, ActionRegistration<unknown, unknown>> {
  const actions: ActionRegistration<unknown, unknown>[] = [pingAction];
  const ports = resolveProviderEnv(env);
  if (ports.PROVIDER_STATUS && ports.PROVIDER_VALIDATE) {
    const required = ports as Required<ProviderEnvPorts>;
    actions.push(providersStatusAction(required), providersValidateAction(required));
  }
  return new Map(actions.map((action) => [action.id, action]));
}

export default {
  async fetch(request: Request, env: GatewayEnv = {}, context?: { waitUntil(work: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/student/workspace")) return handleStudentWorkspace(request, env, () => collectionConsumersFor(env, request)?.calendar);
    if (request.method === "POST" && url.pathname === "/api/student/lecture-notice-comparison") {
      const connection = resolveConnectionEnv(env).STUDENT_CONNECTION;
      return handleStudentLectureComparison(request, { ...resolveOverviewEnv(env, request), VAULT: env.VAULT },
        env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT, connection && (async owner => {
          const state = await connection.connectionStatus(owner.tenantId, owner.userId);
          return state.sealed && state.record?.verificationStatus === "verified" ? state.record.collectionResult ?? null : null;
        }));
    }
    if (request.method === "GET" && url.pathname === "/api/student/lectures")
      return handleStudentLectures(request, { ...resolveOverviewEnv(env, request), VAULT: env.VAULT },
        env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT);
    if ((request.method === "GET" && url.pathname === "/api/student/recordings/status") ||
      (request.method === "POST" && url.pathname === "/api/student/recordings/transcribe")) {
      const ports = resolveConnectionEnv(env);
      return handleStudentRecordingSpeech(request, { ...ports, AUDIT: env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT });
    }
    if (request.method === "GET" && url.pathname === "/api/student/recordings/alignment") {
      const ports = resolveBrowserEnv(env);
      return handleStudentRecordingAlignment(request, ports.APP_SESSIONS, env.VAULT, env.AUDIT ?? ports.BROWSER_AUDIT);
    }
    if (request.method === "POST" && url.pathname === "/api/student/recordings/attribute") {
      const ports = resolveBrowserEnv(env);
      return handleStudentRecordingAttribution(request, ports.APP_SESSIONS, env.VAULT, env.AUDIT ?? ports.BROWSER_AUDIT, env.STUDY);
    }
    if (request.method === "POST" && url.pathname === "/api/student/recordings") {
      const ports = resolveBrowserEnv(env);
      return handleStudentRecordingUpload(request, ports.APP_SESSIONS, env.VAULT, env.AUDIT ?? ports.BROWSER_AUDIT);
    }
    const draftAction = request.method === "POST" && assignmentDraftOperation(url.pathname);
    if (draftAction) return handleAssignmentDraft(request, draftAction, resolveOverviewEnv(env, request), env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT);
    if (request.method === "POST" && url.pathname === "/api/student/agent/proposals")
      return handleStudentProposal(request, resolveOverviewEnv(env, request), env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT);
    if (request.method === "GET" && url.pathname === "/api/student/tasks")
      return handleStudentTasks(request, { APP_SESSIONS: resolveBrowserEnv(env).APP_SESSIONS,
        USER_RUNTIME: env.USER_RUNTIME, USER_SECRET: env.USER_SECRET });
    if (request.method === "POST" && url.pathname === "/api/student/course-notes")
      return handleCourseNotes(request, resolveOverviewEnv(env, request), env.VAULT, env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT);
    if (request.method === "POST" && url.pathname === "/api/student/attendance-automation") // U34.1: opt-ins only, no dispatch
      return handleAttendanceAutomation(request, resolveOverviewEnv(env, request), env.VAULT, env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT);
    if (request.method === "POST" && url.pathname === "/api/student/research-sources") {
      const ports = resolveBrowserEnv(env);
      return handleResearchSources(request, env, env.APP_SESSIONS ?? ports.APP_SESSIONS, env.AUDIT ?? ports.BROWSER_AUDIT);
    }
    if (request.method === "POST" && url.pathname === "/api/student/course-search") {
      const ports = resolveBrowserEnv(env);
      return handleCourseSearch(request, env, env.APP_SESSIONS ?? ports.APP_SESSIONS, env.AUDIT ?? ports.BROWSER_AUDIT,
        env.USER_KNOWLEDGE && knowledgePort(env.USER_KNOWLEDGE), env.USER_RUNTIME && ownerMethod(env.USER_RUNTIME, "semanticNotebook"));
    }
    if (request.method === "POST" && url.pathname === "/api/student/study-drafts") {
      const ports = resolveBrowserEnv(env);
      return handleStudentStudyDrafts(request, env.VAULT, env.APP_SESSIONS ?? ports.APP_SESSIONS, env.AUDIT ?? ports.BROWSER_AUDIT);
    }
    if (request.method === "POST" && url.pathname === "/api/student/study-deck") {
      const ports = resolveBrowserEnv(env);
      return handleStudentStudyDeck(request, env.VAULT, env.APP_SESSIONS ?? ports.APP_SESSIONS, env.AUDIT ?? ports.BROWSER_AUDIT);
    }
    if (request.method === "POST" && url.pathname === "/api/student/notebooks") {
      const ports = resolveBrowserEnv(env);
      return handleStudentNotebooks(request, env.VAULT, env.APP_SESSIONS ?? ports.APP_SESSIONS, env.AUDIT ?? ports.BROWSER_AUDIT,
        notebookAnswerModel(env.USER_SECRET));
    }
    if (request.method === "POST" && url.pathname === "/api/student/source-detail") {
      const ports = resolveBrowserEnv(env);
      return handleStudentSourceDetail(request, env.VAULT, env.APP_SESSIONS ?? ports.APP_SESSIONS, env.AUDIT ?? ports.BROWSER_AUDIT);
    }
    if (request.method === "POST" && url.pathname === "/api/student/quiz-attempts") {
      return handleStudentQuizAttempt(request, env.APP_SESSIONS ?? resolveBrowserEnv(env).APP_SESSIONS,
        env.USER_RUNTIME && ownerMethod(env.USER_RUNTIME, "quizAnswer"));
    }
    if (url.pathname === "/api/student/quiz-diagnosis") {
      return handleStudentQuizDiagnosis(request, env.APP_SESSIONS ?? resolveBrowserEnv(env).APP_SESSIONS,
        env.USER_RUNTIME && ownerMethod(env.USER_RUNTIME, "quizDiagnosis"));
    }
    if (request.method === "POST" && url.pathname === "/api/student/feedback") {
      return handleStudentFeedback(request, env.APP_SESSIONS ?? resolveBrowserEnv(env).APP_SESSIONS,
        env.USER_RUNTIME && ownerMethod(env.USER_RUNTIME, "studentFeedback"));
    }
    if (request.method === "GET" && url.pathname === "/health")
      return json({ worker: "gateway", status: "ok" });
    if (request.method === "GET" && url.pathname === "/api/student/overview")
      return handleStudentOverview(request, resolveOverviewEnv(env, request));
    if (request.method === "POST" && url.pathname === "/api/student/course-notices") {
      const ports = resolveBrowserEnv(env);
      return handleCourseNotices(request, env.VAULT, ports.APP_SESSIONS,
        env.AUDIT ?? ports.BROWSER_AUDIT, studentOverviewPort(env, request), resolveConnectionEnv(env).STUDENT_CONNECTION);
    }
    if (request.method === "POST" && url.pathname === "/api/student/inbox") {
      const ports = resolveBrowserEnv(env);
      const notices = collectionConsumersFor(env, request)?.notices;
      return handleStudentInbox(request, env.VAULT, ports.APP_SESSIONS, env.AUDIT ?? ports.BROWSER_AUDIT,
        studentOverviewPort(env, request), resolveConnectionEnv(env).STUDENT_CONNECTION, notices && (async (owner, authorize) => {
          const authority = await collectorAuthorityFor(env, request)(owner.tenantId, owner.userId);
          const work = notices.run(authority, authorize);
          if (context) context.waitUntil(work.catch(() => {}));
          else await work;
        }));
    }
    if (request.method === "POST" && url.pathname === "/api/student/connect")
      return handleStudentConnect(request, resolveConnectionEnv(env));
    if (request.method === "POST" && url.pathname === "/api/student/login-handoff")
      return handleLoginHandoffOpen(request, resolveConnectionEnv(env));
    if (request.method === "GET" && url.pathname === "/api/student/login-handoff")
      return handleLoginHandoffStatus(request, resolveConnectionEnv(env));
    if (request.method === "POST" && url.pathname === "/api/student/login-handoff/resume")
      return handleLoginHandoffResume(request, resolveConnectionEnv(env));
    if (request.method === "POST" && url.pathname === "/api/student/login-handoff/cancel")
      return handleLoginHandoffCancel(request, resolveConnectionEnv(env));
    if (url.pathname.startsWith("/api/student/ai-key") || url.pathname === "/api/student/model-plan") return handleStudentAiKey(request, env);
    if (url.pathname === "/api/auth/me" || url.pathname.startsWith("/api/auth/google/"))
      return handleGoogleSignIn(request, { ...env, APP_SESSIONS: resolveBrowserEnv(env).APP_SESSIONS });
    if (request.method === "GET" && url.pathname === "/api/student/usage")
      return handleStudentUsage(request, env);
    if (request.method === "GET" && url.pathname === "/api/student/runs")
      return handleStudentRunHistory(request, env);
    if (request.method === "GET" && url.pathname === "/api/student/connection")
      return handleStudentConnectionStatus(request, resolveConnectionEnv(env));
    if (request.method === "POST" && url.pathname === "/api/student/attendance-reminders")
      return handleAttendanceRemindersRoute(request, resolveBrowserEnv(env).APP_SESSIONS, env.VAULT, collectionConsumersFor(env, request)?.calendar);
    if (request.method === "POST" && url.pathname === "/api/student/calendar") {
      const ports = resolveBrowserEnv(env);
      return handleStudentCalendar(request, ports.APP_SESSIONS, collectionConsumersFor(env, request)?.calendar, env.AUDIT ?? ports.BROWSER_AUDIT);
    }
    if (request.method === "POST" && url.pathname === "/api/student/collect") {
      const ports = resolveConnectionEnv(env);
      const consumers = collectionConsumersFor(env, request);
      const overview = studentOverviewPort(env, request);
      const { STUDY: study, VAULT: bucket } = env;
      const collect = withLoginHandoff(handleStudentCollect);
      const lectures = lecturePipelineFor(env, ports.STUDENT_CONNECTION, overview);
      if (!consumers && !(study && bucket && overview) && !lectures) return collect(request, ports);
      return collect(request, { ...ports, AFTER_COLLECTION: async (owner, receipt, authorize, authority) => {
        if (lectures) {
          // LV09: queue committed video items and advance the F3 lecture pipeline.
          const media = runLecturePipeline(lectures, authority, authorize, receipt,
            async run => env.USER_RUNTIME && ownerMethod(env.USER_RUNTIME, "recordTaskRun")(owner, run));
          if (context) context.waitUntil(media);
          else await media;
        }
        if (consumers) {
          const analysis = consumers.notices.run(authority, authorize, receipt).catch(() => {});
          if (context) context.waitUntil(analysis);
          else await analysis;
        }
        if (consumers) try {
          await consumers.calendar.enqueue(owner, receipt, authorize);
          await consumers.calendar.drain(owner, authorize);
        } catch {
          // The collection receipt is already committed. A calendar read resumes it.
          await authorize();
        }
        if (study && bucket && overview) try {
          await runStudyDraftsAfterCollection({ study, bucket, overview, owner, receipt, authorize, authority,
            recordRun: async run => env.USER_RUNTIME && ownerMethod(env.USER_RUNTIME, "recordTaskRun")(owner, run),
            ready: () => domainPaidReady(env, authority, "study-page-builder.build") });
        } catch {
          // Optional generation cannot change an already committed collection receipt.
          await authorize();
        }
      } });
    }
    if (request.method === "POST" && url.pathname === "/api/student/disconnect")
      return handleStudentDisconnect(request, resolveConnectionEnv(env));
    if (url.pathname === "/api/student/sign-out") // DP04.32: every method; the handler answers 405 for non-POST
      return handleStudentSignOut(request, { APP_SESSIONS: resolveBrowserEnv(env).APP_SESSIONS, SIGN_OUT: authoritySignOutPorts(env) });
    if (request.method === "POST" && url.pathname === "/browser/tasks")
      return handleBrowserTask(request, resolveBrowserEnv(env));
    if (request.method === "POST" && ["/memory/proposals", "/memory/projections", "/memory/review", "/memory/episodes", "/memory/evidence",
      "/api/student/memory/decisions"].includes(url.pathname)) {
      const ports = resolveBrowserEnv(env);
      const handler = url.pathname === "/memory/review" ? handleMemoryReview
        : url.pathname === "/memory/episodes" ? handleEpisodeHistory : handleMemoryProposal;
      return handler(request, {
        APP_SESSIONS: env.APP_SESSIONS ?? ports.APP_SESSIONS,
        VAULT: env.VAULT, STUDENT_OVERVIEW: studentOverviewPort(env, request),
        MEMORY_AUDIT: env.MEMORY_AUDIT ?? env.AUDIT ?? ports.BROWSER_AUDIT,
        MEMORY_BROKER: env.MEMORY_BROKER ?? (env.USER_KNOWLEDGE && knowledgePort(env.USER_KNOWLEDGE)),
      });
    }
    if (request.method === "POST" && url.pathname === "/actions") {
      let body: unknown;
      try { body = await request.json(); }
      catch { return json({ ok: false, code: "bad_request", reason: "body must be JSON" }, 400); }
      if (!isEnvelope(body))
        return json({ ok: false, code: "bad_request", reason: "envelope requires requestId, tenantId, userId, input" }, 400);
      const audit = env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT;
      if (!audit)
        return json({ ok: false, code: "action_unavailable", reason: "the gateway audit store is not configured" }, 503);
      const action = body.actionId ? gatewayActions(env).get(body.actionId) : pingAction;
      if (!action && body.actionId?.startsWith("providers."))
        return json({ ok: false, code: "action_unavailable", reason: "the provider env is not configured" }, 503);
      if (!action)
        return json({ ok: false, code: "unknown_action", reason: `no action registered as ${body.actionId}` }, 404);
      // The gateway requires a non-empty capability set (core registry rule),
      // so the liveness action declares read-source and this entrypoint grants
      // exactly that. Real capability grants arrive with the auth hand-off unit;
      // they are never taken from request JSON beyond identity fields.
      let auth: AuthContext = { tenantId: body.tenantId, userId: body.userId, enabledCapabilities: ["read-source"] };
      if (action.id !== "gateway.ping") {
        if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin)
          return json({ ok: false, code: "permission_denied" }, 403);
        const token = sessionCookie(request), sessions = resolveBrowserEnv(env).APP_SESSIONS;
        try {
          const session = token && sessions ? await readAppSession(token, sessions) : null;
          if (!session) return json({ ok: false, code: "unauthenticated" }, 401);
          if (session.tenantId !== body.tenantId || session.userId !== body.userId)
            return json({ ok: false, code: "permission_denied" }, 403);
          auth = session;
        } catch { return json({ ok: false, code: "action_unavailable" }, 503); }
      }
      // Input arrives as untyped JSON; the action's validateInput runs
      // before anything reads it. The plugin id defaults to the action's
      // own manifest (ping's for the legacy envelope without actionId).
      const result = await dispatchAction(auth, {
        actionId: action.id, pluginId: body.pluginId ?? action.manifest.id, tenantId: body.tenantId,
        requestId: body.requestId, resourceRefs: [], input: body.input,
      }, action, audit, now);
      return json(result, result.ok ? 200 : 403);
    }
    return url.pathname.startsWith("/api/") ? Response.json({ worker: "gateway", status: "not_found" }, { status: 404, headers: { "cache-control": "no-store" } }) : json({ worker: "gateway", status: "not_found" }, 404);
  },
};
