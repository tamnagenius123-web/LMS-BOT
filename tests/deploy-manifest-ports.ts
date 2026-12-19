// DEP01: env members a Worker reads that are NOT wrangler bindings or secrets,
// each with why. tests/deploy-manifest.test.ts fails on any read that is
// neither declared, nor a named secret, nor listed here, and on a stale entry.
//   derived    — built in code from a declared binding when not injected.
//   injected   — an in-process port only tests (or a composing caller) supply;
//                without it the route answers unavailable or the action is not registered.
//   deploy-var — a plain var the owner sets at deploy time (`wrangler deploy --var`),
//                because its value is release- or account-specific.
//   deferred   — a binding owned by another unit; deliberately not wired here.
export type Worker = "gateway" | "collector" | "digest" | "media" | "study";
export interface EnvPort { kind: "derived" | "injected" | "deploy-var" | "deferred"; reason: string }

const derived = (reason: string): EnvPort => ({ kind: "derived", reason });
const injected = (reason: string): EnvPort => ({ kind: "injected", reason });
const RELEASE: EnvPort = { kind: "deploy-var",
  reason: "release label stamped on produced artifacts; defaults to a local label, so set it to the deployed commit at deploy" };
const OBJECTS = derived("ObjectStorePort over the VAULT R2 binding (r2ObjectStore) when not injected");
const SQL = injected("test SqlPort; deployed domain storage uses the DOMAIN_DB D1 binding instead");
const DOMAIN_AUDIT = derived("audit port from DOMAIN_DB (domainD1Audit) or the VAULT object audit (resolveDomainPorts)");
const MODEL = derived("metered model port from the DOMAIN_MODEL service binding (boundDomainModel) when not injected");

export const ENV_PORTS: Record<Worker, Record<string, EnvPort>> = {
  gateway: {
    APP_SESSIONS: derived("session port from the USER_RUNTIME/USER_IDENTITY objects (authorityBrowserEnv)"),
    BROWSER_TASKS: derived("browser task port from USER_RUNTIME (authorityBrowserEnv)"),
    BROWSER_ADMISSION: derived("browser admission port from USER_RUNTIME (authorityBrowserEnv)"),
    BROWSER_AUDIT: derived("browser audit port from USER_RUNTIME (authorityBrowserEnv)"),
    PROVIDER_STATUS: derived("provider status port from USER_SECRET/USER_RUNTIME (authorityProviderEnv)"),
    PROVIDER_VALIDATE: derived("provider validation port from USER_SECRET/USER_RUNTIME (authorityProviderEnv)"),
    STUDENT_CONNECTION: derived("student connection ports from USER_RUNTIME (authorityStudentConnectionEnv)"),
    LOGIN_HANDOFFS: derived("school-login handoff leases on USER_RUNTIME (runtimeLoginHandoffs)"),
    SIGN_OUT: derived("sign-out ports from USER_RUNTIME and USER_IDENTITY (authoritySignOutPorts)"),
    STUDENT_OVERVIEW: derived("timetable read model over the COLLECTOR service binding (BE06)"),
    COLLECT_DISPATCH: derived("collection dispatch over the COLLECTOR service binding (collectorCollectPort)"),
    MEMORY_BROKER: derived("memory broker over the USER_KNOWLEDGE objects (knowledgePort)"),
    MEMORY_AUDIT: derived("falls back to AUDIT, then the USER_RUNTIME browser audit port"),
    AUDIT: derived("optional direct audit port; falls back to the USER_RUNTIME browser audit port"),
    AFTER_COLLECTION: derived("hook composed in index.ts for the collect route (notice classification after a round)"),
    GOOGLE_SIGN_IN_REDIRECT_URI: derived("Google sign-in callback; defaults to the request origin + /api/auth/google/callback (google-sign-in.ts), set only by the local http server (scripts/local/server.ts)"),
    GOOGLE_WORKSPACE_REDIRECT_URI: derived("Google Workspace OAuth callback; defaults to the request origin + /api/student/workspace/oauth/callback (student-workspace.ts), set only by the local http server (scripts/local/server.ts)"),
    WORKSPACE_PROOF: derived("workspace proof record from USER_SECRET once the Google OAuth app is configured"),
    LMS_VERIFY: injected("school-login verification port; with none bound, connect answers the blockedLmsVerification "
      + "refusal. No production composition has landed (reported by DEP01; the browser login lane BA07/BA08 owns it)"),
    COURSE_RETRIEVAL: injected("semantic course search source (RAG-03); no production composition has landed, so the "
      + "excerpt-free search route answers unavailable (reported by DEP01)"),
    RESEARCH_SOURCES: injected("research source store; no production composition has landed, so the route answers "
      + "unavailable (reported by DEP01)"),
    LECTURE_MEDIA_HOST: { kind: "deferred", reason: "runtime host MediaHostPort; LV05 owns the runtime host binding" },
    PYTHON_KERNEL: { kind: "deferred", reason: "PythonKernelDO namespace; the class is exported (PK02.2) but its "
      + "container and durable-object binding need an owner deploy decision and no unit claims them (reported by DEP01)" },
  },
  collector: {
    OBJECTS, SQL, RELEASE,
    AUDIT: injected("optional audit port; the student collection route falls back to the VAULT object audit"),
    SCHOOL_AUTH_STATE: { kind: "deferred", reason: "opened school auth state for the BA12.1 session adapter; BA13 owns "
      + "the gateway-to-collector binding" },
    SCHOOL_FETCH: derived("HTTP fetch for the BA12.1 session adapter; defaults to the runtime's global fetch"),
    STUDENT_COLLECTION_SOURCE: derived("composed from SCHOOL_AUTH_STATE (withSchoolCollectionSource); unbound until BA13"),
    COLLECTION_REQUEST_LIMIT: { kind: "deferred", reason: "daily school read limit; unread until a collection source is "
      + "bound (BA13), then a required deploy-time policy value the owner sets (reported by DEP01)" },
    COLLECTION_SOURCE: injected("action-surface CollectionPort; without it lms-watch.fanout is not registered"),
    COLLECTION_STORE: injected("action-surface CollectionStore; without it lms-watch.fanout is not registered"),
    SESSION_POLICY: injected("session action policy; without it and SQL the session actions are not registered"),
    CREDENTIAL_BINDING: injected("credential binding port for the session actions; not registered without it"),
    FANOUT_POLICY: injected("fan-out limits; defaults to DEFAULT_FANOUT_POLICY"),
  },
  digest: { OBJECTS, SQL, RELEASE, MODEL, AUDIT: DOMAIN_AUDIT },
  study: { OBJECTS, SQL, RELEASE, MODEL, AUDIT: DOMAIN_AUDIT },
  media: {
    OBJECTS, SQL, RELEASE, AUDIT: DOMAIN_AUDIT,
    SPEECH: derived("metered speech port from the DOMAIN_SPEECH service binding (boundDomainSpeech) when not injected"),
    ITEM_SOURCE: derived("defaults to the vault item source (vaultItemSource)"),
    VIDEO_RESOLVER: derived("defaults to the measured Commons resolver (LV01)"),
    MEDIA_PART_BYTES: { kind: "deploy-var", reason: "part size for /parts/*; required with the request-body limit, else "
      + "/parts/* answers parts_unavailable (LV03; value set by the owner at deploy, reported by DEP01)" },
    MEDIA_REQUEST_BODY_LIMIT_BYTES: { kind: "deploy-var", reason: "the account's Worker request-body limit, read from the "
      + "account and never assumed (LV03); /parts/* answers parts_unavailable until set (reported by DEP01)" },
    WORKDIR: { kind: "deferred", reason: "host workdir for download, audio and frame actions; LV05 runtime host" },
    DOWNLOAD: { kind: "deferred", reason: "host download port; LV05 runtime host" },
    DOWNLOAD_PROBE: { kind: "deferred", reason: "host media probe port; LV05 runtime host" },
    AUDIO_COMMANDS: { kind: "deferred", reason: "host ffmpeg audio port; LV05 runtime host" },
    AUDIO_PROBE: { kind: "deferred", reason: "host audio probe port; LV05 runtime host" },
    FRAME_COMMANDS: { kind: "deferred", reason: "host frame capture port; LV05 runtime host" },
  },
};
